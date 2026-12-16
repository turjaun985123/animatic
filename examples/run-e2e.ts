#!/usr/bin/env tsx
/**
 * E2E acceptance clips (Phase 7). Usage: npx tsx examples/run-e2e.ts [1|2|3|all]
 * Outputs go to examples/out/. All speech is synthesized locally (formant synth).
 */
import { mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createExecutor, PlannerLoop, HeuristicLLMClient, MockLLMClient } from "@animatic/agent";
import { renderVideo, hashFrames } from "@animatic/render";
import { frameBounds } from "@animatic/motion";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "examples", "out");
const workDir = join(outDir, "work");
async function lintOk(exec: ReturnType<typeof createExecutor>, label: string): Promise<void> {
  const r = await exec.execute("lint_scene", {});
  if (!r.ok) throw new Error(`${label}: lint failed to run`);
  const { issues, summary } = r.result as { issues: Array<{ code: string; severity: string; message: string }>; summary: { errors: number; warnings: number } };
  console.log(`[${label}] QA: ${summary.errors} errors, ${summary.warnings} warnings`);
  for (const i of issues) console.log(`  ${i.severity} ${i.code}: ${i.message}`);
  if (summary.errors > 0) throw new Error(`${label}: QA errors remain (see above)`);
}
async function e2e1(): Promise<void> {
  const label = "e2e1";
  const exec = createExecutor(workDir);
  await exec.execute("create_project", { name: "e2e1-stickman", width: 640, height: 360, fps: 30, background: "#dbeafe", backgroundTo: "#fef3c7" });
  await exec.execute("set_background", { kind: "studio" });
  await exec.execute("add_character", { id: "hero", kind: "stickman", x: 70, y: 300, height: 180 });
  // walk in (70 -> 310)
  const w = await exec.execute("add_action", { character: "hero", action: "walk", at: 0.2, params: { distance: 240, direction: 1 } });
  if (!w.ok) throw new Error(`walk in failed: ${JSON.stringify(w)}`);
  const walkDur = (w.result as { duration: number }).duration;
  const waveAt = 0.2 + walkDur + 0.15;
  await exec.execute("add_action", { character: "hero", action: "wave", at: waveAt });
  const dlg = await exec.execute("add_dialogue", { character: "hero", text: "Hello, welcome to Animatic! All made with code.", emotion: "happy", at: waveAt + 1.25 });
  if (!dlg.ok) throw new Error(`dialogue failed: ${JSON.stringify(dlg)}`);
  const dlgEnd = (dlg.result as { end: number }).end;
  // walk out to the right edge
  const out = await exec.execute("add_action", { character: "hero", action: "walk", at: dlgEnd + 0.2, params: { distance: 330, direction: 1 } });
  if (!out.ok) throw new Error(`walk out failed: ${JSON.stringify(out)}`);
  const outDur = (out.result as { duration: number }).duration;
  exec.project.scene.duration = dlgEnd + 0.2 + outDur + 0.2;
  await exec.execute("add_marker", { name: "exit", t: dlgEnd + 0.2 + outDur });
  await exec.execute("save_scene", { path: "e2e1.scene.json" });
  await lintOk(exec, label);
  const qaRes = await exec.execute("run_lipsync_qa", { character: "hero" });
  console.log(`[${label}] lipsync QA:`, JSON.stringify(qaRes.ok ? qaRes.result : qaRes));
  const hashes = hashFrames(exec.project.scene, [0.5, 2.0, 4.0], { width: 320, height: 180 });
  const hashes2 = hashFrames(exec.project.scene, [0.5, 2.0, 4.0], { width: 320, height: 180 });
  console.log(`[${label}] determinism hashes match:`, JSON.stringify(hashes) === JSON.stringify(hashes2));
  const outPath = join(outDir, "e2e1-stickman.mp4");
  const rendered = await renderVideo(exec.project.scene, { outputPath: outPath, width: 640, height: 360, fps: 30, baseDir: workDir, crf: 20, encoderPreset: "medium" });
  console.log(`[${label}] rendered ${outPath} frames=${rendered.frames} duration=${rendered.duration.toFixed(2)}s`);
}
async function e2e2(): Promise<void> {
  const label = "e2e2";
  const exec = createExecutor(workDir);
  await exec.execute("create_project", { name: "e2e2-dialogue", width: 854, height: 480, fps: 30, background: "#fde68a" });
  await exec.execute("set_background", { kind: "room" });
  await exec.execute("add_character", { id: "mia", kind: "stickman", x: 260, y: 400, height: 180 });
  await exec.execute("add_character", { id: "leo", kind: "humanoid", x: 580, y: 400, height: 176 });
  await exec.execute("add_prop", { id: "table1", kind: "table", x: 420, y: 430 });
  // shot 1: wide two-shot (default camera centered 427,240 zoom1 -> set explicitly)
  await exec.execute("set_camera", { x: 427, y: 240, zoom: 1, at: 0, duration: 0.05 });
  const lines: Array<{ char: string; text: string; at: number; emotion?: string; action?: string }> = [
    { char: "mia", text: "Leo, did you really build this whole cartoon with code?", at: 0.6, emotion: "surprised", action: "point" },
    { char: "leo", text: "Every frame. Every blink. Even the walk cycle is just math.", at: 5.2, emotion: "happy", action: "shrug" },
    { char: "mia", text: "Show me the wave first, then the big finish.", at: 9.4, action: "wave" },
    { char: "leo", text: "Wait wait wait — look at that lip sync!", at: 12.6, emotion: "excited", action: "surprisePop" },
    { char: "mia", text: "I can see your mouth moving before the sound even lands.", at: 16.2, emotion: "happy", action: "nod" },
  ];
  const ends: Record<string, number> = {};
  for (const line of lines) {
    // one intentional overlap: Mia's 4th line (index 3 is Leo excited)... overlap Leo line 4 over Mia line 3 tail handled by explicit at below
    const r = await exec.execute("add_dialogue", { character: line.char, text: line.text, emotion: line.emotion, at: line.at });
    if (!r.ok) throw new Error(`dialogue failed: ${JSON.stringify(r)}`);
    ends[line.char] = (r.result as { end: number }).end;
    if (line.action) {
      const act = await exec.execute("add_action", { character: line.char, action: line.action, at: line.at + 0.15, params: { duration: line.action === "wave" ? 1.1 : undefined } });
      if (!act.ok) console.log(`[${label}] action ${line.action} warning: ${JSON.stringify(act)}`);
    }
  }
  // intentional overlap: Leo interrupts Mia's last line tail by 0.6s (explicit at before her end)
  const overlap = await exec.execute("add_dialogue", { character: "leo", text: "Exactly! That is the whole point!", emotion: "excited", at: 18.6 });
  if (!overlap.ok) throw new Error(`overlap dialogue failed: ${JSON.stringify(overlap)}`);
  const totalEnd = Math.max(20, (overlap.result as { end: number }).end + 0.4);
  exec.project.scene.duration = totalEnd;
  // camera cuts: closeup Mia at 5s, wide again at 12s, closeup Leo at 16s
  const mia = { x: 260, y: 400 }, leo = { x: 580, y: 400 };
  const closeMia = frameBounds({ x: mia.x - 90, y: mia.y - 200, w: 180, h: 210 }, 854, 480, 0.12);
  const closeLeo = frameBounds({ x: leo.x - 90, y: leo.y - 200, w: 180, h: 210 }, 854, 480, 0.12);
  await exec.execute("set_camera", { x: closeMia.x, y: closeMia.y, zoom: closeMia.zoom, at: 5.0, duration: 0.08 });
  await exec.execute("set_camera", { x: 427, y: 240, zoom: 1, at: 12.0, duration: 0.08 });
  await exec.execute("set_camera", { x: closeLeo.x, y: closeLeo.y, zoom: closeLeo.zoom, at: 16.0, duration: 0.08 });
  await exec.execute("set_camera", { x: 427, y: 240, zoom: 1, at: 19.0, duration: 0.08 });
  await exec.execute("save_scene", { path: "e2e2.scene.json" });
  await lintOk(exec, label);
  const outPath = join(outDir, "e2e2-dialogue.mp4");
  const rendered = await renderVideo(exec.project.scene, { outputPath: outPath, width: 854, height: 480, fps: 30, baseDir: workDir, crf: 20, encoderPreset: "medium" });
  console.log(`[${label}] rendered ${outPath} frames=${rendered.frames} duration=${rendered.duration.toFixed(2)}s`);
}
const SHORT_BRIEF = `# The Clockmaker's Apprentice

Mia walks in.
Mia says: "Leo, your new invention had better be good."
Leo says: "It tells stories all by itself, Mia. Watch closely."
Leo says: "Only code. Every character is just numbers dancing."
Mia says: "Then make it dance, clockmaker. Show me a story."
Leo waves.
Leo says: "First, the hero walks in and says hello to everyone."
Mia says: "Hello everyone! I am made entirely of mathematics."
Leo says: "And I taught her to talk, one phoneme at a time."
Mia says: "My mouth opens before the sound arrives. Magic?"
Leo says: "Not magic. Anticipation. Sixty milliseconds of it."
Mia says: "Then roll it, Leo. Roll the whole adventure!"
Leo says: "Rolling now. Welcome to the little engine that could."
`;
async function e2e3(): Promise<void> {
  const label = "e2e3";
  await mkdir(workDir, { recursive: true });
  // 1) record a run with the heuristic planner (deterministic stand-in for a live LLM)
  const recordLog = join(outDir, "e2e3-record-run.jsonl");
  await rm(recordLog, { force: true }); // planner appends: never replay a stale log
  const exec1 = createExecutor(workDir);
  const planner1 = new PlannerLoop(new HeuristicLLMClient(), exec1);
  const recorded = await planner1.run(SHORT_BRIEF, { workDir, maxIterations: 2, logPath: recordLog, aspect: "9:16" });
  console.log(`[${label}] recorded storyboard beats=${recorded.storyboard.beats.length} duration=${recorded.scene.duration.toFixed(1)}s`);
  // 2) replay through MockLLMClient reading the recorded run.jsonl (the acceptance path)
  const mock = await MockLLMClient.fromRunLogFile(recordLog);
  const exec2 = createExecutor(workDir);
  const planner2 = new PlannerLoop(mock, exec2);
  const replayLog = join(outDir, "e2e3-replay-run.jsonl");
  await rm(replayLog, { force: true });
  const result = await planner2.run(SHORT_BRIEF, { workDir, maxIterations: 2, logPath: replayLog, aspect: "9:16" });
  console.log(`[${label}] replayed: dialogue=${result.scene.dialogue.length} tracks=${result.scene.tracks.length} duration=${result.scene.duration.toFixed(1)}s lintErrors=${result.lint.summary.errors}`);
  if (result.scene.duration < 50) throw new Error(`e2e3 scene too short: ${result.scene.duration}s (target ~60s)`);
  exec2.project.scene.duration = Math.max(result.scene.duration, 60);
  await exec2.execute("save_scene", { path: "e2e3.scene.json" });
  await lintOk(exec2, label);
  const scenePath = join(workDir, "e2e3.scene.json");
  const outPath = join(outDir, "e2e3-short.mp4");
  const t0 = Date.now();
  const rendered = await renderVideo(exec2.project.scene, { outputPath: outPath, preset: "shorts", fps: 30, baseDir: workDir, workers: 4, scenePath, crf: 20, encoderPreset: "medium" });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[${label}] rendered ${outPath} ${rendered.width}x${rendered.height} frames=${rendered.frames} in ${secs}s (${(((rendered.frames / 30) / (Number(secs) || 1)).toFixed(2))}x realtime)`);
}
async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const which = process.argv[2] ?? "all";
  const t0 = Date.now();
  if (which === "1" || which === "all") await e2e1();
  if (which === "2" || which === "all") await e2e2();
  if (which === "3" || which === "all") await e2e3();
  console.log(`E2E done in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${outDir}`);
  await writeFile(join(outDir, "e2e-report.json"), JSON.stringify({ which, finishedAtFrames: "see logs" }, null, 2)).catch(() => undefined);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
