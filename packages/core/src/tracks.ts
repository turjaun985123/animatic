import { evaluateEasing, type EasingSpec } from "./easing.js";
import { parseColor, lerpColor, type ColorLike } from "./color.js";
import type { Vec2 } from "./vec.js";

export type TrackKind = "scalar" | "vec2" | "color" | "discrete";
export type LoopMode = "once" | "loop" | "pingpong";
export type TrackValue = number | Vec2 | ColorLike | string | boolean;
export interface Keyframe<V extends TrackValue = TrackValue> {
  t: number; v: V; ease?: EasingSpec; hold?: boolean;
}
export interface Track<V extends TrackValue = TrackValue> {
  target: string; kind: TrackKind; keys: Keyframe<V>[];
  loop?: LoopMode; timeScale?: number; offset?: number; weight?: number;
  blend?: "override" | "additive";
  clipId?: string;
}
export function sortKeys<V extends TrackValue>(keys: Keyframe<V>[]): Keyframe<V>[] { return [...keys].sort((a, b) => a.t - b.t); }
export function trackDuration<V extends TrackValue>(track: Track<V>): number {
  if (track.keys.length === 0) return 0;
  return Math.max(...track.keys.map((k) => k.t)) - Math.min(...track.keys.map((k) => k.t));
}
function remapTime(track: Track, t: number): number {
  let lt = (t - (track.offset ?? 0)) * (track.timeScale ?? 1);
  const keys = track.keys; if (keys.length === 0) return lt;
  const first = keys[0]!.t, last = keys[keys.length - 1]!.t, dur = last - first;
  const mode = track.loop ?? "once";
  if (dur <= 0 || mode === "once") return Math.min(last, Math.max(first, lt));
  if (mode === "loop") { let w = (lt - first) % dur; if (w < 0) w += dur; return first + w; }
  // pingpong
  let cycle = (lt - first) % (2 * dur); if (cycle < 0) cycle += 2 * dur;
  return cycle <= dur ? first + cycle : first + (2 * dur - cycle);
}
export function interpolateValue(kind: TrackKind, a: TrackValue, b: TrackValue, u: number): TrackValue {
  if (kind === "scalar") return (a as number) + (b as number - (a as number)) * u;
  if (kind === "vec2") { const x = a as Vec2, y = b as Vec2; return { x: x.x + (y.x - x.x) * u, y: x.y + (y.y - x.y) * u }; }
  if (kind === "color") return lerpColor(a as ColorLike, b as ColorLike, u);
  return a;
}
export function evaluateTrack<V extends TrackValue>(track: Track<V>, t: number): V | undefined {
  const keys = track.keys; if (keys.length === 0) return undefined;
  const sorted = track.keys.length > 1 && keys.some((k, i) => i > 0 && k.t < keys[i - 1]!.t) ? sortKeys(keys) : keys;
  const lt = remapTime(track as Track, t);
  if (lt <= sorted[0]!.t) return sorted[0]!.v;
  const lastK = sorted[sorted.length - 1]!;
  if (lt >= lastK.t) return lastK.v;
  // binary search first key with t >= lt
  let lo = 1, hi = sorted.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]!.t < lt) lo = mid + 1; else hi = mid; }
  const b = sorted[lo]!, a = sorted[lo - 1]!;
  if (a.hold || track.kind === "discrete") return a.v;
  const dt = b.t - a.t;
  const u = evaluateEasing(a.ease, dt > 0 ? (lt - a.t) / dt : 1, dt);
  return interpolateValue(track.kind, a.v, b.v, u) as V;
}
// --- constructors ---
export const scalarTrack = (target: string, keys: Keyframe<number>[], extra: Partial<Track<number>> = {}): Track<number> => ({ target, kind: "scalar", keys: sortKeys(keys), ...extra });
export const vecTrack = (target: string, keys: Keyframe<Vec2>[], extra: Partial<Track<Vec2>> = {}): Track<Vec2> => ({ target, kind: "vec2", keys: sortKeys(keys), ...extra });
export const discreteTrack = (target: string, keys: Keyframe<string | boolean>[], extra: Partial<Track<string | boolean>> = {}): Track<string | boolean> => ({ target, kind: "discrete", keys: sortKeys(keys), ...extra });
export const colorTrack = (target: string, keys: Keyframe<ColorLike>[], extra: Partial<Track<ColorLike>> = {}): Track<ColorLike> => ({ target, kind: "color", keys: sortKeys(keys), ...extra });
/** Sample a scalar function into keys at a fixed rate (linear interp). */
export function bakeScalarTrack(target: string, fn: (t: number) => number, t0: number, t1: number, fps = 30, extra: Partial<Track<number>> = {}): Track<number> {
  const keys: Keyframe<number>[] = [];
  const n = Math.max(1, Math.round((t1 - t0) * fps));
  for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n; keys.push({ t, v: fn(t) }); }
  return scalarTrack(target, keys, extra);
}
export function parseColorValue(v: TrackValue): ReturnType<typeof parseColor> { return parseColor(v as ColorLike); }
