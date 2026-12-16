import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Canvas } from "skia-canvas";
import { renderFrame, decompose, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToPng } from "./canvas.js";
import { streamFrames } from "./ffmpeg.js";

export interface ExportOptions {
  output: string; fps?: number; width?: number; height?: number; duration?: number;
  crf?: number; transparentBg?: boolean;
}
export interface ExportResult { output: string; frames: number; width: number; height: number; fps: number; format: string }
async function runRawExport(scene: SceneDocument, opts: ExportOptions & { codecArgs: string[]; format: string }): Promise<ExportResult> {
  const fps = opts.fps ?? scene.settings.fps;
  const width = opts.width ?? scene.settings.width;
  const height = opts.height ?? scene.settings.height;
  const duration = opts.duration ?? scene.duration;
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  await mkdir(dirname(opts.output), { recursive: true });
  const proc = spawn("ffmpeg", ["-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", ...opts.codecArgs, "-r", String(fps), opts.output], { stdio: ["pipe", "pipe", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (d: Buffer) => { err += d.toString(); if (err.length > 16000) err = err.slice(-16000); });
  const stdin = proc.stdin!;
  try {
    await streamFrames(scene, 0, totalFrames, width, height, fps, async (buf) => {
      if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
    }, undefined, { transparentBg: opts.transparentBg });
    stdin.end();
    const code: number = await new Promise((res, rej) => { proc.on("error", rej); proc.on("close", (c) => res(c ?? -1)); });
    if (code !== 0) throw new Error(`ffmpeg ${opts.format} export failed (${code}): ${err.slice(-1200)}`);
  } catch (e) {
    try { proc.kill("SIGKILL"); } catch { /* noop */ }
    throw e;
  }
  return { output: opts.output, frames: totalFrames, width, height, fps, format: opts.format };
}
export function exportGif(scene: SceneDocument, opts: ExportOptions): Promise<ExportResult> {
  return runRawExport(scene, {
    ...opts, format: "gif",
    codecArgs: ["-filter_complex", "[0:v]split[a][b];[a]palettegen[p];[b][p]paletteuse"],
  });
}
export function exportWebM(scene: SceneDocument, opts: ExportOptions & { alpha?: boolean } = { output: "" }): Promise<ExportResult> {
  const crf = opts.crf ?? 30;
  return runRawExport(scene, {
    ...opts, format: "webm", transparentBg: opts.alpha ?? opts.transparentBg,
    codecArgs: ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", String(crf), "-pix_fmt", opts.alpha ? "yuva420p" : "yuv420p"],
  });
}
export function exportApng(scene: SceneDocument, opts: ExportOptions): Promise<ExportResult> {
  return runRawExport(scene, { ...opts, format: "apng", codecArgs: ["-f", "apng", "-c:v", "apng"] });
}
export async function exportPngSequence(scene: SceneDocument, opts: ExportOptions & { dir?: string }): Promise<ExportResult & { dir: string }> {
  const fps = opts.fps ?? scene.settings.fps;
  const width = opts.width ?? scene.settings.width;
  const height = opts.height ?? scene.settings.height;
  const duration = opts.duration ?? scene.duration;
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const dir = opts.dir ?? dirname(opts.output);
  await mkdir(dir, { recursive: true });
  for (let f = 0; f < frames; f++) {
    const fs = renderFrame(scene, f / fps);
    const png = canvasToPng(renderFrameToCanvas(fs, { width, height }));
    await writeFile(join(dir, `frame_${String(f).padStart(6, "0")}.png`), png);
  }
  return { output: opts.output, frames, width, height, fps, format: "png-sequence", dir };
}
export async function exportSpriteSheet(scene: SceneDocument, opts: ExportOptions & { perRow?: number; padding?: number; atlasPath?: string }): Promise<ExportResult & { atlasPath: string; cols: number; rows: number }> {
  const fps = opts.fps ?? scene.settings.fps;
  const width = opts.width ?? scene.settings.width;
  const height = opts.height ?? scene.settings.height;
  const duration = opts.duration ?? scene.duration;
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const perRow = opts.perRow ?? Math.ceil(Math.sqrt(frames));
  const padding = opts.padding ?? 2;
  const rows = Math.ceil(frames / perRow);
  const sheetW = perRow * (width + padding) + padding;
  const sheetH = rows * (height + padding) + padding;
  const sheet = new Canvas(sheetW, sheetH);
  const sctx = sheet.getContext("2d") as unknown as { fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void; drawImage(img: unknown, x: number, y: number): void };
  sctx.fillStyle = "rgba(0,0,0,0)";
  sctx.fillRect(0, 0, sheetW, sheetH);
  const atlasFrames: Array<{ file: string; frame: number; x: number; y: number; w: number; h: number; t: number }> = [];
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    const frameCanvas = renderFrameToCanvas(renderFrame(scene, t), { width, height });
    const col = f % perRow, row = Math.floor(f / perRow);
    const x = padding + col * (width + padding);
    const y = padding + row * (height + padding);
    try { sctx.drawImage(frameCanvas, x, y); } catch { /* noop */ }
    atlasFrames.push({ file: opts.output, frame: f, x, y, w: width, h: height, t });
  }
  await mkdir(dirname(opts.output), { recursive: true });
  await writeFile(opts.output, (sheet as unknown as { toBufferSync(f: string): Buffer }).toBufferSync("png"));
  const atlasPath = opts.atlasPath ?? `${opts.output}.atlas.json`;
  await writeFile(atlasPath, JSON.stringify({ width: sheetW, height: sheetH, cols: perRow, rows, padding, frames: atlasFrames }, null, 2));
  return { output: opts.output, frames, width, height, fps, format: "sprite-sheet", atlasPath, cols: perRow, rows };
}
function esc(s: string): string { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
/** Lottie export (documented subset): shape layers with transform keyframes from sampled node matrices. */
export async function exportLottie(scene: SceneDocument, opts: ExportOptions): Promise<ExportResult> {
  const fps = opts.fps ?? scene.settings.fps;
  const duration = opts.duration ?? scene.duration;
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const samples: Array<ReturnType<typeof renderFrame>> = [];
  for (let f = 0; f < frames; f++) samples.push(renderFrame(scene, f / fps));
  const first = samples[0]!;
  const layers = first.nodes.filter((n) => n.type === "shape" || n.type === "sprite").map((node) => {
    const shape = node.shape;
    const shapes = shape ? [{
      ty: "sh", ks: { a: 0, k: { i: shape.pointsWorld.map(() => [0, 0]), o: shape.pointsWorld.map(() => [0, 0]), v: shape.pointsWorld.map((p) => [p.x, p.y]), c: shape.kind === "polygon" || shape.kind === "rect" } },
    }] : [];
    const posKf = samples.map((fs, fi) => {
      const n2 = fs.nodes.find((x) => x.id === node.id);
      const d = n2 ? decompose(n2.matrix) : decompose(node.matrix);
      return { t: fi, s: [d.x, d.y], e: [d.x, d.y] };
    });
    const rotKf = samples.map((fs, fi) => {
      const n2 = fs.nodes.find((x) => x.id === node.id);
      const d = n2 ? decompose(n2.matrix) : decompose(node.matrix);
      return { t: fi, s: [(d.rot * 180) / Math.PI], e: [(d.rot * 180) / Math.PI] };
    });
    return {
      ddd: 0, ind: layersInd(node.id), ty: 4, nm: node.id,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: rotKf },
        p: { a: 1, k: posKf },
        a: { a: 0, k: [0, 0] },
        s: { a: 0, k: [100, 100] },
      },
      shapes,
      ip: 0, op: frames, st: 0, bm: 0,
    };
  });
  const lottie = { v: "5.7.4", fr: fps, ip: 0, op: frames, w: opts.width ?? scene.settings.width, h: opts.height ?? scene.settings.height, nm: scene.name, ddd: 0, assets: [], layers };
  await mkdir(dirname(opts.output), { recursive: true });
  await writeFile(opts.output, JSON.stringify(lottie, null, 2));
  return { output: opts.output, frames, width: opts.width ?? scene.settings.width, height: opts.height ?? scene.settings.height, fps, format: "lottie" };
}
function layersInd(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 100000;
}
/** Animated SVG (SMIL subset): static shape geometry + translate animation per node. */
export async function exportAnimatedSvg(scene: SceneDocument, opts: ExportOptions): Promise<ExportResult> {
  const fps = opts.fps ?? scene.settings.fps;
  const w = opts.width ?? scene.settings.width;
  const h = opts.height ?? scene.settings.height;
  const duration = opts.duration ?? scene.duration;
  const frames = Math.max(1, Math.ceil(duration * fps - 1e-9));
  const samples: Array<ReturnType<typeof renderFrame>> = [];
  for (let f = 0; f < frames; f++) samples.push(renderFrame(scene, f / fps));
  const first = samples[0]!;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" fill="${esc(cssOf(first.background.color))}"/>`,
  ];
  for (const node of first.nodes) {
    if (node.type !== "shape" || !node.shape) continue;
    const shape = node.shape;
    const pts = shape.pointsWorld.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const values: string[] = [];
    const keyTimes: string[] = [];
    samples.forEach((fs, fi) => {
      const n2 = fs.nodes.find((x) => x.id === node.id);
      const d = n2 ? decompose(n2.matrix) : decompose(node.matrix);
      const d0 = decompose(node.matrix);
      values.push(`${(d.x - d0.x).toFixed(1)} ${(d.y - d0.y).toFixed(1)}`);
      keyTimes.push((fi / Math.max(1, frames - 1)).toFixed(4));
    });
    const fill = shape.fill ? cssOf(shape.fill) : "none";
    const stroke = shape.stroke ? cssOf(shape.stroke) : "none";
    parts.push(`<g><animateTransform attributeName="transform" type="translate" values="${values.join(";")}" keyTimes="${keyTimes.join(";")}" dur="${duration.toFixed(3)}s" repeatCount="indefinite"/><polygon points="${pts}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${shape.strokeWidth ?? 0}"/></g>`);
  }
  parts.push("</svg>");
  await mkdir(dirname(opts.output), { recursive: true });
  await writeFile(opts.output, parts.join("\n"));
  return { output: opts.output, frames, width: w, height: h, fps, format: "animated-svg" };
}
function cssOf(c: unknown): string {
  if (typeof c === "string") return c;
  if (c && typeof c === "object") {
    const col = c as { r: number; g: number; b: number; a?: number };
    const h2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
    return `#${h2(col.r)}${h2(col.g)}${h2(col.b)}`;
  }
  return "#000000";
}
