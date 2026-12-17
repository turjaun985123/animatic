import { describe, it, expect, beforeAll } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExecutor, registerV2Tools, registerAudioTools, registerPlannerTools, type ToolResult, type ToolExecutor } from "@animatic/agent";

async function errOf(exec: ToolExecutor, name: string, input: unknown): Promise<{ code: string; what: string; why: string; fix: string; fixCall?: { tool: string; input: unknown } }> {
  const r: ToolResult = await exec.execute(name, input);
  expect(r.ok, `${name} should fail`).toBe(false);
  if (r.ok) throw new Error("unreachable");
  return r.error;
}

describe("v2.5 error UX + doctor", () => {
  let exec: ToolExecutor;
  let toolNames: string[];
  beforeAll(async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-v25-"));
    exec = registerPlannerTools(registerAudioTools(registerV2Tools(createExecutor(workDir))));
    const created = await exec.execute("create_project", { name: "v25", width: 640, height: 360, fps: 30, background: "#dbeafe" });
    expect(created.ok).toBe(true);
    const added = await exec.execute("add_character", { id: "hero", kind: "stickman", x: 320, y: 300, height: 170 });
    expect(added.ok).toBe(true);
    const caps = await exec.execute("list_capabilities", {});
    expect(caps.ok).toBe(true);
    toolNames = caps.ok ? (caps.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name) : [];
  });

  it("every injected error carries {what, why, fix} and >=80% are auto-fixable in one step", async () => {
    const cases: Array<[string, unknown]> = [
      ["no_such_tool_xyz", {}],
      ["add_character", {}],
      ["add_action", { character: "hero", action: "fly" }],
      ["add_dialogue", { character: "ghost", text: "boo" }],
      ["set_emotion", { character: "hero", emotion: "ecstatic" }],
      ["retime_dialogue", { dialogueId: "nope", audio: "x.wav" }],
      ["load_scene", { path: "/definitely/missing/scene.json" }],
      ["add_transition", { transition: "explode" }],
    ];
    const errors = [];
    for (const [name, input] of cases) errors.push(await errOf(exec, name, input));
    for (const e of errors) {
      expect(e.what.length).toBeGreaterThan(3);
      expect(e.why.length).toBeGreaterThan(3);
      expect(e.fix.length).toBeGreaterThan(3);
    }
    const autoFixable = errors.filter((e) => e.fixCall !== undefined || toolNames.some((t) => e.fix.includes(t)));
    const ratio = autoFixable.length / errors.length;
    console.log(`error-UX auto-fixable: ${autoFixable.length}/${errors.length} = ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThanOrEqual(0.8);
    expect(errors.filter((e) => e.fixCall).length).toBeGreaterThanOrEqual(2);
  });

  it("doctor reports ffmpeg/gpu/skia/cpu/fonts/cache/plugins and passes on this machine", async () => {
    const r = await exec.execute("doctor", {});
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("unreachable");
    const checks = (r.result as { checks: Record<string, unknown> }).checks;
    for (const key of ["ffmpeg", "gpu", "skia", "cpu", "fonts", "cache", "plugins"]) {
      expect(checks[key], `doctor.checks.${key}`).toBeTruthy();
    }
    const fonts = checks["fonts"] as { bengali?: boolean };
    expect(typeof fonts.bengali).toBe("boolean");
    const cpu = checks["cpu"] as { cores: number };
    expect(cpu.cores).toBeGreaterThan(0);
  });

  it("COOKBOOK.md only references real tool names", async () => {
    const md = await readFile("docs/COOKBOOK.md", "utf8");
    const mentioned = [...md.matchAll(/`([a-z][a-z0-9_]+)`/g)].map((m) => m[1]!).filter((n) => n.includes("_"));
    const snake = [...new Set(mentioned)];
    const unknown = snake.filter((n) => !toolNames.includes(n) && !["scene_json", "run_jsonl"].includes(n));
    expect(unknown, `cookbook mentions unknown tools: ${unknown.join(",")}`).toEqual([]);
    expect(md).toContain("## Recipe");
  });
});
