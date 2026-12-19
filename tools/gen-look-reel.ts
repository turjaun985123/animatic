#!/usr/bin/env tsx
/**
 * v4 Phase 0 — Look Reel baseline generator.
 * Builds 12 fixed clips through the real 75-tool executor, renders MP4s +
 * contact sheets at 480x270 and records deterministic frame hashes + SGS in
 * eval/baseline-v3/. Deterministic output (no timestamps/wall clock).
 * Usage: pnpm tsx tools/gen-look-reel.ts [--no-video]
 */
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFullExecutor, scoreStudioGrade, summarizeSgs, type SgsReport } from "@animatic/agent";
import { parseScene, renderFrame, type SceneDocument } from "@animatic/core";
import { applyPostFx, canvasToRaw, contactSheet, renderFrameToCanvas, renderVideo, type PostFxStep } from "@animatic/render";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "eval", "baseline-v3");
const WORK = "/tmp/opencode/animatic-reel-work";
const W = 480, H = 270, FPS = 24;
const noVideo = process.argv.includes("--no-video");

interface ClipDef { id: string; title: string; build: (run: Run) => Promise<void> }
type Run = (name: string, input: unknown) => Promise<Record<string, unknown>>;

async function makeScene(id: string, build: (run: Run) => Promise<void>): Promise<{ scene: SceneDocument; workDir: string }> {
  const workDir = join(WORK, id);
  await rm(workDir, { recursive: true, force: true });
  await mkdir(workDir, { recursive: true });
  const ex = createFullExecutor(workDir);
  const run: Run = async (name, input) => {
    const r = await ex.execute(name, input);
    if (!r.ok) throw new Error(`${id}: tool ${name} failed (${r.error.code}): ${r.error.message}`);
    return (r.result ?? {}) as Record<string, unknown>;
  };
  await run("create_project", { name: id, width: W, height: H, fps: FPS, background: "#0f172a", backgroundTo: "#334155" });
  await run("set_background", { kind: "room" });
  await build(run);
  // Ensure a minimum base duration, keep scene valid.
  const scene = parseScene(ex.project.scene);
  scene.duration = Math.max(scene.duration, Math.min(3, Math.max(2.0, scene.duration)));
  return { scene, workDir };
}

const CLIPS: ClipDef[] = [
  {
    id: "01-stickman-walk", title: "Stickman walk cycle",
    build: async (run) => {
      await run("add_character", { id: "hero", kind: "stickman", x: 70, y: 240, height: 150 });
      await run("add_action", { character: "hero", action: "walk", at: 0.1, params: { distance: 260, direction: 1, style: "bouncy" } });
      await run("add_marker", { name: "walk-in", t: 0.1 });
      await run("set_camera", { x: 240, y: 135, zoom: 1.05, at: 0.1, duration: 1.8 });
    },
  },
  {
    id: "02-bangla-dialogue", title: "Bangla dialogue + lip-sync",
    build: async (run) => {
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 170, y: 245, height: 165 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3.2, seed: 4 } });
      await run("add_dialogue", { character: "ayesha", text: "আমি আজ অনেক খুশি!", emotion: "happy", at: 0.25 });
      await run("add_music", { mood: "happy", bpm: 96, duration: 4, gainDb: -18, seed: 2 });
      await run("set_camera", { x: 170, y: 130, zoom: 1.25, at: 0.2, duration: 2.2 });
    },
  },
  {
    id: "03-three-char-crowd", title: "Three-character crowd",
    build: async (run) => {
      await run("set_background", { kind: "outdoors" });
      await run("add_character", { id: "rafi", kind: "humanoid", preset: "rafi", x: 140, y: 235, height: 150 });
      await run("add_character", { id: "nusrat", kind: "humanoid", preset: "nusrat", x: 260, y: 240, height: 138 });
      await run("add_character", { id: "babu", kind: "humanoid", preset: "haripada-babu", x: 360, y: 230, height: 160 });
      await run("add_action", { character: "rafi", action: "wave", at: 0.2, params: { duration: 1.6 } });
      await run("add_action", { character: "nusrat", action: "dance", at: 0.3, params: { duration: 2.0 } });
      await run("add_action", { character: "babu", action: "nod", at: 0.5, params: { duration: 1.2 } });
      await run("add_marker", { name: "greet", t: 0.2 });
      await run("set_camera", { x: 250, y: 160, zoom: 1.0, at: 0.2, duration: 2.4 });
    },
  },
  {
    id: "04-run-jump", title: "Run + jump",
    build: async (run) => {
      await run("add_character", { id: "runner", kind: "humanoid", preset: "rafi", x: 60, y: 240, height: 150 });
      const w = await run("add_action", { character: "runner", action: "run", at: 0.1, params: { distance: 220, direction: 1 } });
      const end = Number(w["at"] ?? 0.1) + Number(w["duration"] ?? 1.4);
      await run("add_action", { character: "runner", action: "jump", at: end + 0.05, params: { height: 95 } });
      await run("add_marker", { name: "jump", t: end + 0.05 });
      await run("set_camera", { x: 300, y: 130, zoom: 1.1, at: 0.1, duration: Math.max(1.5, end) });
    },
  },
  {
    id: "05-sad-closeup", title: "Sad close-up",
    build: async (run) => {
      await run("set_background", { kind: "room", color: "#1e293b" });
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 240, y: 250, height: 165 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3, seed: 11 } });
      await run("add_dialogue", { character: "ayesha", text: "I thought you would stay.", emotion: "sad", at: 0.3 });
      await run("set_camera", { x: 240, y: 120, zoom: 1.7, at: 0.2, duration: 2.4 });
      await run("apply_postfx", { stack: [], grade: "noir", grain: 0.04 });
    },
  },
  {
    id: "06-comedy-take", title: "Comedic take (spit-take)",
    build: async (run) => {
      await run("add_character", { id: "rafi", kind: "humanoid", preset: "rafi", x: 200, y: 245, height: 150 });
      await run("add_action", { character: "rafi", action: "surprisePop", at: 0.25, params: { duration: 0.9, exaggeration: 1.6 } });
      await run("add_action", { character: "rafi", action: "shrug", at: 1.3, params: { duration: 1.0 } });
      await run("add_prop", { id: "box", kind: "box", x: 300, y: 230, scale: 0.8 });
      await run("add_sfx", { kind: "boing", at: 0.28, gainDb: -8 });
      await run("add_marker", { name: "take", t: 0.25 });
      await run("set_camera", { x: 230, y: 140, zoom: 1.15, at: 0.1, duration: 0.7 });
    },
  },
  {
    id: "07-dance", title: "Dance loop",
    build: async (run) => {
      await run("set_background", { kind: "stage" });
      await run("add_character", { id: "nusrat", kind: "humanoid", preset: "nusrat", x: 240, y: 240, height: 150 });
      await run("add_action", { character: "nusrat", action: "dance", at: 0.1, params: { duration: 2.6, style: "bouncy" } });
      await run("add_music", { mood: "excited", bpm: 124, duration: 4, gainDb: -12, drums: true, seed: 9 });
      await run("add_particles", { id: "sparkles", preset: "sparkle", x: 240, y: 70, rate: 12, seed: 3 });
      await run("set_camera", { x: 240, y: 120, zoom: 1.3, at: 0.2, duration: 2.2 });
    },
  },
  {
    id: "08-dramatic-pushin", title: "Dramatic push-in",
    build: async (run) => {
      await run("set_background", { kind: "outdoors", color: "#7c2d12", gradientTo: "#f59e0b" });
      await run("add_character", { id: "hero", kind: "humanoid", x: 240, y: 245, height: 160, colors: { shirt: "#7f1d1d", hair: "#111827" }, hairStyle: "tuft" });
      await run("add_action", { character: "hero", action: "idle", at: 0, params: { duration: 3.2, seed: 21 } });
      await run("set_camera", { x: 240, y: 135, zoom: 1.0, at: 0 });
      await run("set_camera", { x: 240, y: 115, zoom: 1.65, at: 0.1, duration: 2.4 });
      await run("apply_postfx", { stack: [{ effect: "bloom", threshold: 0.6, strength: 0.35, radius: 4 }], grade: "cinema", grain: 0.05 });
      await run("add_marker", { name: "push-in", t: 0.1 });
    },
  },
  {
    id: "09-night-scene", title: "Night scene",
    build: async (run) => {
      await run("set_background", { kind: "outdoors", color: "#0b1026", gradientTo: "#1e3a8a" });
      await run("add_prop", { id: "moon", kind: "ball", x: 380, y: 60, scale: 0.7, color: "#fef3c7" });
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 200, y: 245, height: 160 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3, seed: 5 } });
      await run("add_music", { mood: "calm", bpm: 72, duration: 4, gainDb: -16, seed: 8 });
      await run("add_particles", { id: "stars", preset: "stars", x: 240, y: 40, rate: 8, seed: 7 });
      await run("apply_postfx", { stack: [], grade: "noir", grain: 0.03 });
      await run("set_camera", { x: 260, y: 130, zoom: 1.1, at: 0.2, duration: 2.4 });
    },
  },
  {
    id: "10-rain", title: "Rain ambience",
    build: async (run) => {
      await run("set_background", { kind: "outdoors", color: "#334155", gradientTo: "#64748b" });
      await run("add_character", { id: "babu", kind: "humanoid", preset: "haripada-babu", x: 210, y: 245, height: 160 });
      await run("add_action", { character: "babu", action: "idle", at: 0, params: { duration: 3, seed: 13 } });
      await run("add_particles", { id: "rain", preset: "rain", x: 240, y: 0, rate: 70, seed: 4 });
      await run("add_sfx", { kind: "splash", at: 0.4, gainDb: -10, seed: 2 });
      await run("add_music", { mood: "calm", bpm: 70, duration: 4, gainDb: -20, seed: 6 });
      await run("set_camera", { x: 240, y: 135, zoom: 1.1, at: 0.2, duration: 2.4 });
    },
  },
  {
    id: "11-handshake", title: "Two-character handshake",
    build: async (run) => {
      await run("set_background", { kind: "outdoors" });
      await run("add_character", { id: "hero", kind: "humanoid", x: 90, y: 245, height: 158 });
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 390, y: 245, height: 158 });
      await run("add_action", { character: "hero", action: "walk", at: 0.1, params: { distance: 140, direction: 1 } });
      await run("add_action", { character: "ayesha", action: "walk", at: 0.1, params: { distance: 140, direction: -1 } });
      await run("add_action", { character: "hero", action: "wave", at: 1.25, params: { duration: 0.9 } });
      await run("add_action", { character: "ayesha", action: "nod", at: 1.35, params: { duration: 0.9 } });
      await run("add_dialogue", { character: "hero", text: "Nice to meet you.", emotion: "happy", at: 1.5 });
      await run("set_camera", { x: 240, y: 140, zoom: 1.15, at: 0.2, duration: 2.2 });
      await run("add_marker", { name: "meet", t: 1.25 });
    },
  },
  {
    id: "12-prop-handling", title: "Prop pick-up + throw",
    build: async (run) => {
      await run("set_background", { kind: "stage" });
      await run("add_character", { id: "hero", kind: "humanoid", preset: "rafi", x: 170, y: 245, height: 155 });
      await run("add_prop", { id: "ball", kind: "ball", x: 230, y: 238, scale: 0.8, color: "#f97316" });
      await run("add_action", { character: "hero", action: "pickUp", at: 0.2, params: { duration: 0.9 } });
      await run("add_action", { character: "hero", action: "throw", at: 1.25, params: { duration: 0.9 } });
      await run("add_sfx", { kind: "whoosh", at: 1.4, gainDb: -8 });
      await run("add_marker", { name: "pick", t: 0.2 });
      await run("set_camera", { x: 240, y: 140, zoom: 1.2, at: 0.2, duration: 1.8 });
    },
  },
];

function reelFrameHash(scene: SceneDocument, t: number): string {
  const frameIndex = Math.round(t * FPS);
  const style = scene.style as { grade?: string; grain?: number; postfx?: PostFxStep[]; lineBoil?: number };
  const canvas = renderFrameToCanvas(renderFrame(scene, t), { width: W, height: H, grade: style.grade, grain: style.grain, frameIndex, lineBoil: style.lineBoil });
  let raw = canvasToRaw(canvas);
  if (style.postfx?.length) raw = applyPostFx(raw, W, H, style.postfx, frameIndex);
  return createHash("sha256").update(raw).digest("hex");
}

async function main(): Promise<void> {
  await mkdir(join(OUT, "clips"), { recursive: true });
  await mkdir(join(OUT, "sheets"), { recursive: true });
  const clips: Array<Record<string, unknown>> = [];
  const reports: SgsReport[] = [];
  for (const def of CLIPS) {
    const { scene, workDir } = await makeScene(def.id, def.build);
    const duration = Math.max(0.5, scene.duration);
    const times = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * duration * 100) / 100);
    const hashes = times.map((t) => reelFrameHash(scene, t));
    const sheetPath = join(OUT, "sheets", `${def.id}.png`);
    await contactSheet(scene, times, { path: sheetPath, cellWidth: 240, cols: 5 });
    let video: Record<string, unknown> | null = null;
    if (!noVideo) {
      const clipPath = join(OUT, "clips", `${def.id}.mp4`);
      await mkdir(join(OUT, "clips"), { recursive: true });
      const r = await renderVideo(scene, {
        outputPath: clipPath, width: W, height: H, fps: FPS, crf: 28, encoderPreset: "veryfast",
        baseDir: workDir, gpu: false, encoder: "software", loudnorm: false, workers: 1,
      });
      video = { path: `clips/${def.id}.mp4`, frames: r.frames, encoder: r.encoder };
    }
    const sgs = scoreStudioGrade(scene);
    reports.push(sgs);
    clips.push({
      id: def.id, title: def.title, durationSec: Math.round(duration * 1000) / 1000,
      scene: { width: W, height: H, fps: FPS, nodes: scene.nodes.length, tracks: scene.tracks.length, characters: scene.nodes.filter((n) => n.type === "character").length, dialogue: scene.dialogue.length, audioTracks: scene.audioTracks.length },
      sheet: `sheets/${def.id}.png`, video,
      hashes: { times, sha256: hashes },
      sgs: { overall: sgs.overall, breakdown: sgs.breakdown, certification: sgs.certification, qa: sgs.qa, determinism: sgs.determinism.stable },
      suggestions: [...new Set(sgs.suggestions.map((s) => s.tool))],
    });
    console.log(`[reel] ${def.id}: dur=${duration.toFixed(2)}s SGS=${sgs.overall} cert=${sgs.certification.filmEligible}`);
  }
  const summary = summarizeSgs(reports);
  const manifest = {
    version: 1, generatedBy: "tools/gen-look-reel.ts", baseline: "v3.0-look-reel",
    resolution: { width: W, height: H, fps: FPS }, clipCount: clips.length,
    sgsSummary: summary, clips,
  };
  await writeFile(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(OUT, "sgs.json"), JSON.stringify({ summary, reports: reports.map((r) => ({ overall: r.overall, breakdown: r.breakdown, certification: r.certification, notes: r.notes, suggestions: r.suggestions })) }, null, 2) + "\n");
  console.log(`[reel] mean SGS=${summary.meanOverall} median=${summary.medianOverall} certified=${summary.certified}/${summary.count}`);
  console.log(`[reel] manifest: eval/baseline-v3/manifest.json`);
}

main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
