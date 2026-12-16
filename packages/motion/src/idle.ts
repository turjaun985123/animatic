import { Mulberry32, SimplexNoise, deg, clampNum, type Vec2 } from "@animatic/core";
import { roleBone, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, resolveIntensity, personalityFx, type GenOptions, type MotionOutput } from "./types.js";

export interface IdleOptions extends GenOptions { duration?: number; start?: Vec2; gazeTarget?: Vec2 }
/** Seeded natural blink times: intervals ~ truncated exponential, mean ~2.8s. */
export function blinkTimes(duration: number, seed: number | string = 1, rateMul = 1): number[] {
  const rand = new Mulberry32(seed);
  const times: number[] = [];
  let t = (0.4 + rand.next() * 1.2) / rateMul;
  while (t < duration) {
    times.push(t);
    const interval = clampNum(0.8 + (-Math.log(1 - rand.next() * 0.999)) * 1.6, 0.9, 6.5) / rateMul;
    t += interval;
  }
  return times;
}
export function blinkValueAt(t: number, times: readonly number[]): number {
  let v = 0;
  for (const bt of times) {
    const dt = t - bt;
    if (dt < 0 || dt > 0.16) continue;
    const u = dt / 0.16;
    v = Math.max(v, Math.sin(Math.PI * clampNum(u, 0, 1)));
  }
  return v;
}
export function idleLife(charId: string, rig: Rig, opts: IdleOptions = {}): MotionOutput {
  const duration = opts.duration ?? 4;
  const start = opts.start ?? { x: 0, y: 0 };
  const noise = new SimplexNoise(opts.seed ?? 7);
  const rand = new Mulberry32((opts.seed ?? 7) + ":gaze");
  const blinks = blinkTimes(duration, opts.seed ?? 7, personalityFx(opts).blinkMul);
  const gazeKeys: Array<{ t: number; x: number; y: number }> = [{ t: 0, x: 0, y: 0 }];
  let gt = 0.6;
  while (gt < duration) { gazeKeys.push({ t: gt, x: rand.range(-0.8, 0.8), y: rand.range(-0.35, 0.35) }); gt += rand.range(0.7, 2.2); }
  const gazeAt = (t: number): Vec2 => {
    let a = gazeKeys[0]!, b = gazeKeys[gazeKeys.length - 1]!;
    for (let i = 1; i < gazeKeys.length; i++) { if (gazeKeys[i]!.t >= t) { a = gazeKeys[i - 1]!; b = gazeKeys[i]!; break; } a = gazeKeys[i]!; b = gazeKeys[i]!; }
    const u = b.t > a.t ? clampNum((t - a.t) / (b.t - a.t), 0, 1) : 1;
    const s = u * u * (3 - 2 * u);
    return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s };
  };
  const head = roleBone(rig, "head"), torso = roleBone(rig, "torso"), hips = roleBone(rig, "hips");
  const intensity = resolveIntensity(opts) * personalityFx(opts).intensityMul;
  const breathRate = 0.22; // Hz
  const thighL = roleBone(rig, "thigh_L"), thighR = roleBone(rig, "thigh_R");
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const breath = Math.sin(2 * Math.PI * breathRate * t);
    const gaze = gazeAt(t);
    // Feet stay planted: root does not translate, and thighs counter-rotate the
    // hips sway so ankle world positions remain fixed while the upper body drifts.
    const hipsRot = noise.noise1D(t * 0.09, 41) * deg(1.6) * intensity;
    return {
      root: { x: start.x, y: start.y },
      bones: {
        [torso]: { rot: breath * deg(1.1) * intensity + noise.noise1D(t * 0.4, 31) * deg(0.8) },
        [hips]: { rot: hipsRot },
        [thighL]: { rot: -hipsRot },
        [thighR]: { rot: -hipsRot },
        [head]: { rot: noise.noise1D(t * 0.35, 51) * deg(2.2) * intensity + breath * deg(0.7) },
      },
      channels: {
        blink: blinkValueAt(t, blinks),
        gazeX: gaze.x, gazeY: gaze.y,
        brow: 0.3 + noise.noise1D(t * 0.5, 61) * 0.08,
      },
    };
  }, opts);
}
export function breathing(charId: string, rig: Rig, opts: IdleOptions = {}): MotionOutput { return idleLife(charId, rig, opts); }
