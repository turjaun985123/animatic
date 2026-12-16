import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { parseScene, renderFrame, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, canvasToPng, applyGradeGrain } from "./canvas.js";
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
      const subs = [t - dt, t, t + dt].map((tt) => renderFrameToCanvas(renderFrame(scene, Math.max(0, tt)), { width, height, lineBoil, frameIndex: f, transparentBg: fx.transparentBg }));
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
    if (blur > 0.001) applyGradeGrain(canvas, width, height, grade, grain, f);
    let raw = canvasToRaw(canvas);
    if (postfx && postfx.length) raw = applyPostFx(raw, width, height, postfx, f);
    if (fx.cacheDir) await cacheWrite(fx.cacheDir, cacheKey, raw);
    await write(raw);
    onProgress?.(f + 1);
  }
}
function spawnFfmpeg(args: string[]): { proc: ReturnType<typeof spawn>; stderr: () => string } {
  const proc = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); if (err.length > 20000) err = err.slice(-20000); });
  return { proc, stderr: () => err };
}
async function waitExit(proc: ReturnType<typeof spawn>, getErr: () => string): Promise<void> {
  const code: number = await new Promise((res, rej) => {
    proc.on("error", rej);
    proc.on("close", (c) => res(c ?? -1));
  });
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
  const audioInputs: string[] = [];
  for (const a of audioTracks) {
    const p = audioPath(a.src, opts.baseDir);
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
  if (audioTracks.length === 1 && opts.loudnorm !== false) args.push("-af", "loudnorm=I=-14:TP=-1:LRA=11");
  args.push("-video_track_timescale", String(fps * 1000));
  args.push(opts.outputPath);
  const { proc, stderr } = spawnFfmpeg(args);
  const stdin = proc.stdin!;
  try {
    await streamFrames(scene, 0, totalFrames, width, height, fps, async (buf) => {
      if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
    }, (f) => opts.onProgress?.(f, totalFrames), { grade: opts.grade, grain: opts.grain, motionBlur: opts.motionBlur, postfx: opts.postfx, lineBoil: opts.lineBoil, stepped: opts.stepped, cacheDir: opts.cacheDir });
    stdin.end();
    await waitExit(proc, stderr);
  } catch (e) { try { proc.kill("SIGKILL"); } catch { /* noop */ } throw e; }
  return { outputPath: opts.outputPath, frames: totalFrames, duration: totalFrames / fps, width, height, fps, encoder: opts.resolvedEncoder ?? "libx264", gpu: opts.resolvedGpu ?? false, warnings: opts.encoderWarning ? [opts.encoderWarning] : [] };
}
async function renderVideoParallel(scene: SceneDocument, opts: InternalOpts & { totalFrames: number }): Promise<RenderVideoResult> {
  const workers = Math.min(opts.workers ?? 2, 8);
  const dir = await mkdtemp(join(tmpdir(), "animatic-render-"));
  try {
    const ranges: Array<{ start: number; end: number }> = [];
    const per = Math.ceil(opts.totalFrames / workers);
    for (let i = 0; i < workers; i++) { const start = i * per; if (start >= opts.totalFrames) break; ranges.push({ start, end: Math.min(opts.totalFrames, start + per) }); }
    const cliPath = join(dirname(new URL(import.meta.url).pathname), "rangeCli.ts");
    const segmentPaths: string[] = [];
    await Promise.all(ranges.map(async (range, idx) => {
      const segPath = join(dir, `seg${idx}.mp4`);
      segmentPaths[idx] = segPath;
      const exec = promisify(execFile);
      await exec(process.execPath, ["--import", "tsx", cliPath, JSON.stringify({
        scenePath: opts.scenePath, outputPath: segPath, startFrame: range.start, frameCount: range.end - range.start,
        width: opts.width, height: opts.height, fps: opts.fps, crf: opts.crf, encoderPreset: opts.encoderPreset,
        encoder: opts.resolvedEncoder ?? "libx264",
        grade: opts.grade, grain: opts.grain, motionBlur: opts.motionBlur, postfx: opts.postfx, lineBoil: opts.lineBoil, stepped: opts.stepped, cacheDir: opts.cacheDir,
      })], { timeout: 3600000, maxBuffer: 64 * 1024 * 1024 });
    }));
    // concat + audio mux in one pass (re-encode video to keep timestamps perfect)
    const listPath = join(dir, "list.txt");
    await writeFile(listPath, segmentPaths.map((p) => `file '${p}'`).join("\n"));
    const audioTracks = resolveAudio(scene, opts);
    const enc = encoderArgsFor(opts.resolvedEncoder ?? "libx264", opts.crf, opts.encoderPreset, opts.fps);
    const args: string[] = ["-y", ...enc.pre, "-f", "concat", "-safe", "0", "-i", listPath];
    const multiAudio = audioTracks.length > 1;
    for (const a of audioTracks) {
      if (!multiAudio && a.start && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
      args.push("-i", audioPath(a.src, opts.baseDir));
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
    args.push(opts.outputPath);
    const { proc, stderr } = spawnFfmpeg(args);
    proc.stdin?.end();
    await waitExit(proc, stderr);
    return { outputPath: opts.outputPath, frames: opts.totalFrames, duration: opts.totalFrames / opts.fps, width: opts.width, height: opts.height, fps: opts.fps, encoder: opts.resolvedEncoder ?? "libx264", gpu: opts.resolvedGpu ?? false, warnings: [...(opts.encoderWarning ? [opts.encoderWarning] : []), `parallel: ${ranges.length} ranges via child processes`] };
  } finally { await rm(dir, { recursive: true, force: true }); }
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
