import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { parseScene, renderFrame } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw } from "./canvas.js";
import { encoderArgsFor } from "./ffmpeg.js";

interface RangeArgs { scenePath: string; outputPath: string; startFrame: number; frameCount: number; width: number; height: number; fps: number; crf: number; encoderPreset: string; encoder?: string }
async function main(): Promise<void> {
  const args = JSON.parse(process.argv[2] ?? "{}") as RangeArgs;
  const scene = parseScene(JSON.parse(await readFile(args.scenePath, "utf8")) as unknown);
  const enc = encoderArgsFor(args.encoder ?? "libx264", args.crf, args.encoderPreset, args.fps);
  const proc = spawn("ffmpeg", ["-y", ...enc.pre, "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${args.width}x${args.height}`, "-r", String(args.fps), "-i", "pipe:0",
    ...enc.post, "-r", String(args.fps), args.outputPath], { stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); });
  const stdin = proc.stdin!;
  for (let i = 0; i < args.frameCount; i++) {
    const f = args.startFrame + i;
    const fs = renderFrame(scene, f / args.fps);
    const canvas = renderFrameToCanvas(fs, { width: args.width, height: args.height });
    const buf = canvasToRaw(canvas);
    if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
  }
  stdin.end();
  const code: number = await new Promise((res, rej) => { proc.on("error", rej); proc.on("close", (c) => res(c ?? -1)); });
  if (code !== 0) throw new Error(`range ffmpeg failed (${code}): ${err.slice(-1000)}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
