import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { parseScene, renderFrame } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, applyCraftTexture } from "./canvas.js";
import { encoderArgsFor } from "./ffmpeg.js";

interface RangeArgs { scenePath: string; outputPath: string; startFrame: number; frameCount: number; width: number; height: number; fps: number; crf: number; encoderPreset: string; encoder?: string; grade?: string; grain?: number; motionBlur?: number; postfx?: Array<Record<string, unknown>>; lineBoil?: number; stepped?: number; cacheDir?: string }
async function main(): Promise<void> {
  const args = JSON.parse(process.argv[2] ?? "{}") as RangeArgs;
  const scene = parseScene(JSON.parse(await readFile(args.scenePath, "utf8")) as unknown);
  const enc = encoderArgsFor(args.encoder ?? "libx264", args.crf, args.encoderPreset, args.fps);
  const proc = spawn("ffmpeg", ["-y", ...enc.pre, "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${args.width}x${args.height}`, "-r", String(args.fps), "-i", "pipe:0",
    ...enc.post, "-r", String(args.fps), args.outputPath], { stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); });
  const stdin = proc.stdin!;
  const { applyPostFx } = await import("./postfx.js");
  const { applyGradeGrain } = await import("./canvas.js");
  const { sceneContentHash, frameCacheKey, cacheRead, cacheWrite, fxCacheKey } = await import("./cache.js");
  const style = scene.style as { grade?: string; grain?: number; postfx?: Array<Record<string, unknown>>; lineBoil?: number; stepped?: number };
  const grade = args.grade ?? style.grade;
  const grain = args.grain ?? style.grain;
  const postfx = (args.postfx ?? style.postfx) as Array<Record<string, unknown>> | undefined;
  const lineBoil = args.lineBoil ?? style.lineBoil;
  const stepped = args.stepped ?? style.stepped;
  const blur = Math.min(1, Math.max(0, args.motionBlur ?? 0));
  const cacheHash = args.cacheDir ? sceneContentHash(scene) : "";
  const cacheFxKey = fxCacheKey({ grade, grain, motionBlur: blur, postfx, lineBoil, stepped });
  for (let i = 0; i < args.frameCount; i++) {
    const f = args.startFrame + i;
    const cacheKey = args.cacheDir ? frameCacheKey(cacheHash, f, args.width, args.height, cacheFxKey) : "";
    if (args.cacheDir) {
      const hit = await cacheRead(args.cacheDir, cacheKey);
      if (hit && hit.length === args.width * args.height * 4) {
        if (!stdin.write(hit)) await new Promise<void>((r) => stdin.once("drain", () => r()));
        continue;
      }
    }
    const rawT = f / args.fps;
    const t = stepped && stepped > 1 ? Math.floor(rawT * args.fps / Math.round(stepped)) * Math.round(stepped) / args.fps : rawT;
    let canvas;
    if (blur > 0.001) {
      const dt = (blur / args.fps) / 2;
      const subs = [t - dt, t, t + dt].map((tt) => renderFrameToCanvas(renderFrame(scene, Math.max(0, tt)), { width: args.width, height: args.height, lineBoil, frameIndex: f, skipCraftTexture: true }));
      canvas = subs[0]!;
      const c2 = canvas.getContext("2d") as unknown as { globalAlpha: number; drawImage(img: unknown, x: number, y: number): void };
      c2.globalAlpha = 0.5;
      try { c2.drawImage(subs[1], 0, 0); } catch { /* noop */ }
      c2.globalAlpha = 0.25;
      try { c2.drawImage(subs[2], 0, 0); } catch { /* noop */ }
      c2.globalAlpha = 1;
      applyGradeGrain(canvas, args.width, args.height, grade, grain, f);
      applyCraftTexture(canvas, args.width, args.height, scene.style);
    } else {
      canvas = renderFrameToCanvas(renderFrame(scene, t), { width: args.width, height: args.height, grade, grain, frameIndex: f, lineBoil });
    }
    let buf = canvasToRaw(canvas);
    if (postfx && postfx.length) buf = applyPostFx(buf, args.width, args.height, postfx as never, f);
    if (args.cacheDir) await cacheWrite(args.cacheDir, cacheKey, buf);
    if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
  }
  stdin.end();
  const code: number = await new Promise((res, rej) => { proc.on("error", rej); proc.on("close", (c) => res(c ?? -1)); });
  if (code !== 0) throw new Error(`range ffmpeg failed (${code}): ${err.slice(-1000)}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
