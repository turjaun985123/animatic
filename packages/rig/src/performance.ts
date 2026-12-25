/** Acting layers for characters. Every function is pure: same inputs give the same output. */
import { Mulberry32 } from "@animatic/core";
import type { Pose } from "./rig.js";
import { blendPoses, getPose, POSE_LIBRARY } from "./pose.js";
import { handPoseOffsets, type HandPoseName, type HandVariant } from "./hands.js";

const D = Math.PI / 180;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (u: number) => u * u * (3 - 2 * u);

POSE_LIBRARY.push(
  { name: "cheer", pose: { upperArm_L: { rot: 155 * D }, upperArm_R: { rot: -155 * D } } },
  { name: "handsOnHips", pose: { upperArm_L: { rot: 45 * D }, forearm_L: { rot: -100 * D }, upperArm_R: { rot: -45 * D }, forearm_R: { rot: 100 * D } } },
  { name: "bow", pose: { torso: { rot: 40 * D }, head: { rot: 15 * D } } },
  { name: "slump", pose: { torso: { rot: 12 * D }, head: { rot: 20 * D } } },
  { name: "proud", pose: { torso: { rot: -6 * D }, head: { rot: -8 * D }, upperArm_L: { rot: 14 * D }, upperArm_R: { rot: -14 * D } } },
  { name: "think", pose: { upperArm_R: { rot: -35 * D }, forearm_R: { rot: -130 * D }, head: { rot: 8 * D } } },
  { name: "salute", pose: { upperArm_R: { rot: -100 * D }, forearm_R: { rot: -120 * D } } },
  { name: "crouch", pose: { root: { y: 0 }, thigh_L: { rot: 45 * D }, shin_L: { rot: -80 * D }, thigh_R: { rot: -45 * D }, shin_R: { rot: 80 * D } } },
  { name: "victory", pose: { upperArm_L: { rot: 135 * D }, forearm_L: { rot: 20 * D }, upperArm_R: { rot: -135 * D }, forearm_R: { rot: -20 * D } } },
);

/** Swap left and right and negate rotations and sideways offsets. */
export function mirrorPose(pose: Pose): Pose {
  const out: Pose = {};
  for (const [name, o] of Object.entries(pose)) {
    const other = name.replace(/_(L|R)(?=_|$)/, (_, s: string) => (s === "L" ? "_R" : "_L"));
    out[other] = { ...o, ...(o.rot !== undefined ? { rot: -o.rot } : {}), ...(o.x !== undefined && name === "root" ? { x: -o.x } : {}) };
  }
  return out;
}
/** Weighted blend of any number of poses. */
export function blendManyPoses(items: Array<{ pose: Pose; weight: number }>): Pose {
  let out: Pose = {}, total = 0;
  for (const { pose, weight } of items) {
    if (!(weight > 0)) continue;
    total += weight;
    out = blendPoses(out, pose, weight / total);
  }
  return out;
}
export interface PoseKey { t: number; pose: Pose | string; ease?: "linear" | "smooth" | "hold" }
/** Sample a keyed pose sequence at time t; ease applies to the segment arriving at a key. */
export function samplePoseSequence(keys: PoseKey[], t: number): Pose {
  if (keys.length === 0) return {};
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  const resolve = (k: PoseKey) => (typeof k.pose === "string" ? getPose(k.pose) : k.pose);
  const next = sorted.findIndex((k) => k.t > t);
  if (next === 0) return resolve(sorted[0]!);
  if (next < 0) return resolve(sorted[sorted.length - 1]!);
  const a = sorted[next - 1]!, b = sorted[next]!;
  const u = (t - a.t) / (b.t - a.t);
  return blendPoses(resolve(a), resolve(b), b.ease === "hold" ? 0 : b.ease === "linear" ? u : smooth(u));
}

export interface Emotion { pose: Pose; channels: { brow: number; blink: number; gazeY: number } }
const EMOTIONS: Record<string, Emotion> = {
  neutral: { pose: {}, channels: { brow: 0.3, blink: 0, gazeY: 0 } },
  happy: { pose: { head: { rot: -5 * D } }, channels: { brow: 0.7, blink: 0.15, gazeY: 0 } },
  sad: { pose: { torso: { rot: 9 * D }, head: { rot: 18 * D } }, channels: { brow: 0.1, blink: 0.3, gazeY: -0.6 } },
  angry: { pose: { torso: { rot: 6 * D }, upperArm_L: { rot: 18 * D }, upperArm_R: { rot: -18 * D } }, channels: { brow: 0, blink: 0.2, gazeY: 0 } },
  surprised: { pose: { torso: { rot: -7 * D }, upperArm_L: { rot: 40 * D }, upperArm_R: { rot: -40 * D } }, channels: { brow: 1, blink: 0, gazeY: 0.2 } },
  tired: { pose: { torso: { rot: 7 * D }, head: { rot: 12 * D } }, channels: { brow: 0.25, blink: 0.55, gazeY: -0.3 } },
};
export function listEmotions(): string[] { return Object.keys(EMOTIONS); }
/** Body pose plus face channel values for an emotion at 0..1 intensity. */
export function emotion(name: string, intensity = 1): Emotion {
  const e = EMOTIONS[name];
  if (!e) throw new Error(`Unknown emotion "${name}". Available: ${listEmotions().join(", ")}`);
  const k = clamp01(intensity), n = EMOTIONS["neutral"]!.channels;
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    pose: blendPoses({}, e.pose, k),
    channels: { brow: mix(n.brow, e.channels.brow), blink: mix(n.blink, e.channels.blink), gazeY: mix(n.gazeY, e.channels.gazeY) },
  };
}
/** Additive breathing layer. */
export function breathingPose(t: number, rate = 0.25, amount = 1): Pose {
  const s = Math.sin(t * rate * Math.PI * 2) * amount;
  return { torso: { scaleX: 1 + 0.015 * s }, head: { rot: -0.6 * D * s }, upperArm_L: { rot: 1.2 * D * s }, upperArm_R: { rot: -1.2 * D * s } };
}
/** Additive slow side-to-side weight shift. */
export function weightShiftPose(t: number, height: number, period = 6): Pose {
  const s = Math.sin((t / period) * Math.PI * 2);
  return { hips: { y: s * height * 0.008 }, torso: { rot: -1.5 * D * s }, head: { rot: D * s } };
}
/** Value of the blink channel (0 open, 1 closed): one blink at a random point in each interval. */
export function blinkAt(t: number, seed = 1, interval = 3.5, duration = 0.16): number {
  if (t < 0) return 0;
  const i = Math.floor(t / interval);
  const start = i * interval + new Mulberry32(seed * 7919 + i).next() * Math.max(0, interval - duration);
  const u = (t - start) / duration;
  return u <= 0 || u >= 1 ? 0 : Math.sin(u * Math.PI);
}
/** Small eye darts: hold a random gaze point, then move quickly to the next. */
export function saccadeAt(t: number, seed = 1, hold = 1.2, range = 0.35): { x: number; y: number } {
  const i = Math.floor(Math.max(0, t) / hold);
  const point = (n: number) => { const r = new Mulberry32(seed * 104729 + n); return { x: (r.next() * 2 - 1) * range, y: (r.next() * 2 - 1) * range * 0.5 }; };
  const from = point(i - 1), to = point(i), u = smooth(clamp01((Math.max(0, t) - i * hold) / 0.08));
  return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
}
/** Smooth transition between two named hand poses. */
export function blendHandPoses(handBone: string, from: HandPoseName, to: HandPoseName, u: number, variant: HandVariant = "five"): Pose {
  return blendPoses(handPoseOffsets(handBone, from, 1, variant), handPoseOffsets(handBone, to, 1, variant), smooth(clamp01(u)));
}
