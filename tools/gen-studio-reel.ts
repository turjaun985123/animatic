#!/usr/bin/env tsx
/**
 * v4 Phase 11 — Studio Reel generator.
 * Builds 12 fixed clips through the full executor at 480x270@24 (same raster
 * points as the v3 Look Reel baseline in eval/baseline-v3/, so SGS scores are
 * comparable), exercising v4 features: Kokoro voice (auto engine when
 * installed), 16-emotion dialogue, micro-performance, plan_shots camera
 * planning, scene-v3 light/lens, craft texture and overlap polish.
 * Renders MP4s + contact sheets, records mid-frame hashes + SGS in
 * eval/studio-reel/manifest.json, and concatenates clips/reel.mp4 when
 * ffmpeg is available. Deterministic scene builds (no wall clock in output).
 * Usage: npx tsx tools/gen-studio-reel.ts [--no-video]
 */
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createFullExecutor, scoreStudioGrade, summarizeSgs, type SgsReport } from "@animatic/agent";
import { parseScene, type SceneDocument } from "@animatic/core";
import { contactSheet, hashFrameAt, renderVideo } from "@animatic/render";

const execFileAsync = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "eval", "studio-reel");
const WORK = "/tmp/opencode/animatic-studio-reel-work";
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
  const scene = parseScene(ex.project.scene);
  scene.duration = Math.max(scene.duration, Math.min(3, Math.max(2.0, scene.duration)));
  return { scene, workDir };
}

const CLIPS: ClipDef[] = [
  {
    id: "01-stickman-walk", title: "Stickman walk (craft texture)",
    build: async (run) => {
      await run("add_character", { id: "hero", kind: "stickman", x: 70, y: 240, height: 150 });
      await run("add_action", { character: "hero", action: "walk", at: 0.1, params: { distance: 260, direction: 1, duration: 2.6 } });
      await run("set_texture", { kind: "paper", opacity: 0.12, strength: 0.5, seed: 3 });
      await run("set_camera", { x: 240, y: 140, zoom: 1.05, at: 0.2, duration: 2.4 });
    },
  },
  {
    id: "02-bangla-dialogue", title: "Bangla dialogue + lip-sync (formant, proud)",
    build: async (run) => {
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 170, y: 245, height: 165 });
      await run("add_character", { id: "babu", kind: "humanoid", preset: "haripada-babu", x: 320, y: 245, height: 165 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3, seed: 4 } });
      await run("add_action", { character: "babu", action: "idle", at: 0, params: { duration: 3, seed: 6 } });
      await run("add_dialogue", { character: "ayesha", text: "আমি ভালো আছি, তুমি কেমন আছো?", emotion: "proud", at: 0.4 });
      await run("add_dialogue", { character: "babu", text: "আমি ভাত খাই আর পানি খাই।", emotion: "calm", at: 2.2 });
    },
  },
  {
    id: "03-three-char-crowd", title: "Three-character crowd + plan_shots",
    build: async (run) => {
      await run("add_character", { id: "rafi", kind: "humanoid", preset: "rafi", x: 120, y: 240, height: 150 });
      await run("add_character", { id: "nusrat", kind: "humanoid", preset: "nusrat", x: 250, y: 240, height: 140 });
      await run("add_character", { id: "babu", kind: "humanoid", preset: "haripada-babu", x: 370, y: 240, height: 160 });
      await run("add_dialogue", { character: "nusrat", text: "Hello everyone, welcome to the show!", emotion: "happy", at: 0.5 });
      await run("add_action", { character: "rafi", action: "wave", at: 0.6, params: { duration: 1.2 } });
      await run("add_action", { character: "babu", action: "nod", at: 1.8, params: { duration: 0.9 } });
      await run("plan_shots", { apply: true });
    },
  },
  {
    id: "04-run-jump", title: "Run + jump",
    build: async (run) => {
      await run("add_character", { id: "runner", kind: "humanoid", preset: "rafi", x: 50, y: 245, height: 152 });
      await run("add_action", { character: "runner", action: "run", at: 0.1, params: { distance: 300, direction: 1, duration: 2.0 } });
      await run("add_action", { character: "runner", action: "jump", at: 1.6, params: { duration: 0.8 } });
      await run("set_camera", { x: 240, y: 140, zoom: 1.1, at: 0.2, duration: 2.4 });
    },
  },
  {
    id: "05-sad-closeup", title: "Sad close-up + micro-performance",
    build: async (run) => {
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 240, y: 250, height: 170 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3, seed: 9 } });
      await run("add_micro_performance", { character: "ayesha", duration: 3, seed: 5, emotion: "sad", subtext: "holdingBack" });
      await run("set_camera", { x: 240, y: 130, zoom: 1.7, at: 0.3, duration: 2.4 });
    },
  },
  {
    id: "06-comedy-take", title: "Comedic take (surprise pop)",
    build: async (run) => {
      await run("add_character", { id: "rafi", kind: "humanoid", preset: "rafi", x: 200, y: 245, height: 150 });
      await run("add_prop", { id: "box", kind: "box", x: 300, y: 232, scale: 0.8 });
      await run("add_action", { character: "rafi", action: "surprisePop", at: 0.8, params: { duration: 1.0, intensity: 1.4 } });
      await run("add_dialogue", { character: "rafi", text: "Oops. Blame the banana peel.", emotion: "embarrassed", at: 1.2 });
      await run("add_sfx", { kind: "pop", at: 0.9, gainDb: -10, seed: 3 });
    },
  },
  {
    id: "07-dance", title: "Dance loop (particles + music)",
    build: async (run) => {
      await run("add_character", { id: "nusrat", kind: "humanoid", preset: "nusrat", x: 240, y: 245, height: 150 });
      await run("add_action", { character: "nusrat", action: "dance", at: 0.2, params: { duration: 2.6, style: "bouncy" } });
      await run("add_particles", { id: "sparkles", preset: "sparkle", x: 240, y: 80, rate: 12, seed: 3 });
      await run("add_music", { mood: "happy", bpm: 104, duration: 3, gainDb: -18, drums: true, seed: 4 });
    },
  },
  {
    id: "08-dramatic-pushin", title: "Dramatic dialogue push-in (plan_shots)",
    build: async (run) => {
      await run("add_character", { id: "hero", kind: "humanoid", x: 240, y: 250, height: 165, colors: { shirt: "#7f1d1d", hair: "#111827" }, hairStyle: "tuft" });
      await run("add_dialogue", { character: "hero", text: "Please pass the purple paper package right now.", emotion: "serious", at: 0.4 });
      await run("add_action", { character: "hero", action: "point", at: 0.6, params: { duration: 1.4 } });
      await run("plan_shots", { apply: true });
    },
  },
  {
    id: "09-night-scene", title: "Night scene (light + lens)",
    build: async (run) => {
      await run("set_background", { kind: "outdoors", color: "#0b1026", gradientTo: "#1e3a8a" });
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 210, y: 245, height: 160 });
      await run("add_light", { id: "lamp", kind: "point", x: 320, y: 150, color: "#ffd9a0", intensity: 0.8, radius: 190 });
      await run("set_camera_lens", { camera: "camera", vignette: 0.3, bloom: 0.15 });
      await run("add_action", { character: "ayesha", action: "idle", at: 0, params: { duration: 3, seed: 5 } });
      await run("add_particles", { id: "stars", preset: "stars", x: 240, y: 40, rate: 8, seed: 7 });
      await run("apply_postfx", { stack: [], grade: "noir", grain: 0.03 });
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
    },
  },
  {
    id: "11-handshake", title: "Two-character handshake (Kokoro dialogue)",
    build: async (run) => {
      await run("set_background", { kind: "outdoors" });
      await run("add_character", { id: "hero", kind: "humanoid", x: 90, y: 245, height: 158 });
      await run("add_character", { id: "ayesha", kind: "humanoid", preset: "ayesha", x: 390, y: 245, height: 158 });
      await run("add_action", { character: "hero", action: "walk", at: 0.1, params: { distance: 140, direction: 1 } });
      await run("add_action", { character: "ayesha", action: "walk", at: 0.1, params: { distance: 140, direction: -1 } });
      await run("add_action", { character: "hero", action: "wave", at: 1.25, params: { duration: 0.9 } });
      await run("add_action", { character: "ayesha", action: "nod", at: 1.35, params: { duration: 0.9 } });
      await run("add_dialogue", { character: "hero", text: "Nice to meet you.", emotion: "happy", at: 1.5 });
      await run("add_marker", { name: "meet", t: 1.25 });
    },
  },
  {
    id: "12-prop-handling", title: "Prop pick-up + throw (+ overlap polish)",
    build: async (run) => {
      await run("set_background", { kind: "stage" });
      await run("add_character", { id: "hero", kind: "humanoid", preset: "rafi", x: 170, y: 245, height: 155 });
      await run("add_prop", { id: "ball", kind: "ball", x: 230, y: 238, scale: 0.8, color: "#f97316" });
      await run("add_action", { character: "hero", action: "pickUp", at: 0.2, params: { duration: 0.9 } });
      await run("add_action", { character: "hero", action: "throw", at: 1.25, params: { duration: 0.9 } });
      await run("polish_overlap", { omega: 14, damping: 0.45, lag: 0.04 });
      await run("add_sfx", { kind: "whoosh", at: 1.4, gainDb: -8 });
      await run("add_marker", { name: "pick", t: 0.2 });
    },
  },
];

async function concatReel(clipPaths: string[]): Promise<boolean> {
  try {
    const tmpDir = join(WORK, "concat");
    await mkdir(tmpDir, { recursive: true });
    const normalized: string[] = [];
    for (let i = 0; i < clipPaths.length; i++) {
      const out = join(tmpDir, `n${i}.mp4`);
      await execFileAsync("ffmpeg", ["-y", "-v", "error", "-i", clipPaths[i]!, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100", "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-shortest", out], { timeout: 120000 });
      normalized.push(out);
    }
    const listPath = join(tmpDir, "list.txt");
    await writeFile(listPath, normalized.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
    await execFileAsync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", join(OUT, "reel.mp4")], { timeout: 180000 });
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(join(OUT, "sheets"), { recursive: true });
  await mkdir(join(OUT, "clips"), { recursive: true });
  const reports: SgsReport[] = [];
  const clips: Array<Record<string, unknown>> = [];
  const clipPaths: string[] = [];
  for (const def of CLIPS) {
    const { scene, workDir } = await makeScene(def.id, def.build);
    const duration = Math.max(0.5, scene.duration);
    const times = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * duration * 100) / 100);
    const hashes = times.map((t) => hashFrameAt(scene, t, { width: W, height: H }));
    const sheetPath = join(OUT, "sheets", `${def.id}.png`);
    await contactSheet(scene, times, { path: sheetPath, cellWidth: 240, cols: 5 });
    let video: Record<string, unknown> | null = null;
    if (!noVideo) {
      const clipPath = join(OUT, "clips", `${def.id}.mp4`);
      const r = await renderVideo(scene, {
        outputPath: clipPath, width: W, height: H, fps: FPS, crf: 28, encoderPreset: "veryfast",
        baseDir: workDir, gpu: false, encoder: "software", loudnorm: false, workers: 1,
      });
      video = { path: `clips/${def.id}.mp4`, frames: r.frames, encoder: r.encoder };
      clipPaths.push(clipPath);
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
    console.log(`[studio-reel] ${def.id}: dur=${duration.toFixed(2)}s SGS=${sgs.overall} cert=${sgs.certification.filmEligible}`);
  }
  const summary = summarizeSgs(reports);
  const hasReel = clipPaths.length === CLIPS.length ? await concatReel(clipPaths) : false;
  const manifest = {
    version: 1, generatedBy: "tools/gen-studio-reel.ts", baseline: "v4-studio-reel",
    resolution: { width: W, height: H, fps: FPS }, clipCount: clips.length,
    voice: "add_dialogue auto engine (Kokoro when installed for en, formant for bn)",
    reel: hasReel ? "reel.mp4" : null,
    sgsSummary: summary, clips,
  };
  await writeFile(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(OUT, "sgs.json"), JSON.stringify({ summary, reports: reports.map((r) => ({ overall: r.overall, breakdown: r.breakdown, certification: r.certification, notes: r.notes, suggestions: r.suggestions })) }, null, 2) + "\n");
  console.log(`[studio-reel] mean SGS=${summary.meanOverall} median=${summary.medianOverall} certified=${summary.certified}/${summary.count} reel=${hasReel ? "reel.mp4" : "none"}`);
  console.log(`[studio-reel] manifest: eval/studio-reel/manifest.json`);
}

main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
