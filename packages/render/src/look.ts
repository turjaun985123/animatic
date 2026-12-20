import { Canvas } from "skia-canvas";
import {
  applyMat, colorToCss, multiply, rectFromPoints,
  type FillGradientDef, type FrameLens, type FrameNode, type FrameState,
  type Mat3, type NodeFilterDef, type ShapeDef,
} from "@animatic/core";
import type { SkiaCtx } from "./skiaTypes.js";

export const BLEND_MAP: Record<string, string> = {
  normal: "source-over", multiply: "multiply", screen: "screen", overlay: "overlay",
  darken: "darken", lighten: "lighten", "color-dodge": "color-dodge", "color-burn": "color-burn",
  "hard-light": "hard-light", "soft-light": "soft-light", difference: "difference", exclusion: "exclusion",
  hue: "hue", saturation: "saturation", color: "color", luminosity: "luminosity", add: "lighter",
};

export function filterToCss(f: NodeFilterDef): string {
  const parts: string[] = [];
  if (f.blur !== undefined) parts.push(`blur(${f.blur}px)`);
  if (f.brightness !== undefined) parts.push(`brightness(${f.brightness})`);
  if (f.contrast !== undefined) parts.push(`contrast(${f.contrast})`);
  if (f.saturate !== undefined) parts.push(`saturate(${f.saturate})`);
  if (f.hueRotate !== undefined) parts.push(`hue-rotate(${f.hueRotate}deg)`);
  if (f.grayscale !== undefined) parts.push(`grayscale(${f.grayscale})`);
  if (f.sepia !== undefined) parts.push(`sepia(${f.sepia})`);
  if (f.dropShadow) {
    const s = f.dropShadow;
    parts.push(`drop-shadow(${s.x}px ${s.y}px ${s.blur}px ${s.color})`);
  }
  return parts.length ? parts.join(" ") : "none";
}

/** Apply node-level blend mode + CSS-style filter (called inside the node save/restore). */
export function applyNodeAppearance(ctx: SkiaCtx, node: FrameNode): void {
  if (node.blendMode && node.blendMode !== "normal") ctx.globalCompositeOperation = BLEND_MAP[node.blendMode] ?? "source-over";
  if (node.filter) ctx.filter = filterToCss(node.filter);
}

/** Clip the current context to a node-local mask; leaves the context in the scene-view transform. */
export function applyNodeMask(ctx: SkiaCtx, node: FrameNode, viewScaled: Mat3): void {
  const m = node.mask;
  if (!m) return;
  const combined = multiply(viewScaled, node.matrix);
  ctx.setTransform(combined[0], combined[1], combined[2], combined[3], combined[4], combined[5]);
  ctx.beginPath();
  if (m.kind === "rect") {
    const rx = Math.min(m.rx ?? 0, m.w / 2, m.h / 2);
    if (rx <= 0) ctx.rect(m.x, m.y, m.w, m.h);
    else {
      ctx.moveTo(m.x + rx, m.y);
      ctx.lineTo(m.x + m.w - rx, m.y);
      ctx.quadraticCurveTo(m.x + m.w, m.y, m.x + m.w, m.y + rx);
      ctx.lineTo(m.x + m.w, m.y + m.h - rx);
      ctx.quadraticCurveTo(m.x + m.w, m.y + m.h, m.x + m.w - rx, m.y + m.h);
      ctx.lineTo(m.x + rx, m.y + m.h);
      ctx.quadraticCurveTo(m.x, m.y + m.h, m.x, m.y + m.h - rx);
      ctx.lineTo(m.x, m.y + rx);
      ctx.quadraticCurveTo(m.x, m.y, m.x + rx, m.y);
      ctx.closePath();
    }
  } else if (m.kind === "ellipse") {
    ctx.ellipse(m.cx, m.cy, m.rx, m.ry, 0, 0, Math.PI * 2);
    ctx.closePath();
  } else {
    m.points.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.closePath();
  }
  ctx.clip();
  ctx.setTransform(viewScaled[0], viewScaled[1], viewScaled[2], viewScaled[3], viewScaled[4], viewScaled[5]);
}

function gradientFill(ctx: SkiaCtx, g: FillGradientDef, shape: ShapeDef, node: FrameNode): { addColorStop(off: number, color: string): void } {
  const pts = (shape as ShapeDef & { pointsWorld?: Array<{ x: number; y: number }> }).pointsWorld ?? [];
  const bb = rectFromPoints(pts);
  const m = node.matrix;
  const mapPt = (p: [number, number]) => applyMat(m, { x: p[0], y: p[1] });
  const sorted = [...g.stops].sort((a, b) => a.at - b.at);
  let grad: { addColorStop(off: number, color: string): void };
  if (g.kind === "radial") {
    const center = g.center ? mapPt(g.center) : { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 };
    const det = Math.abs(m[0] * m[3] - m[1] * m[2]);
    const scale = Math.sqrt(det) || 1;
    const radius = (g.radius ?? Math.max(bb.w, bb.h) / 2 / scale) * scale;
    grad = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, Math.max(0.5, radius));
  } else {
    const from = g.from ? mapPt(g.from) : { x: bb.x, y: bb.y };
    const to = g.to ? mapPt(g.to) : { x: bb.x + bb.w, y: bb.y + bb.h };
    grad = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
  }
  for (const s of sorted) grad.addColorStop(Math.max(0, Math.min(1, s.at)), colorToCss(s.color));
  return grad;
}

/** Shape fill (flat color or v3 gradient) honoring legacy opacity semantics. */
export function shapeFillStyle(ctx: SkiaCtx, shape: ShapeDef, node: FrameNode): string | unknown {
  if (shape.fillGradient) return gradientFill(ctx, shape.fillGradient, shape, node);
  return shape.fill ? colorToCss(shape.fill, node.opacity) : "none";
}

/** Screen-space background gradient honoring gradientAngle (default 90 = legacy vertical). */
export function backgroundGradient(ctx: SkiaCtx, outW: number, outH: number, bg: FrameState["background"]): { addColorStop(off: number, color: string): void } {
  const angle = bg.angle ?? 90;
  let grad: { addColorStop(off: number, color: string): void };
  if (Math.abs(((angle % 360) + 360) % 360 - 90) < 1e-6) {
    grad = ctx.createLinearGradient(0, 0, 0, outH);
  } else {
    const rad = (angle * Math.PI) / 180;
    const dx = Math.cos(rad), dy = Math.sin(rad);
    const half = (Math.abs(dx) * outW + Math.abs(dy) * outH) / 2;
    grad = ctx.createLinearGradient(outW / 2 - dx * half, outH / 2 - dy * half, outW / 2 + dx * half, outH / 2 + dy * half);
  }
  grad.addColorStop(0, colorToCss(bg.color));
  grad.addColorStop(1, colorToCss(bg.gradientTo!));
  return grad;
}

function rgba(color: { r: number; g: number; b: number; a?: number }, alpha: number): string {
  const v = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255);
  return `rgba(${v(color.r)},${v(color.g)},${v(color.b)},${Math.max(0, Math.min(1, (color.a ?? 1) * alpha)).toFixed(4)})`;
}

/** Draw v3 light nodes in screen space (camera-aware). */
export function drawLights(ctx: SkiaCtx, fs: FrameState, outW: number, outH: number): void {
  if (!fs.lights.length) return;
  const sx = outW / fs.width, sy = outH / fs.height;
  const zoomScreen = Math.hypot(fs.view[0], fs.view[1]) * (sx + sy) / 2;
  for (const light of fs.lights) {
    if (light.intensity <= 0.001) continue;
    const p = applyMat(fs.view, light.position);
    const x = p.x * sx, y = p.y * sy;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = light.mode;
    if (light.kind === "ambient") {
      ctx.globalAlpha = Math.min(1, light.intensity * 0.5);
      ctx.fillStyle = rgba(light.color, 1);
      ctx.fillRect(0, 0, outW, outH);
      ctx.restore();
      continue;
    }
    const R = Math.max(1, light.radius * zoomScreen);
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    const a = Math.min(1, light.intensity);
    const inner = Math.max(0, 1 - light.softness);
    g.addColorStop(0, rgba(light.color, a));
    if (inner > 0.001 && inner < 0.999) g.addColorStop(inner, rgba(light.color, a));
    g.addColorStop(1, rgba(light.color, 0));
    if (light.kind === "spot") {
      const half = Math.min(Math.PI, light.spread / 2);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, R, light.direction - half, light.direction + half);
      ctx.closePath();
      ctx.clip();
    }
    ctx.fillStyle = g;
    ctx.fillRect(x - R, y - R, R * 2, R * 2);
    ctx.restore();
  }
}

/** Apply v3 camera lens effects (DOF, bloom, vignette) to the rendered scene before overlays/grade. */
export function applyLensEffects(canvas: Canvas, outW: number, outH: number, lens: FrameLens): void {
  if (lens.dof <= 0.001 && lens.bloom <= 0.001 && lens.vignette <= 0.001) return;
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  if (lens.dof > 0.001) {
    const blurred = new Canvas(outW, outH);
    const bctx = blurred.getContext("2d") as unknown as SkiaCtx;
    bctx.filter = `blur(${lens.dof}px)`;
    bctx.drawImage(canvas, 0, 0, outW, outH);
    bctx.filter = "none";
    bctx.globalCompositeOperation = "destination-in";
    const g = bctx.createLinearGradient(0, 0, 0, outH);
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const v = i / steps;
      const alpha = Math.max(0, Math.min(1, (Math.abs(v - lens.focusY) - lens.focusRange) / 0.18));
      g.addColorStop(v, `rgba(0,0,0,${alpha.toFixed(4)})`);
    }
    bctx.fillStyle = g;
    bctx.fillRect(0, 0, outW, outH);
    bctx.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(blurred, 0, 0, outW, outH);
    ctx.restore();
  }
  if (lens.bloom > 0.001) {
    const glow = new Canvas(outW, outH);
    const gctx = glow.getContext("2d") as unknown as SkiaCtx;
    gctx.filter = `brightness(1.7) contrast(1.8) blur(${lens.bloomRadius}px)`;
    gctx.drawImage(canvas, 0, 0, outW, outH);
    gctx.filter = "none";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = Math.min(1, lens.bloom);
    ctx.drawImage(glow, 0, 0, outW, outH);
    ctx.restore();
  }
  if (lens.vignette > 0.001) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cx = outW / 2, cy = outH / 2;
    const rg = ctx.createRadialGradient(cx, cy, Math.min(outW, outH) * 0.42, cx, cy, Math.max(outW, outH) * 0.72);
    rg.addColorStop(0, "rgba(0,0,0,0)");
    rg.addColorStop(1, `rgba(0,0,0,${Math.min(1, lens.vignette).toFixed(3)})`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }
}
