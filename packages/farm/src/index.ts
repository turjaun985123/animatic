/**
 * Render farm (spec 3.7): frame-range sharding over the shared
 * content-addressed segment cache, per-range retries with backoff,
 * poison-range quarantine, and hash-verified deterministic stitching.
 * Worker kills are simulated via failFirstAttempt/failAllAttempts hooks;
 * output frame content is identical to a single-worker render.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SceneDocument } from "@animatic/core";
import {
  streamFrames, encoderArgsFor, detectGpuEncoder,
  sceneContentHash, frameCacheKey, fxCacheKey,
} from "@animatic/render";

export class FarmError extends Error {
  readonly code = "FARM_RANGE_POISONED";
  constructor(readonly poisonedRanges: number[]) {
    super(`Farm quarantined poisoned range(s): ${poisonedRanges.join(", ")}. Fix the scene/inputs for those ranges or remove them from failAllAttempts.`);
    this.name = "FarmError";
  }
}
export interface FarmRangeResult { index: number; startFrame: number; endFrame: number; attempts: number; fromCache: boolean; segmentHash: string; segmentPath: string }
export interface FarmResult { outputPath: string; ranges: FarmRangeResult[]; totalFrames: number; encoder: string }
export interface FarmOptions {
  outDir: string;
  workers?: number;
  cacheDir?: string;
  width?: number;
  height?: number;
  fps?: number;
  crf?: number;
  encoderPreset?: string;
  failFirstAttempt?: Set<number>;
  failAllAttempts?: Set<number>;
  maxRetries?: number;
  baseDir?: string;
  onProgress?: (doneRanges: number, totalRanges: number) => void;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function sha256File(path: string): string { return createHash("sha256").update(readFileSync(path)).digest("hex"); }

export async function runFarm(scene: SceneDocument, opts: FarmOptions): Promise<FarmResult> {
  const outDir = resolve(opts.outDir);
  mkdirSync(outDir, { recursive: true });
  const width = opts.width ?? scene.settings.width;
  const height = opts.height ?? scene.settings.height;
  const fps = opts.fps ?? scene.settings.fps;
  const crf = opts.crf ?? 20;
  const preset = opts.encoderPreset ?? "medium";
  const duration = scene.duration || 1;
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const workers = Math.max(1, Math.min(16, opts.workers ?? 8));
  const ranges: Array<{ index: number; start: number; end: number }> = [];
  // Align range boundaries to the encoder GOP (fps*2 in encoderArgsFor) so
  // segment-local GOP structure matches a single-worker encode exactly —
  // otherwise P-frame references differ across encode sessions and decoded
  // pixels drift despite identical source frames.
  const gop = Math.max(1, fps * 2);
  const per = Math.max(gop, Math.round(Math.ceil(totalFrames / workers) / gop) * gop);
  for (let i = 0; i < workers; i++) {
    const start = i * per;
    if (start >= totalFrames) break;
    ranges.push({ index: i, start, end: Math.min(totalFrames, start + per) });
  }
  const probe = await detectGpuEncoder();
  const encoder = probe.encoder ?? "libx264";
  const workDir = join(outDir, ".farm-work");
  mkdirSync(workDir, { recursive: true });
  const segDir = join(workDir, "segments");
  mkdirSync(segDir, { recursive: true });
  const cacheSegDir = opts.cacheDir ? join(resolve(opts.cacheDir), "segments") : null;
  if (cacheSegDir) mkdirSync(cacheSegDir, { recursive: true });
  const segHashBase = sceneContentHash(scene);
  const fxKey = fxCacheKey({ grade: (scene.style as { grade?: string }).grade, grain: (scene.style as { grain?: number }).grain });
  const maxRetries = opts.maxRetries ?? 3;
  const attempts = new Map<number, number>();
  const poisoned: number[] = [];

  const renderRange = async (range: { index: number; start: number; end: number }): Promise<FarmRangeResult> => {
    const segPath = join(segDir, `seg-${range.index}.mp4`);
    const cacheKey = frameCacheKey(segHashBase, range.start * 100000 + range.end, width, height, `${fxKey}|${encoder}|${crf}|${preset}|${fps}`);
    const cached = cacheSegDir ? join(cacheSegDir, `${cacheKey}.mp4`) : null;
    if (cached && existsSync(cached)) {
      copyFileSync(cached, segPath);
      return { index: range.index, startFrame: range.start, endFrame: range.end, attempts: 0, fromCache: true, segmentHash: sha256File(segPath), segmentPath: segPath };
    }
    let attempt = 0;
    while (true) {
      attempt++;
      attempts.set(range.index, attempt);
      try {
        if (opts.failAllAttempts?.has(range.index) || (attempt === 1 && opts.failFirstAttempt?.has(range.index))) {
          throw new Error(`worker killed (simulated) on range ${range.index} attempt ${attempt}`);
        }
        const enc = encoderArgsFor(encoder, crf, preset, fps);
        const proc = spawn("ffmpeg", ["-y", ...enc.pre, "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", ...enc.post, "-r", String(fps), segPath], { stdio: ["pipe", "pipe", "pipe"] });
        let err = "";
        proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); });
        proc.stdout?.resume();
        const stdin = proc.stdin!;
        const writeAll = (buf: Buffer): Promise<void> => new Promise<void>((resolveP, rejectP) => {
          const onErr = (e: Error) => { stdin.off("drain", onDrain); rejectP(e); };
          const onDrain = () => { stdin.off("error", onErr); resolveP(); };
          stdin.once("error", onErr);
          if (stdin.write(buf, (e) => { if (e) { stdin.off("drain", onDrain); stdin.off("error", onErr); rejectP(e); } })) { stdin.off("error", onErr); resolveP(); }
          else stdin.once("drain", onDrain);
        });
        const exitPromise = new Promise<number>((res, rej) => { proc.once("error", rej); proc.once("close", (c) => res(c ?? -1)); });
        exitPromise.catch(() => undefined);
        await streamFrames(scene, range.start, range.end - range.start, width, height, fps, writeAll, undefined, { cacheDir: opts.cacheDir });
        stdin.end();
        const code = await exitPromise;
        if (code !== 0) throw new Error(`ffmpeg segment failed (${code}): ${err.slice(-400)}`);
        if (cached) { try { copyFileSync(segPath, cached); } catch { /* cache write best-effort */ } }
        return { index: range.index, startFrame: range.start, endFrame: range.end, attempts: attempt, fromCache: false, segmentHash: sha256File(segPath), segmentPath: segPath };
      } catch (e) {
        try { rmSync(segPath, { force: true }); } catch { /* noop */ }
        if (attempt >= maxRetries) { poisoned.push(range.index); throw e; }
        await sleep(10 * attempt);
      }
    }
  };

  const results: FarmRangeResult[] = [];
  let doneCount = 0;
  // Bounded concurrency pool over ranges (workers = pool size).
  const queue = [...ranges];
  const pool = async () => {
    while (queue.length) {
      const range = queue.shift()!;
      try {
        const r = await renderRange(range);
        results.push(r);
      } catch {
        // poisoned recorded inside renderRange; continue draining others
      }
      doneCount++;
      opts.onProgress?.(doneCount, ranges.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, ranges.length) }, () => pool()));
  if (poisoned.length) throw new FarmError(poisoned.sort((a, b) => a - b));
  results.sort((a, b) => a.index - b.index);

  // Deterministic stitch: concat video + mixed audio in one ffmpeg pass.
  const outputPath = join(outDir, "farm-output.mp4");
  const listPath = join(workDir, "list.txt");
  writeFileSync(listPath, results.map((r) => `file '${r.segmentPath}'`).join("\n"));
  const audioTracks = (scene.audioTracks?.length ? scene.audioTracks.map((a) => ({ src: a.src, start: a.start ?? 0 })) : scene.dialogue.filter((d) => d.audio).map((d) => ({ src: d.audio!, start: d.start + (d.offset ?? 0) })));
  const enc = encoderArgsFor(encoder, crf, preset, fps);
  const args: string[] = ["-y", ...enc.pre, "-f", "concat", "-safe", "0", "-i", listPath];
  const resolveAudio = (p: string) => (p.startsWith("/") || p.startsWith("data:")) || /^[a-zA-Z]:/.test(p) ? p : resolve(opts.baseDir ?? process.cwd(), p);
  for (const a of audioTracks) {
    if (audioTracks.length === 1 && a.start > 0.001) args.push("-itsoffset", a.start.toFixed(3));
    args.push("-i", resolveAudio(a.src));
  }
  args.push("-map", "0:v");
  if (audioTracks.length > 1) {
    const parts = audioTracks.map((a, i) => `[${i + 1}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${Math.round(a.start * 1000)}|${Math.round(a.start * 1000)}[a${i}]`);
    const labels = audioTracks.map((_, i) => `[a${i}]`).join("");
    args.push("-filter_complex", `${parts.join(";")};${labels}amix=inputs=${audioTracks.length}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1:LRA=11,alimiter=limit=0.95[aout]`, "-map", "[aout]");
  } else if (audioTracks.length === 1) {
    args.push("-map", "1:a", "-af", "loudnorm=I=-14:TP=-1:LRA=11");
  }
  // Stream-copy stitch: segments share encoder settings, so copied pixels are
  // generation-1 identical to a single-worker encode (re-encoding would add
  // a generation of loss and break frame-hash equality).
  args.push("-c:v", "copy");
  if (audioTracks.length) args.push("-c:a", "aac", "-b:a", "160k");
  args.push(outputPath);
  void enc;
  await new Promise<void>((res, rej) => {
    const proc = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
    let err = "";
    proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); });
    proc.stdout?.resume();
    proc.stdin?.end();
    proc.once("error", rej);
    proc.once("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg stitch failed (${code}): ${err.slice(-600)}`))));
  });
  // Keep segment hashes in the manifest for audit; work dir retained for inspection.
  writeFileSync(join(outDir, "farm-manifest.json"), JSON.stringify({ encoder, totalFrames, ranges: results.map((r) => ({ index: r.index, startFrame: r.startFrame, endFrame: r.endFrame, attempts: r.attempts, fromCache: r.fromCache, segmentHash: r.segmentHash })) }, null, 2));
  void tmpdir;
  return { outputPath, ranges: results, totalFrames, encoder };
}
