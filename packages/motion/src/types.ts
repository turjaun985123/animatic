import {
  scalarTrack, discreteTrack, lerpAngle, clampNum, evaluateEasing,
  type Track, type EasingSpec, type Vec2,
} from "@animatic/core";
import { blendPoses, type Pose, type Rig } from "@animatic/rig";
export type { Pose };
export type MotionStyle = "snappy" | "floaty" | "heavy" | "bouncy";
export interface GenOptions {
  intensity?: number; speed?: number; style?: MotionStyle;
  seed?: number | string; fps?: number;
}
export interface CharSample {
  root?: { x?: number; y?: number; rot?: number; scaleX?: number; scaleY?: number };
  bones?: Pose;
  channels?: Record<string, number | string | boolean>;
}
export interface MotionOutput {
  duration: number; tracks: Track[]; events: Array<{ t: number; name: string }>;
  markers?: Array<{ name: string; t: number }>;
}
export interface StyleParams { durationScale: number; ease: EasingSpec; overshoot: number }
export function styleParams(style: MotionStyle | undefined): StyleParams {
  switch (style) {
    case "snappy": return { durationScale: 0.85, ease: "backOut", overshoot: 1.15 };
    case "floaty": return { durationScale: 1.25, ease: "sineInOut", overshoot: 0.95 };
    case "heavy": return { durationScale: 1.3, ease: "cubicInOut", overshoot: 0.9 };
    case "bouncy": return { durationScale: 1.0, ease: "bounceOut", overshoot: 1.3 };
    default: return { durationScale: 1, ease: "cubicInOut", overshoot: 1 };
  }
}
export function resolveIntensity(o: GenOptions): number { return clampNum(o.intensity ?? 1, 0, 2); }
export function resolveFps(o: GenOptions, fallback = 30): number { return o.fps ?? fallback; }
/**
 * Bake a sampled character performance into serializable tracks.
 * sample(t).root = absolute local x/y + absolute rot/scale.
 * sample(t).bones = rotation/position offsets from rest pose (by bone name).
 */
export function bakeCharacterMotion(charId: string, rig: Rig, duration: number, sample: (t: number) => CharSample, opts: GenOptions = {}): MotionOutput {
  const fps = resolveFps(opts);
  const frameTimes: number[] = [];
  const wholeFrames = Math.floor(duration * fps);
  for (let i = 0; i <= wholeFrames; i++) frameTimes.push(i / fps);
  if (frameTimes[frameTimes.length - 1]! < duration) frameTimes.push(duration);
  const samples = frameTimes.map((t) => sample(t));
  const scalarSeries = new Map<string, Array<{ t: number; v: number }>>();
  const discreteSeries = new Map<string, Array<{ t: number; v: string | boolean }>>();
  const pushS = (key: string, t: number, v: number) => { const a = scalarSeries.get(key) ?? []; a.push({ t, v }); scalarSeries.set(key, a); };
  const pushD = (key: string, t: number, v: string | boolean) => { const a = discreteSeries.get(key) ?? []; if (a.length === 0 || a[a.length - 1]!.v !== v) a.push({ t, v }); discreteSeries.set(key, a); };
  // Full-body bake: every bone + root channel is specified at every sample
  // (defaults: bone rot 0 = rest, root from first defined sample), so a baked
  // action fully owns its window and never inherits a predecessor's held pose.
  const firstRootX = samples.find((s) => s.root?.x !== undefined)?.root?.x ?? 0;
  const firstRootY = samples.find((s) => s.root?.y !== undefined)?.root?.y ?? 0;
  const boneNames = rig.def.rig.bones.map((b) => b.name).filter((n) => n !== "root");
  const sparseBoneChannels = new Set<string>();
  for (const s of samples) if (s.bones) for (const [name, off] of Object.entries(s.bones)) {
    if (off.x !== undefined) sparseBoneChannels.add(`${name}.x`);
    if (off.y !== undefined) sparseBoneChannels.add(`${name}.y`);
    if (off.scaleX !== undefined) sparseBoneChannels.add(`${name}.scaleX`);
    if (off.scaleY !== undefined) sparseBoneChannels.add(`${name}.scaleY`);
  }
  frameTimes.forEach((t, idx) => {
    const s = samples[idx]!;
    pushS(`${charId}.root.x`, t, s.root?.x ?? firstRootX);
    pushS(`${charId}.root.y`, t, s.root?.y ?? firstRootY);
    pushS(`${charId}.root.rot`, t, s.root?.rot ?? 0);
    pushS(`${charId}.root.scaleX`, t, s.root?.scaleX ?? 1);
    pushS(`${charId}.root.scaleY`, t, s.root?.scaleY ?? 1);
    for (const name of boneNames) {
      const off = s.bones?.[name];
      pushS(`${charId}.${name}.rot`, t, off?.rot ?? 0);
      if (sparseBoneChannels.has(`${name}.x`)) pushS(`${charId}.${name}.x`, t, off?.x ?? 0);
      if (sparseBoneChannels.has(`${name}.y`)) pushS(`${charId}.${name}.y`, t, off?.y ?? 0);
      if (sparseBoneChannels.has(`${name}.scaleX`)) pushS(`${charId}.${name}.scaleX`, t, off?.scaleX ?? 1);
      if (sparseBoneChannels.has(`${name}.scaleY`)) pushS(`${charId}.${name}.scaleY`, t, off?.scaleY ?? 1);
    }
    if (s.channels) for (const [name, v] of Object.entries(s.channels)) {
      if (typeof v === "number") pushS(`${charId}.${name}`, t, v);
      else pushD(`${charId}.${name}`, t, v);
    }
  });
  const tracks: Track[] = [];
  for (const [target, keys] of scalarSeries) tracks.push(scalarTrack(target, keys) as unknown as Track);
  for (const [target, keys] of discreteSeries) tracks.push(discreteTrack(target, keys) as unknown as Track);
  return { duration, tracks, events: [] };
}
export interface PoseKeyFrame {
  t: number; pose: Pose;
  root?: CharSample["root"];
  channels?: Record<string, number | string | boolean>;
  ease?: EasingSpec;
}
export function samplePoseKeys(keys: PoseKeyFrame[], t: number, defaultEase: EasingSpec = "cubicInOut", intensity = 1): CharSample {
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  if (sorted.length === 0) return { bones: {} };
  if (t <= sorted[0]!.t) return scaleSample({ root: sorted[0]!.root, bones: sorted[0]!.pose, channels: sorted[0]!.channels }, intensity);
  const last = sorted[sorted.length - 1]!;
  if (t >= last.t) return scaleSample({ root: last.root, bones: last.pose, channels: last.channels }, intensity);
  let i = 1; while (i < sorted.length && sorted[i]!.t < t) i++;
  const b = sorted[i]!, a = sorted[i - 1]!;
  const dt = b.t - a.t;
  const uRaw = dt > 0 ? (t - a.t) / dt : 1;
  const u = evaluateEasing(a.ease ?? defaultEase, uRaw, dt);
  const bones = blendPoses(a.pose, b.pose, Math.min(1, Math.max(0, u)));
  const root: CharSample["root"] = {};
  const ra = a.root ?? {}, rb = b.root ?? {};
  for (const k of ["x", "y", "rot", "scaleX", "scaleY"] as const) {
    const va = ra[k], vb = rb[k];
    if (va !== undefined || vb !== undefined) {
      const x = va ?? (k === "scaleX" || k === "scaleY" ? 1 : 0), y = vb ?? (k === "scaleX" || k === "scaleY" ? 1 : 0);
      root[k] = k === "rot" ? lerpAngle(x, y, u) : x + (y - x) * u;
    }
  }
  const channels: Record<string, number | string | boolean> = {};
  const names = new Set([...Object.keys(a.channels ?? {}), ...Object.keys(b.channels ?? {})]);
  for (const name of names) {
    const va = a.channels?.[name], vb = b.channels?.[name];
    if (typeof va === "number" && typeof vb === "number") channels[name] = va + (vb - va) * u;
    else if (va !== undefined) channels[name] = uRaw < 1 ? va : (vb ?? va);
  }
  return scaleSample({ root, bones, channels }, intensity);
}
function scaleSample(s: CharSample, intensity: number): CharSample {
  if (intensity === 1) return s;
  const bones: Pose = {};
  for (const [k, v] of Object.entries(s.bones ?? {})) bones[k] = { ...v, rot: (v.rot ?? 0) * intensity, x: (v.x ?? 0) * intensity, y: (v.y ?? 0) * intensity };
  return { ...s, bones };
}
export type { Vec2 };
