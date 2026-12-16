import { clampNum, evaluateTrack, scalarTrack, type Track } from "@animatic/core";
import type { MotionOutput } from "./types.js";

/** Pure track-editing operations (retime/mirror/crop/reverse/amplify/loopify/merge). */
function cloneTracks(tracks: Track[]): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown; ease?: unknown; hold?: boolean }>).map((k) => ({ ...k })) } as unknown as Track));
}
export function retimeTracks(tracks: Track[], factor: number, opts: { from?: number } = {}): Track[] {
  const from = opts.from ?? 0;
  return tracks.map((tr) => ({
    ...tr,
    keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: from + (k.t - from) * factor })),
  } as unknown as Track));
}
export function mirrorTracks(tracks: Track[], opts: { centerX?: number } = {}): Track[] {
  const cx = opts.centerX ?? 0;
  return tracks.map((tr) => {
    const isRootX = tr.target.endsWith(".root.x");
    const isRot = tr.target.endsWith(".rot");
    if (!isRootX && !isRot) return tr;
    return {
      ...tr,
      keys: (tr.keys as Array<{ t: number; v: number }>).map((k) => ({ ...k, v: isRootX ? 2 * cx - k.v : -k.v })),
    } as unknown as Track;
  });
}
export function cropTracks(tracks: Track[], start: number, end: number, fps = 30): Track[] {
  const out: Track[] = [];
  for (const tr of tracks) {
    const keys: Array<{ t: number; v: unknown }> = [];
    const times = new Set<number>([start, end]);
    for (const k of tr.keys as Array<{ t: number }>) if (k.t >= start && k.t <= end) times.add(k.t);
    void fps;
    const sorted = [...times].sort((a, b) => a - b);
    for (const t of sorted) {
      const v = evaluateTrack(tr as never, t);
      if (v !== undefined) keys.push({ t: t - start, v });
    }
    if (keys.length) out.push({ ...tr, keys } as unknown as Track);
  }
  return out;
}
export function reverseTracks(tracks: Track[], duration: number): Track[] {
  return tracks.map((tr) => ({
    ...tr,
    keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: duration - k.t, ease: undefined })).sort((a, b) => a.t - b.t),
  } as unknown as Track));
}
export function amplifyTracks(tracks: Track[], factor: number, opts: { bones?: string[]; channels?: string[] } = {}): Track[] {
  return tracks.map((tr) => {
    const matches = (opts.bones ?? []).some((b) => tr.target.includes(`.${b}.`)) || (opts.channels ?? []).some((c) => tr.target.endsWith(`.${c}`));
    const all = !opts.bones && !opts.channels;
    if (!all && !matches) return tr;
    if (tr.kind !== "scalar") return tr;
    return { ...tr, keys: (tr.keys as Array<{ t: number; v: number }>).map((k) => ({ ...k, v: k.v * factor })) } as unknown as Track;
  });
}
/** Sample numeric channel values of a track set at time t (for distance computations). */
export function sampleNumericChannels(tracks: Track[], t: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const tr of tracks) {
    if (tr.kind !== "scalar") continue;
    const v = evaluateTrack(tr as never, t);
    if (typeof v === "number") out.set(tr.target, v);
  }
  return out;
}
export function channelDistance(a: Map<string, number>, b: Map<string, number>): number {
  let sum = 0, n = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const d = (a.get(k) ?? 0) - (b.get(k) ?? 0);
    sum += d * d; n++;
  }
  return n ? Math.sqrt(sum / n) : 0;
}
/** Find the best loop point (pose closest to t=0) and blend the tail back to the start pose. */
export function loopifyTracks(tracks: Track[], duration: number, opts: { searchFrom?: number; blend?: number; fps?: number } = {}): { tracks: Track[]; duration: number; loopPoint: number } {
  const fps = opts.fps ?? 30;
  const blend = opts.blend ?? 0.15;
  const startPose = sampleNumericChannels(tracks, 0);
  let bestT = duration, bestD = Infinity;
  const from = opts.searchFrom ?? duration * 0.5;
  for (let t = from; t <= duration; t += 1 / fps) {
    const d = channelDistance(sampleNumericChannels(tracks, t), startPose);
    if (d < bestD) { bestD = d; bestT = t; }
  }
  const cropped = cropTracks(tracks, 0, bestT + blend, fps);
  // overwrite the blend tail with interpolation toward the start pose values
  const out = cropped.map((tr) => {
    if (tr.kind !== "scalar") return tr;
    const startV = startPose.get(tr.target) ?? 0;
    const keys = (tr.keys as Array<{ t: number; v: number }>).map((k) => {
      if (k.t <= bestT) return k;
      const u = clampNum((k.t - bestT) / Math.max(1e-6, blend), 0, 1);
      return { ...k, v: k.v * (1 - u) + startV * u };
    });
    return { ...tr, keys } as unknown as Track;
  });
  const totalDur = bestT + blend;
  for (const tr of out) tr.loop = "loop";
  return { tracks: out, duration: totalDur, loopPoint: bestT };
}
/** Additive layer merge: sample both sets at fps and sum matching scalar channels. */
export function mergeLayers(base: Track[], additive: Track[], opts: { duration: number; weight?: number; fps?: number } = { duration: 1 }): Track[] {
  const fps = opts.fps ?? 30;
  const weight = opts.weight ?? 1;
  const dur = opts.duration;
  const n = Math.max(1, Math.round(dur * fps));
  const targets = new Set<string>([
    ...base.filter((t) => t.kind === "scalar").map((t) => t.target),
    ...additive.filter((t) => t.kind === "scalar").map((t) => t.target),
  ]);
  const out: Track[] = [];
  const baseBy = new Map(base.map((t) => [t.target, t]));
  const addBy = new Map(additive.map((t) => [t.target, t]));
  for (const target of targets) {
    const keys: Array<{ t: number; v: number }> = [];
    const bt = baseBy.get(target), at = addBy.get(target);
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * dur;
      const bv = bt ? (evaluateTrack(bt as never, t) as number) ?? 0 : 0;
      const av = at ? (evaluateTrack(at as never, t) as number) ?? 0 : 0;
      keys.push({ t, v: bv + av * weight });
    }
    out.push(scalarTrack(target, keys) as unknown as Track);
  }
  // discrete tracks pass through from base (additive discrete would conflict)
  for (const tr of base) if (tr.kind === "discrete") out.push(tr);
  return out;
}
export function tracksDuration(tracks: Track[]): number {
  let end = 0;
  for (const tr of tracks) for (const k of tr.keys as Array<{ t: number }>) end = Math.max(end, k.t);
  return end;
}
export type { MotionOutput };
export { cloneTracks };
