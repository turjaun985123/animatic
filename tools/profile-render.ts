#!/usr/bin/env tsx
/**
 * v4 Phase 0 — Renderer profiler for a 60s 1080x1920@30 Short.
 * Splits per-frame time into eval (renderFrame), raster (skia canvas + raw),
 * postfx (grade/grain + postfx stack) and encode (libx264 veryfast, sampled).
 * Measures 24 evenly spaced frames + a 30-frame encode; extrapolates to 1800
 * frames. Output: bench/results/render-profile.json (deterministic ordering;
 * machine timings are inherently machine-specific).
 */
import { spawn } from "node:child_process";
import { cpus, platform, arch } from "node:os";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFullExecutor, scoreStudioGrade } from "@animatic/agent";
import { parseScene, renderFrame } from "@animatic/core";
import {
  applyGradeGrain, applyPostFx, canvasToRaw, renderFrameToCanvas, type PostFxStep,
} from "@animatic/render";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORK = "/tmp/opencode/animatic-profile-work";
const W = 1080, H = 1920, FPS = 30, DURATION = 60, TOTAL_FRAMES = DURATION * FPS;

async function buildShort(): Promise<{ scene: ReturnType<typeof parseScene>; workDir: string }> {
  await rm(WORK, { recursive: true, force: true });
  await mkdir(WORK, { recursive: true });
  const ex = createFullExecutor(WORK);
  const run = async (name: string, input: unknown) => {
    const r = await ex.execute(name, input);
    if (!r.ok) throw new Error(`${name}: ${r.error.message}`);
    return r.result as Record<string, unknown>;
  };
  await run("create_project", { name: "profile-short", width: W, height: H, fps: FPS, background: "#0f172a", backgroundTo: "#3b0764" });
  await run("set_background", { kind: "outdoors" });
  await run("add_character", { id: "hero", kind: "humanoid", preset: "rafi", x: 420, y: 1500, height: 720, colors: { shirt: "#e11d48" } });
  await run("add_character", { id: "friend", kind: "humanoid", preset: "ayesha", x: 700, y: 1500, height: 700 });
  await run("add_action", { character: "hero", action: "idle", at: 0, params: { duration: 59, seed: 3 } });
  await run("add_action", { character: "friend", action: "idle", at: 0, params: { duration: 59, seed: 4 } });
  await run("add_action", { character: "hero", action: "wave", at: 4, params: { duration: 2 } });
  await run("add_action", { character: "friend", action: "nod", at: 12, params: { duration: 1.4 } });
  await run("add_action", { character: "hero", action: "dance", at: 28, params: { duration: 8, style: "bouncy" } });
  await run("add_dialogue", { character: "hero", text: "One minute, one story, one take.", emotion: "happy", at: 6 });
  await run("add_dialogue", { character: "friend", text: "Then let us make it count.", emotion: "happy", at: 20 });
  await run("add_music", { mood: "happy", bpm: 108, duration: 60, gainDb: -16, drums: true, seed: 5 });
  await run("add_particles", { id: "sparkles", preset: "sparkle", x: 540, y: 300, rate: 16, seed: 2 });
  await run("set_camera", { x: 540, y: 960, zoom: 1.0, at: 0 });
  await run("set_camera", { x: 540, y: 900, zoom: 1.25, at: 2, duration: 20 });
  await run("set_camera", { x: 540, y: 820, zoom: 1.05, at: 30, duration: 20 });
  await run("apply_postfx", { stack: [{ effect: "bloom", threshold: 0.62, strength: 0.35, radius: 4 }, { effect: "posterize", levels: 24 }], grade: "cinema", grain: 0.04 });
  await run("add_marker", { name: "hook", t: 0 });
  await run("add_marker", { name: "turn", t: 28 });
  const scene = parseScene(ex.project.scene);
  scene.duration = DURATION;
  return { scene, workDir: WORK };
}

function median(xs: number[]): number { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; }
async function timed<T>(fn: () => T): Promise<{ ms: number; result: T }> {
  const t0 = performance.now();
  const result = fn();
  return { ms: performance.now() - t0, result };
}
async function encodeSample(raw: Buffer): Promise<number> {
  const args = ["-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "pipe:0",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(WORK, "encode-sample.mp4")];
  const proc = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "ignore"] });
  const t0 = performance.now();
  const n = 30;
  await new Promise<void>((resolve, reject) => {
    proc.on("error", reject);
    proc.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg exit ${c}`))));
    let i = 0;
    const writeNext = () => {
      while (i < n) {
        i++;
        if (!proc.stdin!.write(raw)) { proc.stdin!.once("drain", writeNext); return; }
      }
      proc.stdin!.end();
    };
    writeNext();
  });
  return (performance.now() - t0) / n;
}

async function main(): Promise<void> {
  const { scene, workDir } = await buildShort();
  const style = scene.style as { grade?: string; grain?: number; postfx?: PostFxStep[] };
  const t0 = performance.now();
  const sgs = scoreStudioGrade(scene);
  const sgsMs = performance.now() - t0;
  // warm-up
  const warm = renderFrame(scene, 0);
  renderFrameToCanvas(warm, { width: W, height: H });
  const sampleTimes = Array.from({ length: 24 }, (_, i) => Math.round((0.5 + (i * (DURATION - 1)) / 23) * 1000) / 1000);
  const evalMs: number[] = [], rasterMs: number[] = [], postMs: number[] = [], stackMs: number[] = [];
  let firstRaw: Buffer | null = null;
  for (const t of sampleTimes) {
    const e = await timed(() => renderFrame(scene, t));
    evalMs.push(e.ms);
    const r = await timed(() => {
      const c = renderFrameToCanvas(e.result, { width: W, height: H });
      return canvasToRaw(c);
    });
    rasterMs.push(r.ms);
    if (!firstRaw) firstRaw = r.result;
    const p = await timed(() => {
      const c = renderFrameToCanvas(e.result, { width: W, height: H });
      applyGradeGrain(c, W, H, style.grade, style.grain, Math.round(t * FPS));
      return canvasToRaw(c);
    });
    postMs.push(Math.max(0, p.ms - r.ms));
    const st = await timed(() => (style.postfx?.length ? applyPostFx(r.result, W, H, style.postfx, Math.round(t * FPS)) : r.result));
    stackMs.push(st.ms);
  }
  const encodeMs = await encodeSample(firstRaw!);
  const medEval = median(evalMs), medRaster = median(rasterMs), medPost = median(postMs), medStack = median(stackMs);
  const perFrame = { evalMs: medEval, rasterMs: medRaster, postfxMs: medPost + medStack, encodeMs };
  const seqFrameMs = perFrame.evalMs + perFrame.rasterMs + perFrame.postfxMs + perFrame.encodeMs;
  const seqTotalSec = (seqFrameMs * TOTAL_FRAMES) / 1000;
  const plainFrameMs = perFrame.evalMs + perFrame.rasterMs + medPost + perFrame.encodeMs;
  const plainTotalSec = (plainFrameMs * TOTAL_FRAMES) / 1000;
  const report = {
    version: 1, generatedBy: "tools/profile-render.ts",
    machine: { platform: platform(), arch: arch(), node: process.version, cores: cpus().length },
    scene: { width: W, height: H, fps: FPS, durationSec: DURATION, totalFrames: TOTAL_FRAMES, nodes: scene.nodes.length, tracks: scene.tracks.length, dialogue: scene.dialogue.length, audioTracks: scene.audioTracks.length },
    method: {
      sampledFrames: sampleTimes.length, sampleTimes,
      encodeSampleFrames: 30, encoder: "libx264", encoderPreset: "veryfast", crf: 23,
      note: "Per-frame medians over sampled frames; total = per-frame sum extrapolated to 1800 frames (sequential, software encode). Grade/grain is measured as additional canvas pass.",
    },
    perFrameMs: {
      eval: +medEval.toFixed(3), raster: +medRaster.toFixed(3),
      postfxGrade: +medPost.toFixed(3), postfxStack: +medStack.toFixed(3),
      postfx: +(medPost + medStack).toFixed(3), encode: +encodeMs.toFixed(3),
      total: +seqFrameMs.toFixed(3),
    },
    percent: {
      eval: +((medEval / seqFrameMs) * 100).toFixed(1), raster: +((medRaster / seqFrameMs) * 100).toFixed(1),
      postfx: +(((medPost + medStack) / seqFrameMs) * 100).toFixed(1), encode: +((encodeMs / seqFrameMs) * 100).toFixed(1),
    },
    estimated60s: {
      frames: TOTAL_FRAMES, sequentialWallSec: +(seqTotalSec).toFixed(1),
      realtimeFactor: +(DURATION / seqTotalSec).toFixed(2),
      withoutPostfxStack: { perFrameMs: +plainFrameMs.toFixed(3), sequentialWallSec: +(plainTotalSec).toFixed(1), realtimeFactor: +(DURATION / plainTotalSec).toFixed(2) },
      note: "Extrapolated from sampled per-frame stages; audio mux/loudnorm excluded. withoutPostfxStack keeps eval+raster+grade+encode.",
    },
    reference: { sgsOverall: sgs.overall, sgsMs: +sgsMs.toFixed(1) },
  };
  const out = join(root, "bench", "results", "render-profile.json");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ perFrameMs: report.perFrameMs, percent: report.percent, estimated60s: report.estimated60s }, null, 1));
  console.log(`[profile] written: ${out} (workDir ${workDir})`);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
