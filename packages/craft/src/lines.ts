import { LineStyleSchema, type LineStyle } from "./schemas.js";
import { clamp01, hashUnit } from "./noise.js";

export interface CraftPoint { x: number; y: number }

/** Open-path taper profile: 1 in the middle, 1 - 0.98*taper at both ends. */
export function taperFactor(u: number, taper: number): number {
  const t = clamp01(u);
  return 1 - 0.98 * clamp01(taper) * Math.pow(Math.abs(2 * t - 1), 1.5);
}

export function polylineLength(points: ReadonlyArray<CraftPoint>): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return len;
}

/**
 * Deterministically roughen a polyline for hand-drawn line polish.
 * Vertices and open endpoints stay anchored; each edge is subdivided and its
 * interior samples are displaced along the edge normal with smooth falloff.
 */
export function roughenPolyline(points: ReadonlyArray<CraftPoint>, style: Partial<LineStyle> = {}, closed = false): CraftPoint[] {
  const s = LineStyleSchema.parse(style);
  if (s.roughness <= 0 || points.length < 2) return points.map((p) => ({ x: p.x, y: p.y }));
  const out: CraftPoint[] = [];
  const segments = closed ? points.length : points.length - 1;
  for (let i = 0; i < segments; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    out.push({ x: a.x, y: a.y });
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const steps = Math.max(2, Math.ceil(len / 16));
    const nx = -dy / len, ny = dx / len;
    for (let j = 1; j < steps; j++) {
      const u = j / steps;
      const amp = s.roughness * hashUnit(i * 131 + j * 17, s.seed, 7) * Math.sin(Math.PI * u);
      out.push({ x: a.x + dx * u + nx * amp, y: a.y + dy * u + ny * amp });
    }
  }
  if (!closed) out.push({ x: points[points.length - 1]!.x, y: points[points.length - 1]!.y });
  return out;
}

/**
 * Build a variable-width ribbon polygon around an open polyline. Used to
 * render tapered brush/ink strokes as a fill so the width changes smoothly.
 */
export function ribbonOutline(points: ReadonlyArray<CraftPoint>, baseWidth: number, taper: number): CraftPoint[] {
  if (points.length < 2 || baseWidth <= 0) return [];
  const left: CraftPoint[] = [];
  const right: CraftPoint[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(n - 1, i + 1)]!;
    let tx = next.x - prev.x, ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-9) { tx /= tl; ty /= tl; } else { tx = 1; ty = 0; }
    const nx = -ty, ny = tx;
    const half = Math.max(0.05, (baseWidth * taperFactor(i / (n - 1), taper)) / 2);
    left.push({ x: p.x + nx * half, y: p.y + ny * half });
    right.push({ x: p.x - nx * half, y: p.y - ny * half });
  }
  right.reverse();
  return [...left, ...right];
}
