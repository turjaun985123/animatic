import { applyMat, invert, multiply, type Mat3 } from "./mat.js";
import type { Vec2 } from "./vec.js";

export interface BoneSegment { name: string; from: Vec2; to: Vec2 }
/**
 * Automatic skin weights by distance falloff to bone segments
 * (gaussian falloff, normalized). Returns per-point weight rows aligned
 * with `bones` order.
 */
export function autoWeights(points: readonly Vec2[], bones: readonly BoneSegment[], sigma?: number): number[][] {
  const avgLen = bones.length ? bones.reduce((a, b) => a + Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y), 0) / bones.length : 50;
  const s = sigma ?? Math.max(8, avgLen * 0.85);
  return points.map((p) => {
    const ws = bones.map((b) => {
      const d = distToSegment(p, b.from, b.to);
      return Math.exp(-(d * d) / (2 * s * s));
    });
    const sum = ws.reduce((a, b) => a + b, 0) || 1;
    return ws.map((w) => w / sum);
  });
}
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  const cx = a.x + dx * t, cy = a.y + dy * t;
  return Math.hypot(p.x - cx, p.y - cy);
}
/** Linear blend skinning: each point = Σ w_i · (world_i · restInv_i) · restPoint. */
export function deformLBS(points: readonly Vec2[], restPoint: (p: Vec2) => Vec2, matrices: readonly Mat3[], weights: readonly (readonly number[])[]): Vec2[] {
  const skinMats = matrices.map((m) => m);
  void skinMats;
  return points.map((p, pi) => {
    const rest = restPoint(p);
    const ws = weights[pi] ?? [];
    let x = 0, y = 0;
    ws.forEach((w, bi) => {
      const m = matrices[bi];
      if (!m || w === 0) return;
      const d = applyMat(m, rest);
      x += d.x * w; y += d.y * w;
    });
    return { x, y };
  });
}
export interface FfdLattice { x0: number; y0: number; x1: number; y1: number; offsets: Array<[number, number]> }
function bernstein(u: number): [number, number, number] {
  const v = 1 - u;
  return [v * v, 2 * u * v, u * u];
}
/** Free-form deformation over a 3×3 lattice (quadratic Bernstein blend of offsets). */
export function deformFFD(points: readonly Vec2[], lattice: FfdLattice): Vec2[] {
  const { x0, y0, x1, y1, offsets } = lattice;
  const w = Math.max(1e-9, x1 - x0), h = Math.max(1e-9, y1 - y0);
  return points.map((p) => {
    const u = Math.max(0, Math.min(1, (p.x - x0) / w));
    const v = Math.max(0, Math.min(1, (p.y - y0) / h));
    const bu = bernstein(u), bv = bernstein(v);
    let ox = 0, oy = 0;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const off = offsets[j * 3 + i] ?? [0, 0];
      const weight = bu[i]! * bv[j]!;
      ox += off[0] * weight;
      oy += off[1] * weight;
    }
    return { x: p.x + ox, y: p.y + oy };
  });
}
export { invert, multiply };
