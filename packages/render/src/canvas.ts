import { Canvas, Image } from "skia-canvas";
import { colorToCss, type FrameState, type FrameNode, type Mat3 } from "@animatic/core";
import { ribbonOutline, roughenPolyline } from "@animatic/craft";

import type { SkiaCtx } from "./skiaTypes.js";
import { pathFromPoints } from "./drawHelpers.js";
import { drawCharacter } from "./characterDraw.js";
import { applyGradeGrain, GRADE_PRESETS } from "./postfx.js";
import { applyLensEffects, applyNodeAppearance, applyNodeMask, backgroundGradient, drawLights, shapeFillStyle } from "./look.js";
import {
  applyCraftTexture, craftInk, craftWidth, getCraftLineStyle, hasCraftLineEffect,
  resolveCraftLineStyle, setCraftLineStyle,
} from "./craft.js";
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
export interface RenderCanvasOptions { width?: number; height?: number; guides?: boolean; grade?: string; grain?: number; frameIndex?: number; lineBoil?: number; transparentBg?: boolean; /** Caller will composite the craft texture after deferred grade/grain (motion-blur path). */ skipCraftTexture?: boolean }
let boilCtx = { amount: 0, frame: 0 };
function boilOffset(i: number): { x: number; y: number } {
  if (boilCtx.amount <= 0) return { x: 0, y: 0 };
  const h1 = Math.abs(Math.sin((boilCtx.frame * 131 + i * 17 + 1) * 12.9898) * 43758.5453) % 1;
  const h2 = Math.abs(Math.sin((boilCtx.frame * 57 + i * 29 + 7) * 78.233) * 43758.5453) % 1;
  return { x: (h1 - 0.5) * 2 * boilCtx.amount, y: (h2 - 0.5) * 2 * boilCtx.amount };
}
export function renderFrameToCanvas(fs: FrameState, opts: RenderCanvasOptions = {}): Canvas {
  const outW = opts.width ?? fs.width;
  const outH = opts.height ?? fs.height;
  const canvas = new Canvas(outW, outH);
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  boilCtx = { amount: opts.lineBoil ?? 0, frame: opts.frameIndex ?? Math.round(fs.t * fs.fps) };
  // background (skipped entirely for transparent alpha output)
  if (!opts.transparentBg) {
    if (fs.background.gradientTo) ctx.fillStyle = backgroundGradient(ctx, outW, outH, fs.background);
    else ctx.fillStyle = colorToCss(fs.background.color);
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.save();
  // output scale * view
  const sx = outW / fs.width, sy = outH / fs.height;
  const v = fs.view;
  const viewScaled: Mat3 = [v[0] * sx, v[1] * sy, v[2] * sx, v[3] * sy, v[4] * sx, v[5] * sy];
  ctx.setTransform(viewScaled[0], viewScaled[1], viewScaled[2], viewScaled[3], viewScaled[4], viewScaled[5]);
  const prevLineStyle = setCraftLineStyle(resolveCraftLineStyle(fs.style));
  try {
  for (const node of fs.nodes) {
    if (!node.visible) continue;
    ctx.save();
    ctx.globalAlpha = node.opacity;
    applyNodeAppearance(ctx, node);
    if (node.mask) applyNodeMask(ctx, node, viewScaled);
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
      ctx.font = `${node.weight ?? "normal"} ${node.fontSize ?? 24}px ${node.fontFamily ?? "sans-serif"}`;
      ctx.fillStyle = colorToCss(node.fill ?? "#000000");
      ctx.textBaseline = "alphabetic";
      if (node.textPath && node.textPath.length > 1) {
        // text on path: lay glyphs along the world-space polyline
        const path = node.textPath;
        const segs: Array<{ x: number; y: number; len: number; ang: number }> = [];
        let totalLen = 0;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1]!, b = path[i]!;
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          segs.push({ x: a.x, y: a.y, len, ang: Math.atan2(b.y - a.y, b.x - a.x) });
          totalLen += len;
        }
        const chars = [...node.text];
        const widths = chars.map((c) => { try { return ctx.measureText(c).width; } catch { return (node.fontSize ?? 24) * 0.6; } });
        const textLen = widths.reduce((a, b) => a + b, 0);
        let cursor = node.align === "center" ? Math.max(0, (totalLen - textLen) / 2) : node.align === "right" ? Math.max(0, totalLen - textLen) : 0;
        ctx.textAlign = "left";
        for (let ci = 0; ci < chars.length; ci++) {
          const cw = widths[ci]!;
          const mid = cursor + cw / 2;
          let acc = 0;
          let placed = false;
          for (const seg of segs) {
            if (mid <= acc + seg.len || seg === segs[segs.length - 1]) {
              const u = seg.len > 0 ? (mid - acc) / seg.len : 0;
              const px = seg.x + Math.cos(seg.ang) * seg.len * u;
              const py = seg.y + Math.sin(seg.ang) * seg.len * u;
              ctx.save();
              ctx.translate(px, py);
              ctx.rotate(seg.ang);
              ctx.fillText(chars[ci]!, -cw / 2, 0);
              ctx.restore();
              placed = true;
              break;
            }
            acc += seg.len;
          }
          void placed;
          cursor += cw;
        }
      } else {
        ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(d.scaleX || 1, d.scaleY || 1);
        ctx.textAlign = (node.align as "left" | "center" | "right") ?? "left";
        ctx.fillText(node.text, 0, 0);
      }
    } else if (node.type === "character" && node.character) {
      drawCharacter(ctx, node, `${node.id}.jaw` in fs.channels);
    }
    if (node.type === "particles" && node.particles) {
      for (const pt of node.particles) {
        if (pt.alpha <= 0.01) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha * node.opacity));
        ctx.fillStyle = pt.color;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        if (pt.shape === "rect") {
          ctx.fillRect(-pt.size, -pt.size * 0.45, pt.size * 2, pt.size * 0.9);
        } else if (pt.shape === "star") {
          const starPts: Array<{ x: number; y: number }> = [];
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
            const rr = k % 2 === 0 ? pt.size * 1.6 : pt.size * 0.7;
            starPts.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr });
          }
          pathFromPoints(ctx, starPts, true);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(0.2, pt.size), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }
  } finally {
    setCraftLineStyle(prevLineStyle);
  }
  ctx.restore();
  // v3 lighting + camera lens effects (screen space, before overlays/grade)
  drawLights(ctx, fs, outW, outH);
  applyLensEffects(canvas, outW, outH, fs.lens);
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
  // v4 craft texture overlay: after grade/grain, before screen-space captions
  if (!opts.skipCraftTexture) applyCraftTexture(canvas, outW, outH, fs.style, { transparentBg: opts.transparentBg });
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
      // Center-aligned screen-space text is a caption and gets a dark backing plate;
      // left/right-aligned screen-space text (titles, credits) stays unplated.
      if ((node.align ?? "center") === "center") {
        const w = ctx.measureText(node.text).width;
        const bx = ctx.textAlign === "center" ? tx - w / 2 : ctx.textAlign === "right" ? tx - w : tx;
        ctx.fillStyle = "rgba(0,0,0,0.55)";
        ctx.fillRect(bx - 18 * scaleX, ty - fontPx - 10 * scaleY, w + 36 * scaleX, fontPx + 24 * scaleY);
      }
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
  const pts = shape.pointsWorld.map((p2, i) => {
    const o = boilOffset(i);
    return o.x === 0 && o.y === 0 ? p2 : { x: p2.x + o.x, y: p2.y + o.y };
  });
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const closed = shape.kind === "polygon" || shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "path";
  const craft = getCraftLineStyle();
  const polished = hasCraftLineEffect(craft);
  // Fill always uses the unpolished geometry.
  pathFromPoints(ctx, pts, closed);
  if ((shape.fill || shape.fillGradient) && closed) { ctx.fillStyle = shapeFillStyle(ctx, shape, node); ctx.fill(); }
  const strokeColor = shape.stroke ?? (shape.kind === "polyline" || shape.kind === "line" ? shape.fill : undefined);
  if (!strokeColor) return;
  if (!polished) {
    ctx.strokeStyle = colorToCss(strokeColor, node.opacity);
    ctx.lineWidth = shape.strokeWidth ?? 3;
    ctx.stroke();
    return;
  }
  const style = craft!;
  const baseWidth = shape.strokeWidth ?? 3;
  const width = craftWidth(baseWidth);
  const cssColor = colorToCss(craftInk(strokeColor), node.opacity);
  let strokePts = style.roughness > 0 ? roughenPolyline(pts, style, closed) : pts;
  if (style.taper > 0 && !closed) {
    const ribbon = ribbonOutline(strokePts, width, style.taper);
    if (ribbon.length >= 3) {
      pathFromPoints(ctx, ribbon, true);
      ctx.fillStyle = cssColor;
      ctx.fill();
      return;
    }
  }
  if (style.roughness > 0) {
    pathFromPoints(ctx, strokePts, closed);
  } else {
    strokePts = pts;
    pathFromPoints(ctx, strokePts, closed);
  }
  ctx.strokeStyle = cssColor;
  ctx.lineWidth = width;
  ctx.stroke();
}
export { applyCraftTexture };
export function canvasToPng(canvas: Canvas): Buffer { return canvas.toBufferSync("png") as Buffer; }
/** Decode an image file/buffer to raw RGBA pixels (for auto-rig ingest). */
export async function decodeImageToPixels(src: Buffer | string): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const img = new Image() as unknown as { src: string | Buffer; width: number; height: number };
  img.src = src;
  const w = Math.max(1, Math.round(img.width));
  const h = Math.max(1, Math.round(img.height));
  const canvas = new Canvas(w, h);
  const ctx = canvas.getContext("2d") as unknown as { drawImage(img: unknown, x: number, y: number): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } };
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: new Uint8ClampedArray(id.data) };
}
export function canvasToRaw(canvas: Canvas): Buffer { return canvas.toBufferSync("raw") as Buffer; }
export { Canvas, Image };
