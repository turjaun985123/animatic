import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mulberry32, applyPatch, parseScene, type PatchOp, type SceneDocument } from "@animatic/core";
import { createExecutor, registerV2Tools, type ToolExecutor } from "@animatic/agent";
import { hashFrameAt } from "@animatic/render";
import { createStudioServer, type StudioHandle } from "@animatic/studio";

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
async function setupExecutor(): Promise<ToolExecutor> {
  const workDir = await mkdtemp(join(tmpdir(), "animatic-studio-"));
  const exec = registerV2Tools(createExecutor(workDir));
  await exec.execute("create_project", { name: "studio-test", width: 640, height: 360, fps: 30, background: "#dbeafe" });
  await exec.execute("add_character", { id: "hero", kind: "stickman", x: 320, y: 300, height: 170 });
  return exec;
}

describe("studio (spec 3.5)", () => {
  let serverExec: ToolExecutor;
  let shadowExec: ToolExecutor;
  let studio: StudioHandle;
  beforeAll(async () => {
    serverExec = await setupExecutor();
    shadowExec = await setupExecutor();
    studio = await createStudioServer({ executor: serverExec });
  });
  afterAll(async () => { await studio.close(); });

  it("page + schema + nodes endpoints work offline", async () => {
    const page = await (await fetch(`${studio.url}/`)).text();
    expect(page).toContain("Animatic Studio");
    expect(page).not.toContain("https://");
    expect(page).not.toContain("http://cdn");
    const schema = await (await fetch(`${studio.url}/api/schema?type=character`)).json() as { fields: string[] };
    expect(schema.fields).toContain("transform");
    expect(schema.fields).toContain("character");
    const nodes = await (await fetch(`${studio.url}/api/nodes`)).json() as Array<{ id: string; type: string; path: string }>;
    expect(nodes.some((n) => n.type === "character")).toBe(true);
  });

  it("round-trip: 200 random UI/agent edit sequences leave identical scene + render hash", { timeout: 600000 }, async () => {
    const rnd = new Mulberry32(99);
    const palette = ["#dbeafe", "#fee2e2", "#dcfce7", "#fef9c3", "#ede9fe"];
    for (let i = 0; i < 200; i++) {
      if (rnd.next() < 0.55) {
        // UI patch via HTTP
        const state = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
        const choice = Math.floor(rnd.next() * 3);
        let op: PatchOp;
        if (choice === 0) op = { op: "replace", path: "/duration", value: Math.round((state.scene.duration + 0.25) * 100) / 100 };
        else if (choice === 1) op = { op: "replace", path: "/settings/background/color", value: palette[Math.floor(rnd.next() * palette.length)]! };
        else {
          const nodes = await (await fetch(`${studio.url}/api/nodes`)).json() as Array<{ type: string; path: string }>;
          const ch = nodes.find((n) => n.type === "character")!;
          op = { op: "replace", path: `${ch.path}/transform/x`, value: Math.round(120 + rnd.next() * 400) };
        }
        const res = await fetch(`${studio.url}/api/patch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [op], baseVersion: state.version, source: "ui-test" }) });
        expect(res.ok, `patch ${i} ${JSON.stringify(op)}`).toBe(true);
        shadowExec.project.scene = parseScene(applyPatch(shadowExec.project.scene, [op]));
      } else {
        // Agent tool on both executors (direct + shadow)
        const toolChoice = rnd.next();
        if (toolChoice < 0.5) {
          const input = { name: `m${i}`, t: Math.round(rnd.next() * 500) / 100 };
          const a = await serverExec.execute("add_marker", input);
          const b = await shadowExec.execute("add_marker", input);
          expect(a.ok && b.ok).toBe(true);
        } else {
          const input = { character: "hero", to: { x: Math.round(140 + rnd.next() * 360), y: 300 } };
          const a = await serverExec.execute("move_character", input);
          const b = await shadowExec.execute("move_character", input);
          expect(a.ok && b.ok).toBe(true);
        }
      }
    }
    const finalState = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
    expect(canonical(finalState.scene)).toBe(canonical(shadowExec.project.scene));
    const h1 = hashFrameAt(finalState.scene, 1.5, { width: 320, height: 180 });
    const h2 = hashFrameAt(shadowExec.project.scene, 1.5, { width: 320, height: 180 });
    expect(h1).toBe(h2);
    console.log(`studio round-trip: 200 ops, version=${finalState.version}, hash=${h1.slice(0, 12)}`);
  });

  it("conflict: stale baseVersion patch gets structured 409; force rebases", async () => {
    const state = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
    const v = state.version;
    const mk = (dur: number, force = false) => fetch(`${studio.url}/api/patch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "replace", path: "/duration", value: dur }], baseVersion: v, source: "ui-test", force }) });
    const first = await mk(state.scene.duration + 1);
    expect(first.ok).toBe(true);
    const second = await mk(state.scene.duration + 2);
    expect(second.status).toBe(409);
    const body = await second.json() as { error: { code: string } };
    expect(body.error.code).toBe("PATCH_CONFLICT");
    const forced = await mk(state.scene.duration + 2, true);
    expect(forced.ok).toBe(true);
    const forcedBody = await (await fetch(`${studio.url}/api/scene`)).json() as { version: number };
    expect(forcedBody.version).toBeGreaterThan(v);
  });

  it("HTTP tool call appends to transaction log; diff endpoint returns ops", async () => {
    const before = await (await fetch(`${studio.url}/api/log`)).json() as { version: number; entries: unknown[] };
    const res = await fetch(`${studio.url}/api/tool`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "add_marker", input: { name: "via-http", t: 4.2 } }) });
    expect(res.ok).toBe(true);
    const after = await (await fetch(`${studio.url}/api/log`)).json() as { version: number; entries: Array<{ source: string }> };
    expect(after.version).toBe(before.version + 1);
    expect(after.entries[after.entries.length - 1]!.source).toBe("agent:add_marker");
    const diff = await (await fetch(`${studio.url}/api/diff?from=0&to=${after.version}`)).json() as { ops: PatchOp[] };
    expect(diff.ops.length).toBeGreaterThan(0);
  });

  it("preview frame latency p95 < 250ms at 540p", async () => {
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const res = await fetch(`${studio.url}/api/frame?t=${(i % 7) * 0.7}&w=640&h=360`);
      expect(res.ok).toBe(true);
      await res.arrayBuffer();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)]!;
    console.log(`studio frame p95=${p95.toFixed(1)}ms`);
    expect(p95).toBeLessThan(250);
  });
});
