import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { parseScene, renderFrame, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, canvasToPng, applyGradeGrain, applyCraftTexture } from "./canvas.js";
import { applyPostFx, type PostFxStep } from "./postfx.js";
import { sceneContentHash, frameCacheKey, cacheRead, cacheWrite, fxCacheKey } from "./cache.js";
import { renderFrameToSvg } from "./svg.js";

export interface VideoPreset { name: string; width: number; height: number; fps: number; crf: number; preset: string }
export const VIDEO_PRESETS: Record<string, VideoPreset> = {
  shorts: { name: "shorts", width: 1080, height: 1920, fps: 30, crf: 18, preset: "medium" },
  shorts60: { name: "shorts60", width: 1080, height: 1920, fps: 60, crf: 18, preset: "medium" },
  youtube: { name: "youtube", width: 1920, height: 1080, fps: 30, crf: 18, preset: "medium" },
  preview: { name: "preview", width: 854, height: 480, fps: 30, crf: 23, preset: "veryfast" },
};
export interface AudioMuxTrack { src: string; start?: number; gainDb?: number }
export interface RenderVideoOptions {
  outputPath: string;
  fps?: number; width?: number; height?: number;
  preset?: string; crf?: number; encoderPreset?: string;
  audioTracks?: AudioMuxTrack[];
  baseDir?: string;
  workers?: number;
  guides?: boolean;
  onProgress?: (frame: number, total: number) => void;
  scenePath?: string;
  /** Use a hardware GPU encoder when available. Default true (opt out only explicitly). */
  gpu?: boolean;
  /** Force a specific encoder ("auto" = probe GPU first, then software). */
  encoder?: "auto" | "software" | "h264_vaapi" | "h264_nvenc" | "h264_videotoolbox" | "libx264";
  /** Film grade preset (cinema/noir/vivid/soft) or scene.style.grade. */
  grade?: string;
  /** Deterministic film grain 0..0.35, or scene.style.grain. */
  grain?: number;
  /** Shutter motion blur as a fraction of the frame interval (0=off, 1=full). */
  motionBlur?: number;
  /** Loudness-normalize mixed audio to -14 LUFS (default true when audio present). */
  loudnorm?: boolean;
  /** Post-FX stack (or scene.style.postfx). */
  postfx?: PostFxStep[];
  /** Line-boil amount in px (or scene.style.lineBoil). */
  lineBoil?: number;
  /** Animating-on-twos/threes at render level (or scene.style.stepped). */
  stepped?: number;
  /** Content-addressed raw frame cache directory (shared across workers/runs). */
  cacheDir?: string;
  /** Optional .srt subtitle file to mux as a soft mov_text track (MP4). */
  subtitleTrack?: string;
  subtitleLanguage?: string;
  subtitleTitle?: string;
}
export interface RenderVideoResult { outputPath: string; frames: number; duration: number; width: number; height: number; fps: number; warnings: string[]; frameHashes?: string[]; encoder: string; gpu: boolean }

export type GpuEncoderId = "h264_vaapi" | "h264_nvenc" | "h264_videotoolbox";
export interface GpuProbeResult { encoder: GpuEncoderId | null; reason: string; probed: string[] }
/** Pure candidate ordering from `ffmpeg -encoders` output + platform/device hints. */
export function pickGpuCandidates(encodersText: string, platform: string, hasVaapiDevice: boolean): GpuEncoderId[] {
  const has = (name: string) => new RegExp(`^\\s*V\\S+\\s+${name}\\s`, "m").test(encodersText) || encodersText.includes(name);
  const out: GpuEncoderId[] = [];
  if (platform === "darwin") { if (has("h264_videotoolbox")) out.push("h264_videotoolbox"); }
  if (platform === "linux" && hasVaapiDevice && has("h264_vaapi")) out.push("h264_vaapi");
  if (has("h264_nvenc")) out.push("h264_nvenc");
  if (platform === "win32" && has("h264_nvenc") && !out.includes("h264_nvenc")) out.push("h264_nvenc");
  return out;
}
let gpuProbeCache: Promise<GpuProbeResult> | null = null;
async function probeEncode(encoder: GpuEncoderId): Promise<boolean> {
  const args: string[] = ["-v", "error", "-y"];
  if (encoder === "h264_vaapi") args.push("-vaapi_device", "/dev/dri/renderD128");
  args.push("-f", "lavfi", "-i", "testsrc=size=128x128:rate=1", "-frames:v", "1");
  if (encoder === "h264_vaapi") args.push("-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi", "-qp", "23");
  else if (encoder === "h264_nvenc") args.push("-c:v", "h264_nvenc", "-preset", "p1", "-cq", "23", "-pix_fmt", "yuv420p");
  else args.push("-c:v", "h264_videotoolbox", "-q:v", "50");
  args.push("-f", "null", "-");
  return await new Promise<boolean>((resolvePromise) => {
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch { /* noop */ } resolvePromise(false); }, 10000);
    proc.on("error", () => { clearTimeout(timer); resolvePromise(false); });
    proc.on("close", (code) => { clearTimeout(timer); resolvePromise(code === 0); });
  });
}
/** Detect a working GPU encoder by actually encoding one frame (cached). */
export async function detectGpuEncoder(): Promise<GpuProbeResult> {
  if (gpuProbeCache) return gpuProbeCache;
  gpuProbeCache = (async () => {
    const exec = promisify(execFile);
    let encodersText = "";
    try { const { stdout } = await exec("ffmpeg", ["-hide_banner", "-encoders"]); encodersText = stdout; }
    catch { return { encoder: null, reason: "ffmpeg not found or failed to list encoders", probed: [] }; }
    const hasVaapi = existsSync("/dev/dri/renderD128");
    const candidates = pickGpuCandidates(encodersText, process.platform, hasVaapi);
    const probed: string[] = [];
    for (const c of candidates) {
      probed.push(c);
      if (await probeEncode(c)) return { encoder: c, reason: `GPU encoder ${c} probed OK (1-frame test encode)`, probed };
    }
    return { encoder: null, reason: candidates.length ? `GPU candidates failed probe: ${probed.join(", ")}` : "no GPU encoders present", probed };
  })();
  return gpuProbeCache;
}
export function encoderArgsFor(encoder: string, crf: number, encoderPreset: string, fps: number): { pre: string[]; post: string[] } {
  const qp = String(Math.min(40, Math.max(8, Math.round(crf))));
  switch (encoder) {
    case "h264_vaapi": return { pre: ["-vaapi_device", "/dev/dri/renderD128"], post: ["-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi", "-qp", qp, "-g", String(Math.max(1, fps * 2))] };
    case "h264_nvenc": return { pre: [], post: ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", qp, "-pix_fmt", "yuv420p", "-g", String(Math.max(1, fps * 2))] };
    case "h264_videotoolbox": return { pre: [], post: ["-c:v", "h264_videotoolbox", "-q:v", String(Math.max(5, 100 - Math.round(crf * 3))), "-pix_fmt", "yuv420p"] };
    default: return { pre: [], post: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", encoderPreset, "-crf", String(crf)] };
  }
}
async function resolveEncoder(opts: RenderVideoOptions): Promise<{ encoder: string; gpu: boolean; warning?: string }> {
  const envGpu = process.env["ANIMATIC_GPU"];
  const wantGpu = opts.gpu ?? (envGpu === "0" ? false : true);
  const forced = opts.encoder ?? process.env["ANIMATIC_ENCODER"];
  if (forced && forced !== "auto") {
    if (forced === "software" || forced === "libx264") return { encoder: "libx264", gpu: false };
    return { encoder: forced, gpu: true };
  }
  if (!wantGpu) return { encoder: "libx264", gpu: false };
  const probe = await detectGpuEncoder();
  if (probe.encoder) return { encoder: probe.encoder, gpu: true };
  return { encoder: "libx264", gpu: false, warning: `GPU encode requested (default) but unavailable (${probe.reason}); fell back to software libx264 — same output quality, slower encode` };
}
function resolveAudio(scene: SceneDocument, opts: RenderVideoOptions): AudioMuxTrack[] {
  if (opts.audioTracks) return opts.audioTracks;
  const out: AudioMuxTrack[] = [];
  for (const a of scene.audioTracks) out.push({ src: a.src, start: a.start });
  if (!out.length) for (const d of scene.dialogue) if (d.audio) out.push({ src: d.audio, start: d.start + (d.offset ?? 0) });
  return out;
}
function audioPath(p: string, baseDir?: string): string {
  if (p.startsWith("/") || p.startsWith("data:")) return p;
  return resolve(baseDir ?? process.cwd(), p);
}
/** Two-pass loudnorm: measure the source, then build a linear-mode filter targeting -14 LUFS. Falls back to single-pass on any analysis failure. */
export async function loudnormFilterFor(file: string): Promise<string> {
  const single = "loudnorm=I=-14:TP=-1:LRA=11";
  try {
    const exec = promisify(execFile);
    const { stderr } = await exec("ffmpeg", ["-i", file, "-map", "0:a:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"], { timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const m = [...stderr.matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)].pop();
    if (!m) return single;
    const j = JSON.parse(m[0]) as Record<string, string>;
    const num = (k: string) => { const v = Number(j[k]); return Number.isFinite(v) ? v.toFixed(2) : null; };
    const parts = [num("input_i"), num("input_tp"), num("input_lra"), num("input_thresh"), num("target_offset")];
    if (parts.some((v) => v === null)) return single;
    return `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${parts[0]}:measured_TP=${parts[1]}:measured_LRA=${parts[2]}:measured_thresh=${parts[3]}:offset=${parts[4]}:linear=true`;
  } catch { return single; }
}
async function measureLoudnessFfmpeg(file: string): Promise<{ i: number; tp: number } | null> {
  try {
    const exec = promisify(execFile);
    const { stderr } = await exec("ffmpeg", ["-i", file, "-map", "0:a:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"], { timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const m = [...stderr.matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)].pop();
    if (!m) return null;
    const j = JSON.parse(m[0]) as Record<string, string>;
    const i = Number(j["input_i"]), tp = Number(j["input_tp"]);
    return Number.isFinite(i) && Number.isFinite(tp) ? { i, tp } : null;
  } catch { return null; }
}
/**
 * Iteratively normalize a single audio file to -14 LUFS (measure -> gain ->
 * true-peak limit, up to 3 rounds) into a temp WAV. ffmpeg's single-pass
 * loudnorm undershoots when true-peak headroom blocks linear gain, so this
 * converges by measurement instead. On failure returns the original file
 * with ok=false (caller falls back to the single-pass -af filter).
 */
export async function normalizeToTargetLoudness(file: string, targetI = -14): Promise<{ path: string; ok: boolean; cleanup: () => Promise<void> }> {
  const noop = async (): Promise<void> => { /* nothing */ };
  let dir: string;
  try {
    const exec = promisify(execFile);
    dir = await mkdtemp(join(tmpdir(), "animatic-loud-"));
    const cleanup = async (): Promise<void> => { await rm(dir, { recursive: true, force: true }).catch(() => undefined); };
    let cur = join(dir, "step0.wav");
    await exec("ffmpeg", ["-y", "-i", file, "-af", "loudnorm=I=-14:TP=-1:LRA=11", "-ar", "48000", "-c:a", "pcm_s16le", cur], { timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
    for (let round = 1; round <= 4; round++) {
      const meas = await measureLoudnessFfmpeg(cur);
      if (!meas) { await cleanup(); return { path: file, ok: false, cleanup: noop }; }
      const err = targetI - meas.i;
      if (Math.abs(err) <= 0.3) return { path: cur, ok: true, cleanup };
      // Pure gain moves integrated loudness ~1:1. Only when the predicted
      // true-peak would exceed -1.2 dBTP do we add tanh soft-clipping (which
      // trades some loudness for peak control; the next round's pure gain
      // then closes the remaining gap). ffmpeg's alimiter is avoided: it
      // adds makeup gain on every pass and ratchets loudness upward.
      const gain = Math.max(-12, Math.min(12, err));
      const af = meas.tp + gain > -1.2
        ? `volume=${gain.toFixed(2)}dB,asoftclip=type=tanh:threshold=0.85`
        : `volume=${gain.toFixed(2)}dB`;
      const next = join(dir, `step${round}.wav`);
      await exec("ffmpeg", ["-y", "-i", cur, "-af", af, "-ar", "48000", "-c:a", "pcm_s16le", next], { timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
      cur = next;
    }
    return { path: cur, ok: true, cleanup };
  } catch { return { path: file, ok: false, cleanup: noop }; }
}
interface StreamFx { grade?: string; grain?: number; motionBlur?: number; postfx?: PostFxStep[]; lineBoil?: number; stepped?: number; cacheDir?: string; transparentBg?: boolean }
function sceneStyleFx(scene: SceneDocument, opts: StreamFx): { grade?: string; grain?: number; postfx?: PostFxStep[]; lineBoil?: number; stepped?: number } {
  const style = scene.style as { grade?: string; grain?: number; postfx?: PostFxStep[]; lineBoil?: number; stepped?: number };
  return {
    grade: opts.grade ?? style.grade, grain: opts.grain ?? style.grain,
    postfx: opts.postfx ?? style.postfx, lineBoil: opts.lineBoil ?? style.lineBoil, stepped: opts.stepped ?? style.stepped,
  };
}
export async function streamFrames(scene: SceneDocument, startFrame: number, frameCount: number, width: number, height: number, fps: number, write: (buf: Buffer) => Promise<void>, onProgress?: (f: number) => void, fx: StreamFx = {}): Promise<void> {
  const { grade, grain, postfx, lineBoil, stepped } = sceneStyleFx(scene, fx);
  const blur = Math.min(1, Math.max(0, fx.motionBlur ?? 0));
  const cacheHash = fx.cacheDir ? sceneContentHash(scene) : "";
  const cacheFxKey = fxCacheKey({ grade, grain, motionBlur: blur, postfx, lineBoil, stepped });
  for (let i = 0; i < frameCount; i++) {
    const f = startFrame + i;
    const cacheKey = fx.cacheDir ? frameCacheKey(cacheHash, f, width, height, cacheFxKey) : "";
    if (fx.cacheDir) {
      const hit = await cacheRead(fx.cacheDir, cacheKey);
      if (hit && hit.length === width * height * 4) { await write(hit); onProgress?.(f + 1); continue; }
    }
    const rawT = f / fps;
    const t = stepped && stepped > 1 ? Math.floor(rawT * fps / Math.round(stepped)) * Math.round(stepped) / fps : rawT;
    let canvas;
    if (blur > 0.001) {
      // 3-tap shutter blend (deterministic subframe accumulation)
      const dt = (blur / fps) / 2;
      const subs = [t - dt, t, t + dt].map((tt) => renderFrameToCanvas(renderFrame(scene, Math.max(0, tt)), { width, height, lineBoil, frameIndex: f, transparentBg: fx.transparentBg, skipCraftTexture: true }));
      canvas = subs[1]!;
      const mctx = canvas.getContext("2d") as unknown as { globalAlpha: number; drawImage(img: unknown, x: number, y: number): void };
      const weights = [0.25, 0, 0.25];
      // redraw: start from first subframe, blend the others on top
      canvas = subs[0]!;
      const c2 = canvas.getContext("2d") as unknown as { globalAlpha: number; drawImage(img: unknown, x: number, y: number): void };
      c2.globalAlpha = weights[1] === 0 ? 0.5 : 0.5;
      try { c2.drawImage(subs[1], 0, 0); } catch { /* noop */ }
      c2.globalAlpha = 0.25;
      try { c2.drawImage(subs[2], 0, 0); } catch { /* noop */ }
      c2.globalAlpha = 1;
      void mctx;
    } else {
      canvas = renderFrameToCanvas(renderFrame(scene, t), { width, height, grade, grain, frameIndex: f, lineBoil, transparentBg: fx.transparentBg });
    }
    if (blur > 0.001) {
      applyGradeGrain(canvas, width, height, grade, grain, f);
      applyCraftTexture(canvas, width, height, scene.style, { transparentBg: fx.transparentBg });
    }
    let raw = canvasToRaw(canvas);
    if (postfx && postfx.length) raw = applyPostFx(raw, width, height, postfx, f);
    if (fx.cacheDir) await cacheWrite(fx.cacheDir, cacheKey, raw);
    await write(raw);
    onProgress?.(f + 1);
  }
}
const ffmpegExitPromises = new WeakMap<object, Promise<number>>();
function spawnFfmpeg(args: string[]): { proc: ReturnType<typeof spawn>; stderr: () => string } {
  const proc = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); if (err.length > 20000) err = err.slice(-20000); });
  proc.stdout?.resume();
  // Capture the exit promise at spawn time so a fast-exiting ffmpeg can
  // never emit 'close' before waitExit() attaches its listener.
  const exited = new Promise<number>((res, rej) => {
    proc.once("error", rej);
    proc.once("close", (c) => res(c ?? -1));
  });
  exited.catch(() => { /* surfaced via waitExit */ });
  ffmpegExitPromises.set(proc, exited);
  return { proc, stderr: () => err };
}
async function waitExit(proc: ReturnType<typeof spawn>, getErr: () => string): Promise<void> {
  const exited = ffmpegExitPromises.get(proc) ?? new Promise<number>((res, rej) => {
    proc.on("error", rej);
    proc.on("close", (c) => res(c ?? -1));
  });
  const code = await exited;
  if (code !== 0) throw new Error(`ffmpeg exited with code ${code}: ${getErr().slice(-1500)}`);
}
export async function renderVideo(scene: SceneDocument, opts: RenderVideoOptions): Promise<RenderVideoResult> {
  const preset = opts.preset ? VIDEO_PRESETS[opts.preset] : undefined;
  const width = opts.width ?? preset?.width ?? scene.settings.width;
  const height = opts.height ?? preset?.height ?? scene.settings.height;
  const fps = opts.fps ?? preset?.fps ?? scene.settings.fps;
  const crf = opts.crf ?? preset?.crf ?? 18;
  const encoderPreset = opts.encoderPreset ?? preset?.preset ?? "medium";
  const duration = scene.duration || inferDuration(scene);
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const workers = opts.workers ?? 1;
  const resolved = await resolveEncoder(opts);
  let { encoder, gpu, warning } = resolved;
  if (encoder === "h264_vaapi" && (width < 128 || height < 128)) {
    encoder = "libx264"; gpu = false;
    warning = `VAAPI minimum frame size is 128x128 (requested ${width}x${height}); used software libx264 for this render`;
  }
  const encOpts = { ...opts, width, height, fps, crf, encoderPreset, totalFrames, resolvedEncoder: encoder, resolvedGpu: gpu, encoderWarning: warning };
  if (workers > 1 && opts.scenePath) {
    try { return await renderVideoParallel(scene, encOpts); }
    catch (e) {
      const msg = `Parallel render failed (${e instanceof Error ? e.message : String(e)}); fell back to sequential`;
      const r = await renderVideoSequential(scene, encOpts);
      return { ...r, warnings: [...r.warnings, msg] };
    }
  }
  return renderVideoSequential(scene, encOpts);
}
interface InternalOpts extends RenderVideoOptions { width: number; height: number; fps: number; crf: number; encoderPreset: string; totalFrames: number; resolvedEncoder?: string; resolvedGpu?: boolean; encoderWarning?: string }

/** Build a single mixed AAC graph for multi-track dialogue (adelay + amix). */
function audioMixFilter(audioTracks: AudioMuxTrack[], loudnorm = true): string {
  const parts = audioTracks.map((a, i) => {
    const ms = Math.max(0, Math.round((a.start ?? 0) * 1000));
    const gain = a.gainDb !== undefined ? `,volume=${a.gainDb}dB` : "";
    return `[${i + 1}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${ms}|${ms}${gain}[a${i}]`;
  });
  const labels = audioTracks.map((_, i) => `[a${i}]`).join("");
  const loud = loudnorm ? ",loudnorm=I=-14:TP=-1:LRA=11" : "";
  return `${parts.join(";")};${labels}amix=inputs=${audioTracks.length}:duration=longest:normalize=0${loud},alimiter=limit=0.95[aout]`;
}
async function renderVideoSequential(scene: SceneDocument, opts: InternalOpts): Promise<RenderVideoResult> {
  const { width, height, fps, crf, encoderPreset, totalFrames } = opts;
  const audioTracks = resolveAudio(scene, opts);
  const enc = encoderArgsFor(opts.resolvedEncoder ?? "libx264", crf, encoderPreset, fps);
  const args: string[] = ["-y", ...enc.pre, "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0"];
  const multiAudio = audioTracks.length > 1;
  let singleNormPath: string | null = null;
  let singleNormOk = false;
  let normCleanup: (() => Promise<void>) | null = null;
  if (!multiAudio && audioTracks.length === 1 && opts.loudnorm !== false) {
    const n = await normalizeToTargetLoudness(audioPath(audioTracks[0]!.src, opts.baseDir));
    normCleanup = n.cleanup; singleNormOk = n.ok;
    if (n.ok) singleNormPath = n.path;
  }
  const audioInputs: string[] = [];
  for (const a of audioTracks) {
    const p = singleNormPath ?? audioPath(a.src, opts.baseDir);
    if (!multiAudio && a.start && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
    args.push("-i", p);
    audioInputs.push(p);
  }
  if (opts.subtitleTrack) args.push("-i", audioPath(opts.subtitleTrack, opts.baseDir));
  args.push("-map", "0:v");
  if (multiAudio) args.push("-filter_complex", audioMixFilter(audioTracks, opts.loudnorm !== false), "-map", "[aout]");
  else audioTracks.forEach((_, i) => args.push("-map", `${i + 1}:a`));
  if (opts.subtitleTrack) {
    const subIdx = audioTracks.length + 1;
    args.push("-map", `${subIdx}:s`, "-c:s", "mov_text", "-metadata:s:s:0", `language=${opts.subtitleLanguage ?? "ben"}`, "-metadata:s:s:0", `title=${opts.subtitleTitle ?? "Bangla"}`);
  }
  args.push(...enc.post, "-r", String(fps));
  if (audioTracks.length) args.push("-c:a", "aac", "-b:a", "160k");
  if (audioTracks.length === 1 && opts.loudnorm !== false && !singleNormOk) args.push("-af", await loudnormFilterFor(audioInputs[0]!));
  args.push("-video_track_timescale", String(fps * 1000));
  args.push(opts.outputPath);
  const { proc, stderr } = spawnFfmpeg(args);
  const stdin = proc.stdin!;
  try {
    const writeAll = (buf: Buffer): Promise<void> => new Promise<void>((resolveP, rejectP) => {
      const onErr = (e: Error) => { stdin.off("drain", onDrain); rejectP(e); };
      const onDrain = () => { stdin.off("error", onErr); resolveP(); };
      stdin.once("error", onErr);
      if (stdin.write(buf, (e) => { if (e) { stdin.off("drain", onDrain); stdin.off("error", onErr); rejectP(e); } })) { stdin.off("error", onErr); resolveP(); }
      else stdin.once("drain", onDrain);
    });
    await streamFrames(scene, 0, totalFrames, width, height, fps, writeAll, (f) => opts.onProgress?.(f, totalFrames), { grade: opts.grade, grain: opts.grain, motionBlur: opts.motionBlur, postfx: opts.postfx, lineBoil: opts.lineBoil, stepped: opts.stepped, cacheDir: opts.cacheDir });
    stdin.end();
    await waitExit(proc, stderr);
  } catch (e) { try { proc.kill("SIGKILL"); } catch { /* noop */ } if (normCleanup) await normCleanup().catch(() => undefined); throw e; }
  if (normCleanup) await normCleanup().catch(() => undefined);
  return { outputPath: opts.outputPath, frames: totalFrames, duration: totalFrames / fps, width, height, fps, encoder: opts.resolvedEncoder ?? "libx264", gpu: opts.resolvedGpu ?? false, warnings: opts.encoderWarning ? [opts.encoderWarning] : [] };
}

async function renderRangeCli(cliPath: string, range: { start: number; end: number }, segPath: string, opts: InternalOpts): Promise<void> {
  const exec = promisify(execFile);
  await exec(process.execPath, ["--import", "tsx", cliPath, JSON.stringify({
    scenePath: opts.scenePath, outputPath: segPath, startFrame: range.start, frameCount: range.end - range.start,
    width: opts.width, height: opts.height, fps: opts.fps, crf: opts.crf, encoderPreset: opts.encoderPreset,
    encoder: opts.resolvedEncoder ?? "libx264",
    grade: opts.grade, grain: opts.grain, motionBlur: opts.motionBlur, postfx: opts.postfx, lineBoil: opts.lineBoil, stepped: opts.stepped, cacheDir: opts.cacheDir,
  })], { timeout: 3600000, maxBuffer: 64 * 1024 * 1024 });
}
async function renderVideoParallel(scene: SceneDocument, opts: InternalOpts & { totalFrames: number }): Promise<RenderVideoResult> {
  const workers = Math.min(opts.workers ?? 2, 8);
  const dir = await mkdtemp(join(tmpdir(), "animatic-render-"));
  let normCleanup: (() => Promise<void>) | null = null;
  let singleNormPath: string | null = null;
  let singleNormOk = false;
  try {
    const ranges: Array<{ start: number; end: number }> = [];
    const per = Math.ceil(opts.totalFrames / workers);
    for (let i = 0; i < workers; i++) { const start = i * per; if (start >= opts.totalFrames) break; ranges.push({ start, end: Math.min(opts.totalFrames, start + per) }); }
    const cliPath = join(dirname(new URL(import.meta.url).pathname), "rangeCli.ts");
    const segmentPaths: string[] = [];
    const segHash = opts.cacheDir ? sceneContentHash(scene) : "";
    const segFx = fxCacheKey({ grade: opts.grade, grain: opts.grain, motionBlur: opts.motionBlur, postfx: opts.postfx, lineBoil: opts.lineBoil, stepped: opts.stepped });
    await Promise.all(ranges.map(async (range, idx) => {
      const segPath = join(dir, `seg${idx}.mp4`);
      segmentPaths[idx] = segPath;
      if (opts.cacheDir) {
        const segKey = frameCacheKey(segHash, range.start * 100000 + range.end, opts.width, opts.height, `${segFx}|${opts.resolvedEncoder ?? ""}|${opts.crf}|${opts.fps}`);
        const cachedSeg = join(opts.cacheDir, "segments", `${segKey}.mp4`);
        try {
          const { copyFile } = await import("node:fs/promises");
          await copyFile(cachedSeg, segPath);
          return;
        } catch { /* cache miss: render below, then store */ }
        const renderSeg = async () => { await renderRangeCli(cliPath, range, segPath, opts); };
        await renderSeg();
        try {
          const { copyFile } = await import("node:fs/promises");
          await mkdir(join(opts.cacheDir, "segments"), { recursive: true });
          await copyFile(segPath, cachedSeg);
        } catch { /* cache write best-effort */ }
        return;
      }
      await renderRangeCli(cliPath, range, segPath, opts);
    }));
    if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] segments ready, concat");
    // concat + audio mux in one pass (re-encode video to keep timestamps perfect)
    const listPath = join(dir, "list.txt");
    await writeFile(listPath, segmentPaths.map((p) => `file '${p}'`).join("\n"));
    const audioTracks = resolveAudio(scene, opts);
    const enc = encoderArgsFor(opts.resolvedEncoder ?? "libx264", opts.crf, opts.encoderPreset, opts.fps);
    const args: string[] = ["-y", ...enc.pre, "-f", "concat", "-safe", "0", "-i", listPath];
    const multiAudio = audioTracks.length > 1;
    if (!multiAudio && audioTracks.length === 1 && opts.loudnorm !== false) {
      const n = await normalizeToTargetLoudness(audioPath(audioTracks[0]!.src, opts.baseDir));
      normCleanup = n.cleanup; singleNormOk = n.ok;
      if (n.ok) singleNormPath = n.path;
    }
    for (const a of audioTracks) {
      if (!multiAudio && a.start && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
      args.push("-i", singleNormPath ?? audioPath(a.src, opts.baseDir));
    }
    if (opts.subtitleTrack) args.push("-i", audioPath(opts.subtitleTrack, opts.baseDir));
    args.push("-map", "0:v");
    if (multiAudio) args.push("-filter_complex", audioMixFilter(audioTracks, opts.loudnorm !== false), "-map", "[aout]");
    else audioTracks.forEach((_, i) => args.push("-map", `${i + 1}:a`));
    if (opts.subtitleTrack) {
      const subIdx = audioTracks.length + 1;
      args.push("-map", `${subIdx}:s`, "-c:s", "mov_text", "-metadata:s:s:0", `language=${opts.subtitleLanguage ?? "ben"}`, "-metadata:s:s:0", `title=${opts.subtitleTitle ?? "Bangla"}`);
    }
    args.push(...enc.post, "-r", String(opts.fps));
    if (audioTracks.length) args.push("-c:a", "aac", "-b:a", "160k");
    if (audioTracks.length === 1 && opts.loudnorm !== false && !singleNormOk) args.push("-af", await loudnormFilterFor(audioPath(audioTracks[0]!.src, opts.baseDir)));
    args.push(opts.outputPath);
    if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] concat args:", args.join(" "));
    const { proc, stderr } = spawnFfmpeg(args);
    proc.on("exit", (c, sig) => { if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] ffmpeg exit", c, sig, stderr().slice(-300)); });
    proc.on("error", (e) => { if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] ffmpeg error", String(e)); });
    proc.stdin?.end();
    if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] concat spawned pid=", proc.pid);
    await waitExit(proc, stderr);
    if (process.env.ANIMATIC_DEBUG_RENDER) console.error("[animatic-render] concat done");
    return { outputPath: opts.outputPath, frames: opts.totalFrames, duration: opts.totalFrames / opts.fps, width: opts.width, height: opts.height, fps: opts.fps, encoder: opts.resolvedEncoder ?? "libx264", gpu: opts.resolvedGpu ?? false, warnings: [...(opts.encoderWarning ? [opts.encoderWarning] : []), `parallel: ${ranges.length} ranges via child processes`] };
  } finally { await rm(dir, { recursive: true, force: true }); if (normCleanup) await normCleanup().catch(() => undefined); }
}
export function inferDuration(scene: SceneDocument): number {
  let end = scene.duration;
  for (const tr of scene.tracks) for (const k of tr.keys as Array<{ t: number }>) end = Math.max(end, k.t);
  for (const c of scene.clips) end = Math.max(end, c.start + c.duration);
  for (const d of scene.dialogue) end = Math.max(end, d.end ?? d.start + 2);
  return end;
}
export async function renderFramePng(scene: SceneDocument, t: number, opts: { width?: number; height?: number } = {}): Promise<Buffer> {
  const fs = renderFrame(scene, t);
  const canvas = renderFrameToCanvas(fs, opts);
  return canvasToPng(canvas);
}
export async function renderFramePngToFile(scene: SceneDocument, t: number, path: string, opts: { width?: number; height?: number } = {}): Promise<string> {
  const png = await renderFramePng(scene, t, opts);
  await writeFile(path, png);
  return path;
}
export async function contactSheet(scene: SceneDocument, times: number[], opts: { path?: string; cellWidth?: number; cellHeight?: number; cols?: number } = {}): Promise<Buffer> {
  const cellW = opts.cellWidth ?? 320;
  const cellH = opts.cellHeight ?? Math.round(cellW * scene.settings.height / scene.settings.width);
  const cols = opts.cols ?? Math.ceil(Math.sqrt(Math.max(1, times.length)));
  const rows = Math.ceil(times.length / cols);
  const { Canvas } = await import("skia-canvas");
  const sheet = new Canvas(cols * cellW, rows * cellH);
  const sctx = sheet.getContext("2d") as unknown as { drawImage(img: unknown, x: number, y: number, w: number, h: number): void; fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void; font: string; fillText(t: string, x: number, y: number): void };
  sctx.fillStyle = "#111111"; sctx.fillRect(0, 0, cols * cellW, rows * cellH);
  times.forEach((t, i) => {
    const fs = renderFrame(scene, t);
    const c = renderFrameToCanvas(fs, { width: cellW, height: cellH });
    const col = i % cols, row = Math.floor(i / cols);
    try { sctx.drawImage(c, col * cellW, row * cellH, cellW, cellH); } catch { /* noop */ }
    sctx.fillStyle = "#ffffff"; sctx.font = "bold 14px sans-serif";
    sctx.fillText(`t=${t.toFixed(2)}s`, col * cellW + 6, row * cellH + 18);
  });
  const png = (sheet as unknown as { toBufferSync(f: string): Buffer }).toBufferSync("png");
  if (opts.path) await writeFile(opts.path, png);
  return png;
}
export function hashFrameRaw(raw: Buffer): string { return createHash("sha256").update(raw).digest("hex"); }
export function hashFrameAt(scene: SceneDocument, t: number, opts: { width?: number; height?: number } = {}): string {
  const fs = renderFrame(scene, t);
  const canvas = renderFrameToCanvas(fs, opts);
  return hashFrameRaw(canvasToRaw(canvas));
}
export function hashFrames(scene: SceneDocument, times: number[], opts: { width?: number; height?: number } = {}): string[] {
  return times.map((t) => hashFrameAt(scene, t, opts));
}
export async function loadSceneFile(path: string): Promise<SceneDocument> {
  return parseScene(JSON.parse(await readFile(path, "utf8")) as unknown);
}
export function frameToSvg(scene: SceneDocument, t: number): string { return renderFrameToSvg(renderFrame(scene, t)); }
export { renderFrameToSvg };
