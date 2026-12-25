import { lerpAngle, type Vec2 } from "@animatic/core";
import type { Pose } from "./rig.js";

/** Blend two poses with shortest-angle interpolation for rotations. */
export function blendPoses(a: Pose, b: Pose, t: number): Pose {
  const out: Pose = {};
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const name of names) {
    const pa = a[name] ?? {}, pb = b[name] ?? {};
    out[name] = {
      x: lerpNum(pa.x, pb.x, t, 0), y: lerpNum(pa.y, pb.y, t, 0),
      rot: lerpAngle(pa.rot ?? 0, pb.rot ?? 0, t),
      scaleX: lerpNum(pa.scaleX, pb.scaleX, t, 1), scaleY: lerpNum(pa.scaleY, pb.scaleY, t, 1),
    };
  }
  return out;
}
function lerpNum(a: number | undefined, b: number | undefined, t: number, rest: number): number {
  const x = a ?? rest, y = b ?? rest; return x + (y - x) * t;
}
/** Additive pose (secondary motion layered on top of a base pose). */
export function addPoses(base: Pose, additive: Pose, weight = 1): Pose {
  const out: Pose = {};
  const names = new Set([...Object.keys(base), ...Object.keys(additive)]);
  for (const name of names) {
    const b = base[name] ?? {}, a = additive[name] ?? {};
    out[name] = {
      x: (b.x ?? 0) + (a.x ?? 0) * weight, y: (b.y ?? 0) + (a.y ?? 0) * weight,
      rot: (b.rot ?? 0) + (a.rot ?? 0) * weight,
      scaleX: (b.scaleX ?? 1) * (1 + ((a.scaleX ?? 1) - 1) * weight),
      scaleY: (b.scaleY ?? 1) * (1 + ((a.scaleY ?? 1) - 1) * weight),
    };
  }
  return out;
}
export interface PoseLibraryEntry { name: string; pose: Pose; channels?: Record<string, number | string> }
const D = Math.PI / 180;
export const POSE_LIBRARY: PoseLibraryEntry[] = [
  { name: "stand", pose: {} },
  { name: "tpose", pose: { upperArm_L: { rot: 90 * D }, upperArm_R: { rot: -90 * D }, forearm_L: { rot: 0 }, forearm_R: { rot: 0 } } },
  { name: "wave", pose: { upperArm_R: { rot: -150 * D }, forearm_R: { rot: -25 * D } } },
  { name: "point", pose: { upperArm_R: { rot: -80 * D }, forearm_R: { rot: 0 } } },
  { name: "shrug", pose: { upperArm_L: { rot: 35 * D }, upperArm_R: { rot: -35 * D }, forearm_L: { rot: 95 * D }, forearm_R: { rot: -95 * D }, torso: { rot: 0 } } },
  { name: "sit", pose: { thigh_L: { rot: -85 * D }, thigh_R: { rot: -85 * D }, shin_L: { rot: 85 * D }, shin_R: { rot: 85 * D }, root: { y: 0 } } },
  { name: "walkMid", pose: { thigh_L: { rot: 28 * D }, thigh_R: { rot: -28 * D }, shin_L: { rot: -12 * D }, shin_R: { rot: 30 * D }, upperArm_L: { rot: -22 * D }, upperArm_R: { rot: 22 * D } } },
];
export function getPose(name: string): Pose {
  const e = POSE_LIBRARY.find((p) => p.name === name);
  if (!e) throw new Error(`Unknown pose "${name}". Available: ${POSE_LIBRARY.map((p) => p.name).join(", ")}`);
  return JSON.parse(JSON.stringify(e.pose)) as Pose;
}
export function listPoses(): string[] { return POSE_LIBRARY.map((p) => p.name); }
export type { Vec2 };
