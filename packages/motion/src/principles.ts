import { evaluateTrack, scalarTrack, springStep, type Track } from "@animatic/core";
import type { MotionOutput } from "./types.js";

/** Exaggeration: scale rotation offsets (factor 0..2; 1 = unchanged). */
export function exaggerate(output: MotionOutput, factor: number): MotionOutput {
  const tracks = output.tracks.map((tr) => {
    if (tr.target.endsWith(".rot") && tr.kind === "scalar") {
      return scalarTrack(tr.target, (tr.keys as Array<{ t: number; v: number; ease?: never }>).map((k) => ({ t: k.t, v: k.v * factor })), { blend: tr.blend, loop: tr.loop, offset: tr.offset, timeScale: tr.timeScale, weight: tr.weight }) as unknown as Track;
    }
    return tr;
  });
  return { ...output, tracks };
}
/** Volume-preserving squash & stretch from existing scaleY keys (or a synthetic pulse). */
export function applySquashStretch(output: MotionOutput, strength = 1): MotionOutput {
  const tracks: Track[] = [];
  const haveScaleX = new Set(output.tracks.map((t) => t.target).filter((s) => s.endsWith(".scaleY")).map((s) => s.replace(/\.scaleY$/, "")));
  for (const tr of output.tracks) {
    if (tr.target.endsWith(".scaleY") && tr.kind === "scalar") {
      const base = tr.target.replace(/\.scaleY$/, "");
      if (!haveScaleX.has(base)) {
        const sx = scalarTrack(`${base}.scaleX`, (tr.keys as Array<{ t: number; v: number }>).map((k) => ({ t: k.t, v: 1 / Math.sqrt(Math.max(0.2, 1 + (k.v - 1) * strength)) })), { blend: tr.blend } as never);
        tracks.push(sx as unknown as Track);
      }
      tracks.push(tr);
    } else tracks.push(tr);
  }
  return { ...output, tracks };
}
/** Follow-through: spring-lag rotation tracks so limbs settle after the body moves. */
export function applyFollowThrough(output: MotionOutput, opts: { omega?: number; fps?: number } = {}): MotionOutput {
  const omega = opts.omega ?? 14;
  const fps = opts.fps ?? 30;
  const tracks = output.tracks.map((tr) => {
    if (!tr.target.endsWith(".rot") || tr.kind !== "scalar") return tr;
    const dt = 1 / fps;
    const keys: Array<{ t: number; v: number }> = [];
    let y = evaluateTrack(tr as never, 0) as number ?? 0;
    const n = Math.max(1, Math.round(output.duration * fps));
    for (let i = 0; i <= n; i++) {
      const t = (i * dt);
      const x = (evaluateTrack(tr as never, t) as number) ?? y;
      const step = springStep(dt, { frequency: omega / (2 * Math.PI), dampingRatio: 0.45 });
      y = y + (x - y) * Math.min(1, Math.max(0, step));
      keys.push({ t, v: y });
    }
    return scalarTrack(tr.target, keys, { blend: tr.blend } as never) as unknown as Track;
  });
  return { ...output, tracks };
}
/** Insert an anticipation dip before the fastest root.y / rotation movement. */
export function addAnticipation(output: MotionOutput, opts: { channelSuffix?: string; amount?: number; lead?: number } = {}): MotionOutput {
  const suffix = opts.channelSuffix ?? ".y";
  const amount = opts.amount ?? 6;
  const lead = opts.lead ?? 0.12;
  const tracks = output.tracks.map((tr) => {
    if (!tr.target.endsWith(suffix) || tr.kind !== "scalar") return tr;
    const keys = [...(tr.keys as Array<{ t: number; v: number; ease?: unknown; hold?: boolean }>)].sort((a, b) => a.t - b.t);
    let bestI = -1, bestV = 0;
    for (let i = 1; i < keys.length; i++) { const v = Math.abs(keys[i]!.v - keys[i - 1]!.v); if (v > bestV) { bestV = v; bestI = i; } }
    if (bestI < 1) return tr;
    const peak = keys[bestI]!;
    const dir = Math.sign(peak.v - keys[bestI - 1]!.v) || 1;
    keys.splice(bestI, 0, { t: Math.max(0, peak.t - lead), v: keys[bestI - 1]!.v - dir * amount });
    return scalarTrack(tr.target, keys as never) as unknown as Track;
  });
  return { ...output, tracks };
}
export interface PrincipleOptions { exaggeration?: number; squash?: boolean; followThrough?: boolean; anticipation?: boolean; omega?: number; fps?: number }
export function applyPrinciples(output: MotionOutput, opts: PrincipleOptions = {}): MotionOutput {
  let out = output;
  if (opts.anticipation) out = addAnticipation(out);
  if (opts.exaggeration !== undefined && opts.exaggeration !== 1) out = exaggerate(out, opts.exaggeration);
  if (opts.followThrough) out = applyFollowThrough(out, { omega: opts.omega, fps: opts.fps });
  if (opts.squash) out = applySquashStretch(out);
  return out;
}
