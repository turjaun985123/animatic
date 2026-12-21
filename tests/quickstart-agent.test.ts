import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFullExecutor, buildToolCatalog } from "@animatic/agent";

async function tmpWork(): Promise<string> { return mkdtemp(join(tmpdir(), "animatic-qs-")); }

/** Valid MP4: header has ftyp box at byte 4 and the file is non-trivial. */
async function expectValidMp4(path: string): Promise<number> {
  const size = (await stat(path)).size;
  expect(size).toBeGreaterThan(1024);
  const head = await readFile(path);
  expect(head.subarray(4, 8).toString("ascii")).toBe("ftyp");
  return size;
}

describe("docs/QUICKSTART_AGENT.md recipe through the full 93-tool executor", () => {
  it("Recipe A — vertical Short produces a valid MP4 and zero lint errors", async () => {
    const work = await tmpWork();
    const exec = createFullExecutor(work);
    expect(exec.tools.size).toBe(93);

    const caps = await exec.execute("list_capabilities", {});
    expect(caps.ok).toBe(true);

    const steps: Array<[string, Record<string, unknown>]> = [
      ["create_project", { name: "hello-short", width: 1080, height: 1920, fps: 30, aspect: "9:16", background: "#0f172a", backgroundTo: "#1e3a8a" }],
      ["add_character", { id: "mia", look: "ayesha-teacher", x: 300, y: 1500, height: 520 }],
      ["add_character", { id: "leo", look: "rafi-student", x: 760, y: 1500, height: 520 }],
      ["add_dialogue", { character: "mia", text: "Hello everyone, welcome to the show!", emotion: "happy" }],
      ["add_dialogue", { character: "leo", text: "Great to be here with you all.", emotion: "happy" }],
      ["set_emotion", { character: "mia", emotion: "happy" }],
      ["set_camera_lens", { camera: "camera", vignette: 0.2 }],
      ["set_texture", { kind: "paper", opacity: 0.1 }],
      ["set_line_style", { weight: 1.2 }],
    ];
    for (const [tool, input] of steps) {
      const r = await exec.execute(tool, input);
      expect(r.ok, `${tool}: ${r.ok ? "" : JSON.stringify(r.error)}`).toBe(true);
    }

    const lint = await exec.execute("lint_scene", {});
    expect(lint.ok).toBe(true);
    if (!lint.ok) throw new Error("lint failed");
    const summary = (lint.result as { summary: { errors: number } }).summary;
    expect(summary.errors).toBe(0);

    const desc = await exec.execute("describe_frame", { t: 1 });
    expect(desc.ok).toBe(true);
    if (desc.ok) {
      const nodes = (desc.result as { nodes: Array<{ id: string }> }).nodes;
      expect(nodes.map((n) => n.id)).toEqual(expect.arrayContaining(["mia", "leo"]));
    }

    const grade = await exec.execute("score_studio_grade", { lint: true });
    expect(grade.ok).toBe(true);
    if (grade.ok) {
      const overall = (grade.result as { overall: number }).overall;
      expect(overall).toBeGreaterThan(0);
      expect(overall).toBeLessThanOrEqual(100);
    }

    const saved = await exec.execute("save_scene", { path: "scene.json" });
    expect(saved.ok).toBe(true);

    // Small render to keep the test fast; the recipe uses default preset sizes.
    const final = await exec.execute("render_final", { output: "out.mp4", width: 270, height: 480, fps: 15 });
    expect(final.ok, `render_final: ${final.ok ? "" : JSON.stringify(final.error)}`).toBe(true);
    await expectValidMp4(join(work, "out.mp4"));
  }, 300000);

  it("Variation — explainer template is lint-clean and renders a valid MP4", async () => {
    const work = await tmpWork();
    const exec = createFullExecutor(work);
    expect((await exec.execute("create_project", { name: "dialogue-scene", width: 1280, height: 720, fps: 30, aspect: "16:9" })).ok).toBe(true);
    const fill = await exec.execute("fill_template", {
      template: "explainer",
      data: { title: "How Rivers Shape Valleys", lines: ["Rivers carve valleys over thousands of years.", "That is why valleys widen near their mouths."] },
      apply: true,
    });
    expect(fill.ok, `fill_template: ${fill.ok ? "" : JSON.stringify(fill.error)}`).toBe(true);
    const lint = await exec.execute("lint_scene", {});
    expect(lint.ok).toBe(true);
    if (lint.ok) expect((lint.result as { summary: { errors: number } }).summary.errors).toBe(0);
    const final = await exec.execute("render_final", { output: "out.mp4", width: 320, height: 180, fps: 15 });
    expect(final.ok, `render_final: ${final.ok ? "" : JSON.stringify(final.error)}`).toBe(true);
    await expectValidMp4(join(work, "out.mp4"));
  }, 300000);

  it("Variation — 2.5D Part-Kit scene with a scene angle is lint-clean", async () => {
    const work = await tmpWork();
    const exec = createFullExecutor(work);
    expect((await exec.execute("create_project", { name: "part-scene", width: 1280, height: 720, fps: 30 })).ok).toBe(true);
    const part = await exec.execute("create_part_scene", { replace: true });
    expect(part.ok, `create_part_scene: ${part.ok ? "" : JSON.stringify(part.error)}`).toBe(true);
    const angle = await exec.execute("set_scene_angle", { angle: "three-quarter-left", yaw: 18, pitch: -4 });
    expect(angle.ok, `set_scene_angle: ${angle.ok ? "" : JSON.stringify(angle.error)}`).toBe(true);
    const lint = await exec.execute("lint_scene", {});
    expect(lint.ok).toBe(true);
    if (lint.ok) expect((lint.result as { summary: { errors: number } }).summary.errors).toBe(0);
  }, 120000);
});

describe("docs/tools.json catalog", () => {
  it("lists every executor tool exactly once, with typed inputs", async () => {
    const exec = createFullExecutor(await tmpWork());
    const catalog = buildToolCatalog(exec);
    expect(catalog.count).toBe(exec.tools.size);
    const names = catalog.tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of exec.tools.keys()) expect(names).toContain(name);

    const committed = JSON.parse(await readFile(join(process.cwd(), "docs", "tools.json"), "utf8")) as { count: number; tools: Array<{ name: string; description: string; inputs: Record<string, { type: string }> }> };
    expect(committed.count).toBe(catalog.count);
    expect(committed.tools.map((t) => t.name)).toEqual(names);
    for (const t of committed.tools) {
      expect(t.description.length).toBeGreaterThan(0);
      expect(typeof t.inputs).toBe("object");
      for (const [k, v] of Object.entries(t.inputs)) {
        expect(k.length).toBeGreaterThan(0);
        expect(typeof v.type).toBe("string");
      }
    }
    // Tools with inputs (e.g. add_character) expose required flags and types.
    const addChar = catalog.tools.find((t) => t.name === "add_character");
    expect(addChar?.inputs["id"]?.required).toBe(true);
    expect(addChar?.inputs["look"]?.required).toBe(false);
  });
});
