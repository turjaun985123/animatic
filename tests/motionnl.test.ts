import { describe, it, expect } from "vitest";
import { Mulberry32, SceneBuilder } from "@animatic/core";
import { buildStickman, createRig } from "@animatic/rig";
import { lintScene } from "@animatic/agent";
import {
  VERB_REGISTRY, VERB_CATEGORIES, findVerb, parseMotionText, parseMotionWithLLM, MotionParseError,
  compilePlan, explainPlan, retrieve, MotionPlanSchema,
} from "@animatic/motion-nl";

const SAFE_VERBS = ["walk", "run", "wave", "point", "jump", "nod", "clap", "sit down", "stand up", "shrug", "glance at", "pick up", "throw", "dance", "spin", "greet", "celebrate", "stare at", "bow", "shake head", "sneak", "hop", "march", "gasp", "cheer", "wave goodbye", "turn around"];
const ADVERBS = ["nervously", "proudly", "happily", "sadly", "quickly", "slowly", "carefully", "eagerly", "boldly", "gently", "calmly", "suddenly", "angrily", "fearfully", ""];
const TARGETS = ["the cake", "the door", "the box", "the table", "the robot", "the hero"];
const ACTORS_POOL = ["robot", "hero"];
function promptSuite(): string[] {
  const rnd = new Mulberry32(20240);
  const out: string[] = [];
  for (let i = 0; i < 100; i++) {
    const actor = ACTORS_POOL[Math.floor(rnd.next() * 2)]!;
    const other = actor === "robot" ? "hero" : "robot";
    const v1 = SAFE_VERBS[Math.floor(rnd.next() * SAFE_VERBS.length)]!;
    const v2 = SAFE_VERBS[Math.floor(rnd.next() * SAFE_VERBS.length)]!;
    const adv = ADVERBS[Math.floor(rnd.next() * ADVERBS.length)]!;
    const tgt = TARGETS[Math.floor(rnd.next() * TARGETS.length)]!;
    const conn = ["then", "afterwards", "while", ",", "and then"][Math.floor(rnd.next() * 5)]!;
    const withTarget = rnd.next() < 0.4;
    const advPart = adv ? `${adv} ` : "";
    const targetPart = withTarget ? ` ${tgt}` : "";
    const secondActor = rnd.next() < 0.3 ? `the ${other} ` : "";
    out.push(`the ${actor} ${advPart}${v1}${targetPart} ${conn} ${secondActor}${v2}`);
  }
  return out;
}
function rigsFor(actors: string[]) {
  return Object.fromEntries(actors.map((a) => [a, { rig: createRig(buildStickman({ height: 170 })) }]));
}
function sceneFor(_planActors: string[], _tracks: never[]): ReturnType<typeof SceneBuilder.create> {
  return SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#dbeafe", duration: 12 });
}

describe("motion-nl (spec 3.2)", () => {
  it("registry has >=150 verbs and every binding resolves", () => {
    expect(VERB_REGISTRY.length).toBeGreaterThanOrEqual(150);
    expect(VERB_CATEGORIES.length).toBeGreaterThanOrEqual(8);
    for (const v of VERB_REGISTRY) {
      if (v.sequence) {
        for (const s of v.sequence) expect(findVerb(s), `${v.verb} -> ${s}`).toBeTruthy();
      } else {
        expect(["loco:", "action:", "combat:", "gaze"].some((p) => v.generator.startsWith(p)), `${v.verb}:${v.generator}`).toBe(true);
      }
    }
  });
  it("100-prompt suite: >=90% parse, >=85% compile with zero QA errors", { timeout: 600000 }, () => {
    const prompts = promptSuite();
    expect(prompts.length).toBe(100);
    let parsed = 0;
    let clean = 0;
    const failures: string[] = [];
    for (const text of prompts) {
      let plan;
      try { plan = parseMotionText(text, { actors: ACTORS_POOL }); parsed++; }
      catch (e) { failures.push(`parse: ${text} :: ${e instanceof Error ? e.message.slice(0, 80) : String(e)}`); continue; }
      try {
        const compiled = compilePlan(plan, { rigs: rigsFor(plan.actors), groundY: 300, sceneWidth: 640 });
        const b = sceneFor(plan.actors, compiled.tracks as never);
        for (const a of plan.actors) b.character(a, buildStickman({ height: 170 }), { x: 0, y: 0 });
        b.addTracks(compiled.tracks as never);
        const scene = b.build();
        scene.duration = Math.max(4, compiled.duration + 0.5);
        const errors = lintScene(scene).filter((i: { severity: string }) => i.severity === "error");
        if (!errors.length) clean++;
        else failures.push(`qa(${errors.map((e) => e.code).join(",")}): ${text}`);
      } catch (e) { failures.push(`compile: ${text} :: ${e instanceof Error ? e.message.slice(0, 90) : String(e)}`); }
    }
    console.log(`motion-nl suite: parsed=${parsed}/100 clean=${clean}/100\n${failures.slice(0, 8).join("\n")}`);
    expect(parsed / 100).toBeGreaterThanOrEqual(0.9);
    expect(clean / 100).toBeGreaterThanOrEqual(0.85);
  });
  it("deterministic compile + explain mentions verbs", () => {
    const plan = parseMotionText("the robot walks to the cake, then waves proudly", { actors: ["robot"] });
    expect(MotionPlanSchema.safeParse(plan).success).toBe(true);
    const a = compilePlan(plan, { rigs: rigsFor(["robot"]), groundY: 300 });
    const b = compilePlan(plan, { rigs: rigsFor(["robot"]), groundY: 300 });
    expect(JSON.stringify(a.tracks)).toBe(JSON.stringify(b.tracks));
    const text = explainPlan(a);
    expect(text).toContain("walk");
    expect(text).toContain("wave");
    expect(a.duration).toBeGreaterThan(0);
  });
  it("timing: while-clause starts with previous beat", () => {
    const plan = parseMotionText("the robot waves while the hero jumps", { actors: ["robot", "hero"] });
    const compiled = compilePlan(plan, { rigs: rigsFor(["robot", "hero"]), groundY: 300 });
    const wave = compiled.beats.find((x) => x.verb === "wave")!;
    const jump = compiled.beats.find((x) => x.verb === "jump")!;
    expect(Math.abs(jump.start - wave.start)).toBeLessThan(0.05);
  });
  it("LLM path: valid JSON accepted, invalid structured error", async () => {
    const good = { complete: async () => JSON.stringify({ version: 1, actors: ["robot"], beats: [{ id: "b0", actor: "robot", verb: "wave", timing: {} }] }) };
    const plan = await parseMotionWithLLM("robot waves", good, { actors: ["robot"] });
    expect(plan.beats[0]!.verb).toBe("wave");
    const bad = { complete: async () => "not json at all" };
    await expect(parseMotionWithLLM("robot waves", bad, { actors: ["robot"] })).rejects.toBeInstanceOf(MotionParseError);
    const schemaBad = { complete: async () => JSON.stringify({ version: 2, actors: [], beats: [] }) };
    await expect(parseMotionWithLLM("robot waves", schemaBad, { actors: ["robot"] })).rejects.toMatchObject({ code: "MOTION_PARSE_INVALID" });
  });
  it("retrieval ranks by energy fit", () => {
    const top = retrieve({ energy: 0.95, tags: ["locomotion"] }, { limit: 3 });
    expect(top.length).toBeGreaterThan(0);
    expect(top[0]!.entry.energy).toBeGreaterThanOrEqual(0.7);
    expect(top[0]!.score).toBeGreaterThan(top[top.length - 1]!.score);
  });
  it("agent tool plan_motion parses, lints clean, applies tracks", async () => {
    const { createExecutor, registerV2Tools } = await import("@animatic/agent");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const exec = registerV2Tools(createExecutor(mkdtempSync(join(tmpdir(), "animatic-mnl-"))));
    await exec.execute("create_project", { name: "mnl", width: 640, height: 360, fps: 30, background: "#dbeafe" });
    await exec.execute("add_character", { id: "robot", kind: "stickman", x: 200, y: 300, height: 170 });
    const before = (exec.project.scene.tracks as unknown[]).length;
    const r = await exec.execute("plan_motion", { text: "the robot walks to the cake, then waves proudly", apply: true });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("unreachable");
    const result = r.result as { beats: unknown[]; lintErrors: unknown[]; applied: boolean; duration: number };
    expect(result.beats.length).toBeGreaterThanOrEqual(2);
    expect(result.lintErrors).toEqual([]);
    expect(result.applied).toBe(true);
    expect((exec.project.scene.tracks as unknown[]).length).toBeGreaterThan(before);
    const bad = await exec.execute("plan_motion", { text: "the robot levitates", actors: ["robot"] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("MOTION_PARSE_INVALID");
  });
  it("unknown verb clause throws structured error with fix hint", () => {
    expect(() => parseMotionText("the robot levitates gracefully", { actors: ["robot"] })).toThrowError(MotionParseError);
    try { parseMotionText("the robot levitates", { actors: ["robot"] }); }
    catch (e) {
      const err = e as MotionParseError;
      expect(err.code).toBe("MOTION_PARSE_INVALID");
      expect(err.fix.length).toBeGreaterThan(5);
    }
  });
});
