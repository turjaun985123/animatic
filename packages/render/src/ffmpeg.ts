import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseScene, renderFrame, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, canvasToPng } from "./canvas.js";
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
}
export interface RenderVideoResult { outputPath: string; frames: number; duration: number; width: number; height: number; fps: number; warnings: string[]; frameHashes?: string[] }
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
async function streamFrames(scene: SceneDocument, startFrame: number, frameCount: number, width: number, height: number, fps: number, write: (buf: Buffer) => Promise<void>, onProgress?: (f: number) => void): Promise<void> {
  for (let i = 0; i < frameCount; i++) {
    const f = startFrame + i;
    const t = f / fps;
    const fs = renderFrame(scene, t);
    const canvas = renderFrameToCanvas(fs, { width, height });
    await write(canvasToRaw(canvas));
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
  if (workers > 1 && opts.scenePath) {
    try { return await renderVideoParallel(scene, { ...opts, width, height, fps, crf, encoderPreset, totalFrames }); }
    catch (e) {
      const msg = `Parallel render failed (${e instanceof Error ? e.message : String(e)}); fell back to sequential`;
      const r = await renderVideoSequential(scene, { ...opts, width, height, fps, crf, encoderPreset, totalFrames });
      return { ...r, warnings: [...r.warnings, msg] };
    }
  }
  return renderVideoSequential(scene, { ...opts, width, height, fps, crf, encoderPreset, totalFrames });
}
interface InternalOpts extends RenderVideoOptions { width: number; height: number; fps: number; crf: number; encoderPreset: string; totalFrames: number }
async function renderVideoSequential(scene: SceneDocument, opts: InternalOpts): Promise<RenderVideoResult> {
  const { width, height, fps, crf, encoderPreset, totalFrames } = opts;
  const audioTracks = resolveAudio(scene, opts);
  const args: string[] = ["-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0"];
  const audioInputs: string[] = [];
  for (const a of audioTracks) {
    const p = audioPath(a.src, opts.baseDir);
    if (a.start && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
    args.push("-i", p);
    audioInputs.push(p);
  }
  args.push("-map", "0:v");
  audioTracks.forEach((_, i) => args.push("-map", `${i + 1}:a`));
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", encoderPreset, "-crf", String(crf), "-r", String(fps));
  if (audioTracks.length) args.push("-c:a", "aac", "-b:a", "160k");
  args.push("-video_track_timescale", String(fps * 1000));
  args.push(opts.outputPath);
  const { proc, stderr } = spawnFfmpeg(args);
  const stdin = proc.stdin!;
  try {
    await streamFrames(scene, 0, totalFrames, width, height, fps, async (buf) => {
      if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
    }, (f) => opts.onProgress?.(f, totalFrames));
    stdin.end();
    await waitExit(proc, stderr);
  } catch (e) { try { proc.kill("SIGKILL"); } catch { /* noop */ } throw e; }
  return { outputPath: opts.outputPath, frames: totalFrames, duration: totalFrames / fps, width, height, fps, warnings: [] };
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
      })], { timeout: 3600000, maxBuffer: 64 * 1024 * 1024 });
    }));
    // concat + audio mux in one pass (re-encode video to keep timestamps perfect)
    const listPath = join(dir, "list.txt");
    await writeFile(listPath, segmentPaths.map((p) => `file '${p}'`).join("\n"));
    const audioTracks = resolveAudio(scene, opts);
    const args: string[] = ["-y", "-f", "concat", "-safe", "0", "-i", listPath];
    for (const a of audioTracks) {
      if (a.start && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
      args.push("-i", audioPath(a.src, opts.baseDir));
    }
    args.push("-map", "0:v");
    audioTracks.forEach((_, i) => args.push("-map", `${i + 1}:a`));
    args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", opts.encoderPreset, "-crf", String(opts.crf), "-r", String(opts.fps));
    if (audioTracks.length) args.push("-c:a", "aac", "-b:a", "160k");
    args.push(opts.outputPath);
    const { proc, stderr } = spawnFfmpeg(args);
    proc.stdin?.end();
    await waitExit(proc, stderr);
    return { outputPath: opts.outputPath, frames: opts.totalFrames, duration: opts.totalFrames / opts.fps, width: opts.width, height: opts.height, fps: opts.fps, warnings: [`parallel: ${ranges.length} ranges via child processes`] };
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
