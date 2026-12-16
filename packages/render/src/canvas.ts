import { Canvas, Image } from "skia-canvas";
import { colorToCss, mixHex, Mulberry32, type FrameState, type FrameNode, type FrameCharacter } from "@animatic/core";
import { mouthGeometry } from "@animatic/assets";

import type { SkiaCtx } from "./skiaTypes.js";
import { pathFromPoints } from "./drawHelpers.js";
import { drawCharacter } from "./characterDraw.js";
import { applyGradeGrain, GRADE_PRESETS } from "./postfx.js";
export { applyGradeGrain, GRADE_PRESETS };
export type { GradePreset } from "./postfx.js";
const imageCache = new Map<string, unknown>();
function loadImage(src: string): unknown | null {
  const hit = imageCache.get(src);
  if (hit) return hit;
  try {
    const img = new Image();
    img.src = src;
    imageCache.set(src, img);
    return img;
  } catch { return null; }
}
export interface RenderCanvasOptions { width?: number; height?: number; guides?: boolean; grade?: string; grain?: number; frameIndex?: number }
export function renderFrameToCanvas(fs: FrameState, opts: RenderCanvasOptions = {}): Canvas {
  const outW = opts.width ?? fs.width;
  const outH = opts.height ?? fs.height;
  const canvas = new Canvas(outW, outH);
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  // background
  if (fs.background.gradientTo) {
    const grad = ctx.createLinearGradient(0, 0, 0, outH);
    grad.addColorStop(0, colorToCss(fs.background.color));
    grad.addColorStop(1, colorToCss(fs.background.gradientTo));
    ctx.fillStyle = grad;
  } else ctx.fillStyle = colorToCss(fs.background.color);
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  // output scale * view
  const sx = outW / fs.width, sy = outH / fs.height;
  const v = fs.view;
  ctx.setTransform(v[0] * sx, v[1] * sy, v[2] * sx, v[3] * sy, v[4] * sx, v[5] * sy);
  for (const node of fs.nodes) {
    if (!node.visible) continue;
    ctx.save();
    ctx.globalAlpha = node.opacity;
    if (node.type === "shape" || node.type === "sprite") {
      const shape = node.shape;
      if (node.type === "sprite" && node.src) {
        const img = loadImage(node.src);
        if (img) {
          const bb = node.bbox;
          try { ctx.drawImage(img, bb.x, bb.y, Math.max(1, bb.w), Math.max(1, bb.h)); }
          catch { /* fall through to shape */ }
        } else if (shape) drawShapePath(ctx, node);
        else { ctx.fillStyle = colorToCss(node.fill ?? "#000000"); ctx.fillRect(node.bbox.x, node.bbox.y, node.bbox.w, node.bbox.h); }
      } else if (shape) drawShapePath(ctx, node);
    } else if (node.type === "text" && node.text !== undefined && !node.screenSpace) {
      const d = node.decomposed;
      ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(d.scaleX || 1, d.scaleY || 1);
      ctx.font = `${node.weight ?? "normal"} ${node.fontSize ?? 24}px ${node.fontFamily ?? "sans-serif"}`;
      ctx.fillStyle = colorToCss(node.fill ?? "#000000");
      ctx.textAlign = (node.align as "left" | "center" | "right") ?? "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(node.text, 0, 0);
    } else if (node.type === "character" && node.character) {
      drawCharacter(ctx, node, `${node.id}.jaw` in fs.channels);
    }
    ctx.restore();
  }
  ctx.restore();
  // overlays (screen space)
  const ov = fs.overlay;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const ovColor = colorToCss(ov.color);
  if (ov.opacity > 0.001) { ctx.globalAlpha = Math.min(1, ov.opacity); ctx.fillStyle = ovColor; ctx.fillRect(0, 0, outW, outH); ctx.globalAlpha = 1; }
  if (ov.slideX > 0.5) { ctx.fillStyle = ovColor; ctx.fillRect(ov.slideX * (outW / fs.width), 0, outW, outH); }
  if (ov.wipe > 0.001 && ov.wipe < 0.999) { ctx.fillStyle = ovColor; ctx.fillRect(outW * ov.wipe, 0, outW * (1 - ov.wipe), outH); }
  if (ov.iris > 0.001 && ov.iris < 0.999) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, outW, outH);
    ctx.arc(outW / 2, outH / 2, Math.max(1, ov.iris * Math.max(outW, outH) * 0.7), 0, Math.PI * 2, true);
    ctx.clip();
    ctx.fillStyle = ovColor; ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }
  applyGradeGrain(canvas, outW, outH, opts.grade, opts.grain, opts.frameIndex ?? Math.round(fs.t * fs.fps));
  // screen-space captions (always visible regardless of camera): dark bar + text
  for (const node of fs.nodes) {
    if (node.type !== "text" || !node.screenSpace || !node.visible || !node.text) continue;
    const scaleX = outW / fs.width, scaleY = outH / fs.height;
    const fontPx = (node.fontSize ?? 24) * scaleY;
    ctx.save();
    ctx.globalAlpha = node.opacity;
    ctx.font = `${node.weight ?? "bold"} ${fontPx}px ${node.fontFamily ?? "sans-serif"}`;
    ctx.textAlign = (node.align as "left" | "center" | "right") ?? "center";
    ctx.textBaseline = "alphabetic";
    const tx = node.decomposed.x * scaleX, ty = node.decomposed.y * scaleY;
    try {
      const w = ctx.measureText(node.text).width;
      const bx = ctx.textAlign === "center" ? tx - w / 2 : ctx.textAlign === "right" ? tx - w : tx;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(bx - 18 * scaleX, ty - fontPx - 10 * scaleY, w + 36 * scaleX, fontPx + 24 * scaleY);
    } catch { /* measureText unavailable: draw text only */ }
    ctx.fillStyle = colorToCss(node.fill ?? "#ffffff");
    ctx.fillText(node.text, tx, ty);
    ctx.restore();
  }
  if (opts.guides) {
    ctx.strokeStyle = "rgba(255,0,255,0.7)"; ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
    ctx.strokeRect(outW * 0.05, outH * 0.05, outW * 0.9, outH * 0.9);
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(outW / 2, 0); ctx.lineTo(outW / 2, outH); ctx.moveTo(0, outH / 2); ctx.lineTo(outW, outH / 2); ctx.stroke();
  }
  return canvas;
}
function drawShapePath(ctx: SkiaCtx, node: FrameNode): void {
  const shape = node.shape!;
  const pts = shape.pointsWorld;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const closed = shape.kind === "polygon" || shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "path";
  pathFromPoints(ctx, pts, closed);
  if (shape.fill && closed) { ctx.fillStyle = colorToCss(shape.fill, node.opacity); ctx.fill(); }
  const strokeColor = shape.stroke ?? (shape.kind === "polyline" || shape.kind === "line" ? shape.fill : undefined);
  if (strokeColor) {
    ctx.strokeStyle = colorToCss(strokeColor, node.opacity);
    ctx.lineWidth = shape.strokeWidth ?? 3;
    ctx.stroke();
  }
}
export function canvasToPng(canvas: Canvas): Buffer { return canvas.toBufferSync("png") as Buffer; }
export function canvasToRaw(canvas: Canvas): Buffer { return canvas.toBufferSync("raw") as Buffer; }
export { Canvas, Image };
