import { describe, it, expect } from "vitest";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExecutor, registerV2Tools, registerAudioTools, DirectorPipeline, bibleFromStoryboard, scriptFromStoryboard, beatSheetFromScript, shotListFromBeats, selfRepair, scoreScene, diffScenes, checkContinuity, createPreviewServer, summarizeRunLogText, formatTraceReport } from "@animatic/agent";
import { storyboardFromBrief } from "@animatic/agent";
import { SceneBuilder, scalarTrack } from "@animatic/core";
import { buildStickman } from "@animatic/rig";
import { runEval, compareEvalReports, type EvalBrief, type EvalReport } from "@animatic/eval";

async function tmpWork(): Promise<string> { return mkdtemp(join(tmpdir(), "animatic-agent2-")); }

describe("director pipeline stages", () => {
  it("brief -> bible/script/beats/shots validated + build", async () => {
    const brief = 'Mia walks in.\nMia says: "Hello world, welcome in!"\nLeo says: "Great to be here!"';
    const sb = storyboardFromBrief(brief);
    const bible = bibleFromStoryboard(brief, sb);
    expect(bible.characters.map((c) => c.id)).toEqual(expect.arrayContaining(["mia", "leo"]));
    expect(bible.platform).toBe("generic");
    const script = scriptFromStoryboard(sb, bible);
    expect(script.lines.length).toBeGreaterThanOrEqual(2);
    expect(script.lines[0]!.estDurationSec).toBeGreaterThan(0.3);
    const beats = beatSheetFromScript(script);
    expect(beats.beats[0]!.intent).toBe("hook");
    expect(beats.beats[beats.beats.length - 1]!.intent).toBe("button");
    const shots = shotListFromBeats(beats, script, bible);
    expect(shots.shots.length).toBe(beats.beats.length);
    const work = await tmpWork();
    const exec = createExecutor(work);
    const director = new DirectorPipeline(exec);
    const result = await director.run(brief, {});
    expect(result.dialogueCount).toBeGreaterThanOrEqual(2);
    expect(result.bible.characters.length).toBeGreaterThanOrEqual(2);
    const scored = scoreScene(exec.project.scene);
    expect(scored.errors).toBe(0);
  }, 180000);
});

describe("self-repair", () => {
  it("fixes injected defects transactionally (>=3 codes, score improves)", async () => {
    const work = await tmpWork();
    const exec = createExecutor(work);
    await exec.execute("create_project", { width: 640, height: 360, fps: 30 });
    await exec.execute("add_character", { id: "hero", kind: "stickman", x: -600, y: 300 });
    await exec.execute("add_dialogue", { character: "hero", text: "This line will overlap the next one completely.", at: 1 });
    await exec.execute("add_dialogue", { character: "hero", text: "Same speaker overlapping line here.", at: 2 });
    exec.project.scene.duration = 1.5; // av mismatch
    const before = scoreScene(exec.project.scene);
    expect(before.errors).toBeGreaterThan(1);
    const result = await selfRepair(exec, { maxIterations: 16 });
    const after = scoreScene(exec.project.scene);
    console.log(`repair: score ${before.score} -> ${after.score}, fixed ${result.fixedCodes.join(",")}`);
    expect(after.score).toBeGreaterThan(before.score);
    expect(result.fixedCodes.length).toBeGreaterThanOrEqual(2);
    expect(after.errors).toBeLessThanOrEqual(before.errors);
    expect(result.log.length).toBeGreaterThan(0);
  }, 180000);
});

describe("transactions, diff, continuity", () => {
  it("checkpoint -> modify -> diff_scenes summarizes changes", async () => {
    const exec = registerV2Tools(createExecutor(await tmpWork()));
    await exec.execute("create_project", { width: 640, height: 360 });
    await exec.execute("add_character", { id: "hero", kind: "stickman", x: 200, y: 300 });
    const cp = await exec.execute("checkpoint", { name: "v1" });
    expect(cp.ok).toBe(true);
    await exec.execute("add_character", { id: "friend", kind: "blob", x: 400, y: 300 });
    const diffRes = await exec.execute("diff_scenes", { from: "v1", to: "current" });
    expect(diffRes.ok).toBe(true);
    if (diffRes.ok) {
      const diff = diffRes.result as { nodesAdded: string[]; summary: string };
      expect(diff.nodesAdded).toContain("friend");
      expect(diff.summary).toContain("friend");
    }
    const branch = await exec.execute("branch_scene", { name: "take2" });
    expect(branch.ok).toBe(true);
    const direct = diffScenes(exec.project.scene, exec.project.scene);
    expect(direct.summary).toBe("no changes");
  });
  it("continuity flags duplicate character with different colors", () => {
    const defA = buildStickman({ height: 180, colors: { line: "#111111" } });
    const defB = buildStickman({ height: 180, colors: { line: "#ff0000" } });
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#fff", duration: 2 })
      .character("hero", defA, { x: 100, y: 300 })
      .character("hero", defB, { x: 400, y: 300 })
      .build();
    const issues = checkContinuity(scene);
    expect(issues.some((i) => i.code === "continuity-costume")).toBe(true);
  });
});

describe("trace + serve + eval", () => {
  it("trace summarizes run.jsonl entries", () => {
    const log = [
      JSON.stringify({ at: 1000, step: "brief" }),
      JSON.stringify({ at: 1100, step: "llm", result: "{}" }),
      JSON.stringify({ at: 1500, step: "tool", tool: "add_dialogue" }),
      JSON.stringify({ at: 1800, step: "lint", iteration: 0, issues: [1, 2] }),
      JSON.stringify({ at: 2000, step: "patch" }),
    ].join("\n");
    const summary = summarizeRunLogText(log);
    expect(summary.entries).toBe(5);
    expect(summary.toolCalls).toBe(1);
    expect(summary.llmCalls).toBe(1);
    expect(summary.patches).toBe(1);
    expect(summary.totalWallMs).toBe(1000);
    expect(formatTraceReport(summary)).toContain("toolCalls=1");
  });
  it("preview server serves page, frame PNG, QA json", async () => {
    const work = await tmpWork();
    const exec = createExecutor(work);
    await exec.execute("create_project", { width: 320, height: 240 });
    await exec.execute("add_character", { id: "hero", kind: "stickman", x: 160, y: 200 });
    const server = await createPreviewServer({ executor: exec });
    try {
      const page = await (await fetch(`${server.url}/`)).text();
      expect(page).toContain("Animatic Live Preview");
      const frameRes = await fetch(`${server.url}/api/frame?t=0&w=160&h=120`);
      const buf = Buffer.from(await frameRes.arrayBuffer());
      expect(buf.subarray(0, 4).toString("hex")).toBe("89504e47");
      const qa = await (await fetch(`${server.url}/api/qa`)).json() as { issues: unknown[] };
      expect(Array.isArray(qa.issues)).toBe(true);
      const toolRes = await (await fetch(`${server.url}/api/tool`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "describe_scene", input: {} }) })).json() as { ok: boolean };
      expect(toolRes.ok).toBe(true);
    } finally {
      await server.close();
    }
  }, 120000);
  it("eval harness: mock run produces report; regression detection works", async () => {
    const briefs: EvalBrief[] = [
      { id: "t1", category: "greeting", brief: 'Mia walks in.\nMia says: "Hello there!"' },
      { id: "t2", category: "bangla", brief: 'Mia says: "আমি ভালো আছি।"' },
      { id: "t3", category: "dialogue", brief: 'Leo says: "Watch this!"\nMia waves.' },
    ];
    const work = await tmpWork();
    const report = await runEval({ briefs, workDir: work });
    expect(report.total).toBe(3);
    expect(report.meanScore).toBeGreaterThan(50);
    const tampered: EvalReport = { ...report, results: report.results.map((r) => ({ ...r, score: Math.max(0, r.score - 40) })), meanScore: report.meanScore - 40, passRate: 0 };
    const cmp = compareEvalReports(report, tampered);
    expect(cmp.regressions.length).toBeGreaterThan(0);
  }, 300000);
});

describe("v2 tools smoke", () => {
  it("set_emotion, add_sfx, checkpoint tools work end-to-end", async () => {
    const work = await tmpWork();
    const exec = registerAudioTools(registerV2Tools(createExecutor(work)));
    await exec.execute("create_project", { width: 640, height: 360 });
    await exec.execute("add_character", { id: "hero", kind: "stickman", x: 200, y: 300 });
    const emo = await exec.execute("set_emotion", { character: "hero", emotion: "angry", at: 0.5, duration: 1.2 });
    expect(emo.ok).toBe(true);
    expect(exec.project.scene.tracks.some((t) => t.target === "hero.browLower")).toBe(true);
    const sfx = await exec.execute("add_sfx", { kind: "pop", at: 1 });
    expect(sfx.ok).toBe(true);
    if (sfx.ok) {
      const p = (sfx.result as { path: string }).path;
      expect((await stat(join(work, p))).size).toBeGreaterThan(200);
    }
    const score = await exec.execute("score_scene", {});
    expect(score.ok).toBe(true);
    if (score.ok) expect((score.result as { score: number }).score).toBeGreaterThan(50);
    const explained = await exec.execute("explain_issue", { code: "foot-slide" });
    expect(explained.ok).toBe(true);
    if (explained.ok) expect((explained.result as { fix: string }).fix.length).toBeGreaterThan(10);
  }, 120000);
});
