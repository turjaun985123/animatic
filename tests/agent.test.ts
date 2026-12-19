import { describe, it, expect } from "vitest";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createExecutor } from "@animatic/agent";
import { PlannerLoop, HeuristicLLMClient, MockLLMClient, storyboardFromBrief } from "@animatic/agent";
import { registerSkill, clearSkills, listSkills, registerPlannerTools, registerV2Tools } from "@animatic/agent";
import { scalarTrack } from "@animatic/core";
import { buildCharacter } from "@animatic/rig";

async function tmpWork(): Promise<string> { return mkdtemp(join(tmpdir(), "animatic-agent-")); }

describe("tool API flow", () => {
  it("create -> character -> walk -> wave -> dialogue -> describe -> lint", async () => {
    const work = await tmpWork();
    const exec = createExecutor(work);
    let r = await exec.execute("create_project", { name: "demo", width: 640, height: 360, fps: 30, background: "#dbeafe" });
    expect(r.ok).toBe(true);
    r = await exec.execute("add_character", { id: "hero", kind: "stickman", x: 80, y: 300, height: 180 });
    expect(r.ok).toBe(true);
    r = await exec.execute("add_prop", { id: "ball1", kind: "ball", x: 420, y: 300 });
    expect(r.ok).toBe(true);
    r = await exec.execute("add_action", { character: "hero", action: "walk", params: { distance: 200, direction: 1 } });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("walk failed");
    const walkDur = (r.result as { duration: number }).duration;
    r = await exec.execute("add_action", { character: "hero", action: "wave", at: walkDur + 0.1 });
    expect(r.ok).toBe(true);
    r = await exec.execute("add_dialogue", { character: "hero", text: "Hello world, welcome in.", emotion: "happy" });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("dialogue failed");
    const d = r.result as { start: number; end: number; audio: string };
    expect(d.end).toBeGreaterThan(d.start);
    expect((await stat(join(work, d.audio))).size).toBeGreaterThan(1000);
    r = await exec.execute("describe_frame", { t: walkDur * 0.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("describe failed");
    const desc = r.result as { nodes: Array<{ id: string }>; text: string };
    expect(desc.nodes.some((n) => n.id === "hero")).toBe(true);
    expect(desc.text).toContain("hero");
    r = await exec.execute("describe_timeline", {});
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.result as { text: string }).text).toContain("hero");
    r = await exec.execute("run_lipsync_qa", { character: "hero" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const reports = (r.result as { reports: Record<string, { flickerPerSec: number }> }).reports;
      expect(Object.keys(reports).length).toBeGreaterThan(0);
      expect(Object.values(reports)[0]!.flickerPerSec).toBeLessThan(20);
    }
    r = await exec.execute("lint_scene", {});
    expect(r.ok).toBe(true);
    if (r.ok) {
      const summary = (r.result as { summary: { errors: number } }).summary;
      expect(summary.errors).toBe(0);
    }
    r = await exec.execute("list_capabilities", {});
    expect(r.ok).toBe(true);
    if (r.ok) {
      const caps = r.result as { actions: string[]; tools: Array<{ name: string }> };
      expect(caps.actions).toContain("wave");
      expect(caps.tools.map((t) => t.name)).toContain("add_dialogue");
    }
  });
  it("low-fps dialogue extends scene duration to cover frame-quantized lip tracks", async () => {
    const lowFps = registerV2Tools(createExecutor(await tmpWork()));
    await lowFps.execute("create_project", { width: 640, height: 360, fps: 10 });
    await lowFps.execute("add_character", { id: "hero", kind: "stickman", x: 200, y: 300 });
    await lowFps.execute("add_dialogue", { character: "hero", text: "Low frame-rate dialogue should stay lint clean.", at: 0.5 });
    const lowLint = await lowFps.execute("lint_scene", {});
    expect(lowLint.ok).toBe(true);
    if (lowLint.ok) expect((lowLint.result as { issues: Array<{ code: string; severity: string }> }).issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("structured errors with hints", async () => {
    const exec = createExecutor(await tmpWork());
    const bad = await exec.execute("add_character", {});
    expect(bad.ok).toBe(false);
    const unknown = await exec.execute("no_such_tool", {});
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe("UNKNOWN_TOOL");
    const badAction = await exec.execute("add_action", { character: "ghost", action: "wave" });
    expect(badAction.ok).toBe(false);
    if (!badAction.ok) expect(badAction.error.hint.length).toBeGreaterThan(0);
  });
  it("apply_patch + undo/redo + marker sync", async () => {
    const exec = createExecutor(await tmpWork());
    await exec.execute("create_project", { width: 640, height: 360 });
    await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 200, y: 300 });
    await exec.execute("add_marker", { name: "greet", t: 1.5 });
    const synced = await exec.execute("sync_to_marker", { marker: "greet", character: "hero", action: "wave" });
    expect(synced.ok).toBe(true);
    if (synced.ok) expect((synced.result as { at: number }).at).toBe(1.5);
    const desc = await exec.execute("describe_frame", { t: 1.9 });
    if (desc.ok) expect((desc.result as { nodes: Array<{ id: string; pose?: string }> }).nodes.find((n) => n.id === "hero")?.pose).toBe("wave");
    const patched = await exec.execute("apply_patch", { ops: [{ op: "replace", path: "/settings/background/color", value: "#fee2e2" }] });
    expect(patched.ok).toBe(true);
    const undone = await exec.execute("undo", {});
    expect(undone.ok).toBe(true);
    const redone = await exec.execute("redo", {});
    expect(redone.ok).toBe(true);
    const sceneRes = await exec.execute("describe_scene", {});
    if (sceneRes.ok) expect((sceneRes.result as { settings: { background: { color: string } } }).settings.background.color).toBe("#fee2e2");
    // invalid patch is atomic
    const badPatch = await exec.execute("apply_patch", { ops: [{ op: "replace", path: "/nope/deep", value: 1 }] });
    expect(badPatch.ok).toBe(false);
  });
  it("skill registry: custom action + character discovered via capabilities", async () => {
    clearSkills();
    registerSkill({ name: "bow", description: "Test bow action", kind: "action" }, {
      action: (charId, rig, _opts) => {
        const head = rig.roles["head"] ?? "head";
        return { duration: 0.8, events: [], tracks: [scalarTrack(`${charId}.${head}.rot`, [{ t: 0, v: 0 }, { t: 0.4, v: 0.5 }, { t: 0.8, v: 0 }]) as never] };
      },
    });
    registerSkill({ name: "robot", description: "Blocky test character", kind: "character" }, {
      character: (opts) => buildCharacter("humanoid", opts as never),
    });
    expect(listSkills().map((s) => s.name)).toContain("bow");
    const exec = createExecutor(await tmpWork());
    await exec.execute("create_project", { width: 640, height: 360 });
    const addBot = await exec.execute("add_character", { id: "bot", kind: "robot", x: 200, y: 300 });
    expect(addBot.ok).toBe(true);
    const bow = await exec.execute("add_action", { character: "bot", action: "bow" });
    expect(bow.ok).toBe(true);
    const caps = await exec.execute("list_capabilities", {});
    if (caps.ok) {
      const skills = (caps.result as { skills: Array<{ name: string }> }).skills;
      expect(skills.map((s) => s.name)).toContain("bow");
    }
    clearSkills();
  });
  it("render tools: frame png + contact sheet + preview mp4", async () => {
    const work = await tmpWork();
    const exec = createExecutor(work);
    await exec.execute("create_project", { width: 320, height: 240, fps: 15, background: "#e0f2fe" });
    await exec.execute("add_character", { id: "hero", kind: "blob", x: 160, y: 200 });
    await exec.execute("add_action", { character: "hero", action: "dance", params: { duration: 1 } });
    const frame = await exec.execute("render_frame", { t: 0.5, output: "f.png" });
    expect(frame.ok).toBe(true);
    const sheet = await exec.execute("contact_sheet", { times: [0, 0.5, 0.9], path: "sheet.png" });
    expect(sheet.ok).toBe(true);
    const prev = await exec.execute("render_preview", { output: "prev.mp4", width: 320, height: 240 });
    expect(prev.ok).toBe(true);
    expect((await stat(join(work, "prev.mp4"))).size).toBeGreaterThan(500);
  }, 120000);
});

describe("planner", () => {
  it("heuristic storyboard from brief conventions", () => {
    const sb = storyboardFromBrief("Mia walks in and waves.\nMia says: \"Hello there, welcome!\"\nLeo says: \"Great to see you.\"");
    expect(sb.characters.map((c) => c.id)).toContain("mia");
    expect(sb.beats.some((b) => b.type === "dialogue" && b.text?.includes("Hello"))).toBe(true);
    expect(sb.beats.some((b) => b.action === "walk")).toBe(true);
  });
  it("planner loop builds scene, lints clean, writes run.jsonl; mock replay reproduces storyboard", async () => {
    const work = await tmpWork();
    const brief = "Mia walks in.\nMia says: \"Hello world, this is the opening line.\"\nLeo says: \"Hello Mia, great to be here!\"";
    const executor = createExecutor(work);
    const planner = new PlannerLoop(new HeuristicLLMClient(), executor);
    const result = await planner.run(brief, { workDir: work, maxIterations: 2, logPath: join(work, "run.jsonl") });
    expect(result.scene.dialogue.length).toBeGreaterThanOrEqual(2);
    expect(result.lint.summary.errors).toBe(0);
    expect((await stat(join(work, "run.jsonl"))).size).toBeGreaterThan(100);
    expect(result.contactSheetPath).toBeDefined();
    // replay same storyboard through mock client deterministically
    const mock = MockLLMClient.fromStoryboard(result.storyboard);
    const executor2 = createExecutor(work);
    const planner2 = new PlannerLoop(mock, executor2);
    const result2 = await planner2.run(brief, { workDir: work, maxIterations: 1, logPath: join(work, "run2.jsonl") });
    expect(result2.scene.dialogue.length).toBe(result.scene.dialogue.length);
    expect(result2.scene.tracks.length).toBe(result.scene.tracks.length);
  }, 180000);
});

describe("doctor + build_from_brief + init", () => {
  it("doctor tool reports ffmpeg/gpu/skia checks", async () => {
    const exec = createExecutor(await tmpWork());
    const r = await exec.execute("doctor", {});
    expect(r.ok).toBe(true);
    if (r.ok) {
      const res = r.result as { ok: boolean; checks: Record<string, unknown> };
      expect(res.ok).toBe(true);
      expect(res.checks["ffmpeg"]).toBeTruthy();
      expect(res.checks["gpu"]).toBeTruthy();
    }
  });
  it("build_from_brief tool goes brief -> lint-clean scene in one call", async () => {
    const work = await tmpWork();
    const exec = registerPlannerTools(createExecutor(work));
    const caps = await exec.execute("list_capabilities", {});
    expect(caps.ok).toBe(true);
    const r = await exec.execute("build_from_brief", { brief: "Mia walks in.\nMia says: \"Hello from one tool call!\"" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const res = r.result as { duration: number; dialogue: number; lint: { errors: number } };
      expect(res.dialogue).toBeGreaterThanOrEqual(1);
      expect(res.lint.errors).toBe(0);
      expect(res.duration).toBeGreaterThan(1);
    }
  }, 180000);
  it("CLI init scaffolds a project folder", async () => {
    const work = await tmpWork();
    const runCli = (args: string[]) => new Promise<{ code: number; out: string }>((res) => {
      const p = spawn(process.execPath, ["--import", "tsx", "packages/agent/src/cli.ts", ...args], { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (d: Buffer) => { out += d.toString(); });
      p.stderr.on("data", (d: Buffer) => { out += d.toString(); });
      p.on("close", (code) => res({ code: code ?? -1, out }));
    });
    const r = await runCli(["init", "myshort", "--workdir", work]);
    expect(r.code).toBe(0);
    expect((await stat(join(work, "myshort", "brief.md"))).size).toBeGreaterThan(50);
    expect((await stat(join(work, "myshort", "voices.json"))).size).toBeGreaterThan(50);
    expect((await stat(join(work, "myshort", "src", "build.ts"))).size).toBeGreaterThan(50);
  }, 120000);
});

describe("MCP + CLI", () => {
  it("MCP stdio: initialize + tools/list + tools/call", async () => {
    const work = await tmpWork();
    const proc = spawn(process.execPath, ["--import", "tsx", "packages/agent/src/mcp.ts", work], { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] });
    const responses: Array<Record<string, unknown>> = [];
    let buf = "";
    const waitFor = (id: number, timeoutMs = 30000) => new Promise<Record<string, unknown>>((res, rej) => {
      const start = Date.now();
      const iv = setInterval(() => {
        for (const r of responses) if (r["id"] === id) { clearInterval(iv); res(r); return; }
        if (Date.now() - start > timeoutMs) { clearInterval(iv); rej(new Error(`timeout waiting id ${id}; got ${JSON.stringify(responses).slice(0, 500)} stderr-buf=${buf.slice(0, 300)}`)); }
      }, 50);
    });
    proc.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) { if (!line.trim()) continue; try { responses.push(JSON.parse(line) as Record<string, unknown>); } catch { /* ignore */ } }
    });
    const send = (obj: unknown) => proc.stdin.write(JSON.stringify(obj) + "\n");
    try {
      send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
      const init = await waitFor(1);
      expect(((init["result"] as { serverInfo?: { name: string } })?.serverInfo?.name)).toBe("animatic");
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      const list = await waitFor(2);
      const tools = (list["result"] as { tools: Array<{ name: string }> }).tools;
      expect(tools.map((t) => t.name)).toContain("add_dialogue");
      expect(tools.map((t) => t.name)).toContain("render_final");
      send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "create_project", arguments: { width: 320, height: 240 } } });
      const call = await waitFor(3);
      const text = ((call["result"] as { content: Array<{ text: string }> }).content?.[0]?.text ?? "");
      expect(text).toContain("\"ok\":true");
    } finally { proc.kill("SIGKILL"); }
  }, 120000);
  it("CLI qa + describe on a saved scene", async () => {
    const work = await tmpWork();
    const exec = createExecutor(work);
    await exec.execute("create_project", { width: 320, height: 240 });
    await exec.execute("add_character", { id: "hero", kind: "stickman", x: 160, y: 200 });
    await exec.execute("save_scene", { path: "scene.json" });
    const runCli = (args: string[]) => new Promise<{ code: number; out: string }>((res) => {
      const p = spawn(process.execPath, ["--import", "tsx", "packages/agent/src/cli.ts", ...args], { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      p.stdout.on("data", (d: Buffer) => { out += d.toString(); });
      p.stderr.on("data", (d: Buffer) => { out += d.toString(); });
      p.on("close", (code) => res({ code: code ?? -1, out }));
    });
    const qa = await runCli(["qa", join(work, "scene.json"), "--workdir", work]);
    expect(qa.code).toBe(0);
    const desc = await runCli(["describe", join(work, "scene.json"), "--t", "0", "--workdir", work]);
    expect(desc.code).toBe(0);
    expect(desc.out).toContain("hero");
  }, 120000);
});
