/** Shared skeleton for the front and profile views: proportions, joints and two-bone IK. */
const rad = (d) => (d * Math.PI) / 180;

export function proportions(c, r) {
  const tall = c.build === "tall", torso = r * (tall ? 1.45 : 1.05), leg = r * (tall ? 1.7 : 0.9);
  const top = r * 0.98, hip = top + torso;
  return { torso, leg, top, hip, foot: hip + leg };
}
/** Joints from two angles measured from straight down; dir mirrors x. */
export function chain(root, a, b, l1, l2, dir = 1) {
  const mid = [root[0] + dir * Math.sin(a) * l1, root[1] + Math.cos(a) * l1];
  return { root, mid, end: [mid[0] + dir * Math.sin(a + b) * l2, mid[1] + Math.cos(a + b) * l2] };
}
/** Two-bone IK. A target out of reach gives a straight limb pointing at it. bend (1 or -1) picks the joint side. */
export function solveIK(root, target, l1, l2, bend = 1) {
  const dx = target[0] - root[0], dy = target[1] - root[1];
  const d = Math.min(l1 + l2 - 1e-6, Math.max(Math.abs(l1 - l2) + 1e-6, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx), at = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
  const a = base + bend * at;
  const mid = [root[0] + Math.cos(a) * l1, root[1] + Math.sin(a) * l1];
  return { root, mid, end: [root[0] + Math.cos(base) * d, root[1] + Math.sin(base) * d] };
}
/** Move a posed limb's end toward a target by weight 0..1. */
export function reachFor(limb, reach, l1, l2, bend) {
  if (!reach || !(reach.weight > 0)) return limb;
  const k = Math.min(1, reach.weight);
  const target = [limb.end[0] + (reach.x - limb.end[0]) * k, limb.end[1] + (reach.y - limb.end[1]) * k];
  return solveIK(limb.root, target, l1, l2, bend);
}
export const degrees = (pair) => pair.map(rad);
