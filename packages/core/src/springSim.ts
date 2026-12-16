import type { Vec2 } from "./vec.js";
export interface SpringChainState { points: Vec2[]; prev: Vec2[]; t: number }
export const SPRING_SUBSTEP = 1 / 240;
/** One deterministic verlet step for a spring-bone chain. Pure given (state, targets, h). */
export function stepSpringChain(
  state: SpringChainState, targets: Vec2[], lengths: number[],
  opts: { stiffness: number; damping: number; gravity: number; iterations: number }, h: number,
): SpringChainState {
  const { points, prev } = state;
  const n = points.length;
  for (let i = 1; i < n; i++) {
    const p = points[i]!, pr = prev[i]!;
    const vx = (p.x - pr.x) * opts.damping, vy = (p.y - pr.y) * opts.damping;
    prev[i] = { x: p.x, y: p.y };
    points[i] = { x: p.x + vx, y: p.y + vy + opts.gravity * h * h };
  }
  const pull = Math.min(1, Math.max(0, opts.stiffness)) * 0.25;
  for (let iter = 0; iter < opts.iterations; iter++) {
    points[0] = { ...targets[0]! };
    for (let i = 1; i < n; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-9;
      const diff = (d - lengths[i - 1]!) / d;
      if (i === 1) { points[i] = { x: b.x - dx * diff, y: b.y - dy * diff }; }
      else {
        points[i - 1] = { x: a.x + dx * diff * 0.5, y: a.y + dy * diff * 0.5 };
        points[i] = { x: b.x - dx * diff * 0.5, y: b.y - dy * diff * 0.5 };
      }
      if (iter === opts.iterations - 1 && pull > 0) {
        const tg = targets[i]!;
        const cur = points[i]!;
        points[i] = { x: cur.x + (tg.x - cur.x) * pull, y: cur.y + (tg.y - cur.y) * pull };
      }
    }
  }
  return { points, prev, t: state.t + h };
}
export function initSpringChain(anchor: Vec2, boneTips: Vec2[]): SpringChainState {
  const pts = [{ ...anchor }, ...boneTips.map((p) => ({ ...p }))];
  return { points: pts, prev: pts.map((p) => ({ ...p })), t: 0 };
}
export function cloneChain(s: SpringChainState): SpringChainState {
  return { points: s.points.map((p) => ({ ...p })), prev: s.prev.map((p) => ({ ...p })), t: s.t };
}
