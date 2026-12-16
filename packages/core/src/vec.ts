export interface Vec2 { x: number; y: number }
export const v2 = (x = 0, y = 0): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const div = (a: Vec2, s: number): Vec2 => ({ x: a.x / s, y: a.y / s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const len2 = (a: Vec2): number => a.x * a.x + a.y * a.y;
export const norm = (a: Vec2): Vec2 => { const l = len(a); return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 1, y: 0 }; };
export const lerpV = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const rotV = (a: Vec2, rad: number): Vec2 => { const c = Math.cos(rad), s = Math.sin(rad); return { x: a.x * c - a.y * s, y: a.x * s + a.y * c }; };
export const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });
export const clampNum = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => { const t = clampNum((x - a) / (b - a || 1), 0, 1); return t * t * (3 - 2 * t); };
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const deg = (d: number): number => d * DEG;
export const rad2deg = (r: number): number => r * RAD;
/** Wrap angle to (-PI, PI]. */
export function wrapAngle(a: number): number { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; }
/** Shortest-arc interpolation between angles (radians). */
export function lerpAngle(a: number, b: number, t: number): number { return a + wrapAngle(b - a) * t; }
export function angleOf(a: Vec2): number { return Math.atan2(a.y, a.x); }
export function fromAngle(a: number, length = 1): Vec2 { return { x: Math.cos(a) * length, y: Math.sin(a) * length }; }
