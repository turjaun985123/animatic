import type { Vec2 } from "./vec.js";
// Affine 2D matrix [a,b,c,d,e,f]: x' = a*x + c*y + e ; y' = b*x + d*y + f
export type Mat3 = [number, number, number, number, number, number];
export const identity = (): Mat3 => [1, 0, 0, 1, 0, 0];
export function multiply(m: Mat3, n: Mat3): Mat3 {
  const [a1, b1, c1, d1, e1, f1] = m, [a2, b2, c2, d2, e2, f2] = n;
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1];
}
export const applyMat = (m: Mat3, p: Vec2): Vec2 => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f] = m; const det = a * d - b * c;
  if (Math.abs(det) < 1e-14) return identity();
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return [ia, ib, ic, id, -(ia * e + ic * f), -(ib * e + id * f)];
}
export const translation = (x: number, y: number): Mat3 => [1, 0, 0, 1, x, y];
export const rotationM = (r: number): Mat3 => { const c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
export const scalingM = (x: number, y: number): Mat3 => [x, 0, 0, y, 0, 0];
export const skewM = (kx: number, ky: number): Mat3 => [1, ky, kx, 1, 0, 0];

export interface Transform {
  x: number; y: number; rot: number; scaleX: number; scaleY: number;
  skewX: number; skewY: number; pivotX: number; pivotY: number;
}
export const defaultTransform = (): Transform => ({ x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, pivotX: 0, pivotY: 0 });
export function normalizeTransform(t: Partial<Transform> | undefined): Transform { return { ...defaultTransform(), ...(t ?? {}) }; }
/** T(pos) * R * Skew * S * T(-pivot) */
export function transformToMat(t: Transform): Mat3 {
  let m = translation(t.x, t.y);
  m = multiply(m, rotationM(t.rot));
  if (t.skewX || t.skewY) m = multiply(m, skewM(Math.tan(t.skewX), Math.tan(t.skewY)));
  m = multiply(m, scalingM(t.scaleX, t.scaleY));
  if (t.pivotX || t.pivotY) m = multiply(m, translation(-t.pivotX, -t.pivotY));
  return m;
}
export function decompose(m: Mat3): { x: number; y: number; rot: number; scaleX: number; scaleY: number } {
  const scaleX = Math.hypot(m[0], m[1]);
  const rot = Math.atan2(m[1], m[0]);
  const scaleY = scaleX > 1e-12 ? (m[0] * m[3] - m[1] * m[2]) / scaleX : Math.hypot(m[2], m[3]);
  return { x: m[4], y: m[5], rot, scaleX, scaleY };
}
export interface Rect { x: number; y: number; w: number; h: number }
export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export function rectUnion(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
export function rectFromPoints(pts: readonly Vec2[]): Rect {
  if (pts.length === 0) return rect(0, 0, 0, 0);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
