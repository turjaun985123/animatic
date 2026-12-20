import { evaluateTrack, scalarTrack, type SceneDocument, type Track } from "@animatic/core";
import { OverlapOptionsSchema, type OverlapOptions } from "./schemas.js";

export interface ResolvedOverlapOptions {
  omega: number;
  damping: number;
  lag: number;
  suffix: string;
  fps: number;
}
export interface OverlapPolishResult {
  scene: SceneDocument;
  options: ResolvedOverlapOptions;
  /** Tracks matching the suffix/kind with 2+ keys. */
  candidates: number;
  /** Tracks rewritten by the spring resampler. */
  modified: number;
  /** Total resampled keys written across modified tracks. */
  keys: number;
  /** Matching tracks skipped because they use clip/loop/offset/timeScale features. */
  skipped: number;
}

/**
 * Motion-overlap polish: rewrite plain scalar rotation tracks with a
 * deterministic damped-spring follower and optional lag so followers settle
 * after the driving body motion. Pure: the input scene is never mutated.
 *
 * The follower integrates a second-order spring with 4 fixed substeps per
 * frame (semi-implicit Euler), preserving follow-through overshoot, then
 * appends a bounded settle tail so the final pose converges to the authored
 * last key instead of holding a lagged value forever.
 */
export function applyOverlapPolish(scene: SceneDocument, rawOpts: Partial<OverlapOptions> = {}): OverlapPolishResult {
  const parsed = OverlapOptionsSchema.parse(rawOpts);
  const fps = parsed.fps ?? scene.settings.fps;
  const options: ResolvedOverlapOptions = {
    omega: parsed.omega, damping: parsed.damping, lag: parsed.lag, suffix: parsed.suffix, fps,
  };
  const next = JSON.parse(JSON.stringify(scene)) as SceneDocument;
  const sub = 4;
  const frameH = 1 / Math.max(1, fps);
  const h = frameH / sub;
  const maxTailSteps = Math.max(1, Math.ceil(1.5 * fps));
  let candidates = 0, modified = 0, keys = 0, skipped = 0;
  const tracks = scene.tracks.map((rawTr) => {
    if (rawTr.kind !== "scalar" || !rawTr.target.endsWith(options.suffix)) return rawTr;
    const keyList = rawTr.keys as Array<{ t: number; v: unknown }>;
    if (keyList.length < 2 || keyList.some((k) => typeof k.t !== "number" || typeof k.v !== "number" || !Number.isFinite(k.v))) return rawTr;
    candidates++;
    if (rawTr.clipId !== undefined || rawTr.loop !== undefined || rawTr.offset !== undefined || rawTr.timeScale !== undefined) {
      skipped++;
      return rawTr;
    }
    const k = keyList as Array<{ t: number; v: number }>;
    const sorted = [...k].sort((a, b) => a.t - b.t);
    const t0 = sorted[0]!.t, t1 = sorted[sorted.length - 1]!.t;
    if (!(t1 > t0)) { skipped++; return rawTr; }
    const asTrack = rawTr as unknown as Track<number>;
    const target = (time: number): number => {
      const v = evaluateTrack(asTrack, Math.max(t0, time - options.lag));
      return typeof v === "number" ? v : 0;
    };
    let y = target(t0);
    let v = 0;
    const outKeys: Array<{ t: number; v: number }> = [{ t: t0, v: y }];
    const advance = (time: number): void => {
      for (let s = 0; s < sub; s++) {
        const x = target(time - frameH + (s + 1) * h);
        const accel = options.omega * options.omega * (x - y) - 2 * options.damping * options.omega * v;
        v += accel * h;
        y += v * h;
      }
      outKeys.push({ t: time, v: y });
    };
    const steps = Math.max(1, Math.ceil((t1 - t0) * fps - 1e-9));
    let lastT = t0;
    for (let i = 1; i <= steps; i++) {
      const t = Math.min(t1, t0 + i * frameH);
      advance(t);
      lastT = t;
    }
    // Settle tail toward the authored final key value (lag only delays the
    // follow during the authored motion, not the final pose).
    const finalRaw = evaluateTrack(asTrack, t1);
    const endVal = typeof finalRaw === "number" ? finalRaw : y;
    for (let i = 1; i <= maxTailSteps; i++) {
      if (Math.abs(y - endVal) < 1e-4 && Math.abs(v) < 1e-4) break;
      const t = lastT + i * frameH;
      for (let s = 0; s < sub; s++) {
        const accel = options.omega * options.omega * (endVal - y) - 2 * options.damping * options.omega * v;
        v += accel * h;
        y += v * h;
      }
      outKeys.push({ t, v: y });
      if (Math.abs(y - endVal) < 1e-4 && Math.abs(v) < 1e-4) break;
    }
    const rebuilt = scalarTrack(rawTr.target, outKeys, {
      ...(rawTr.blend ? { blend: rawTr.blend } : {}),
      ...(rawTr.weight !== undefined ? { weight: rawTr.weight } : {}),
    }) as unknown as Track;
    modified++;
    keys += outKeys.length;
    return rebuilt;
  });
  next.tracks = tracks as SceneDocument["tracks"];
  next.style = { ...(next.style as Record<string, unknown>), overlap: { ...options, tracks: modified, keys } };
  return { scene: next, options, candidates, modified, keys, skipped };
}
