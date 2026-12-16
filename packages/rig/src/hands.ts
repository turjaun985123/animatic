import { deg, type BoneDef, type CharacterDef } from "@animatic/core";
import type { Pose } from "./rig.js";

export type HandVariant = "five" | "mitten";
export interface HandBuildOptions { fingerLength?: number; variant?: HandVariant }
export function buildHandBones(handBoneName: string, handLen: number, height: number, opts: HandBuildOptions = {}): BoneDef[] {
  const variant = opts.variant ?? "five";
  const fingerLen = opts.fingerLength ?? Math.max(10, height * 0.055);
  const bones: BoneDef[] = [];
  if (variant === "mitten") {
    bones.push({ name: `${handBoneName}_finger0`, parent: handBoneName, x: handLen * 0.85, y: 0, rot: 0, length: fingerLen * 0.8 });
    bones.push({ name: `${handBoneName}_thumb`, parent: handBoneName, x: handLen * 0.3, y: handLen * 0.32, rot: deg(-50), length: fingerLen * 0.55 });
    return bones;
  }
  // five fingers (index..pinky) fanned at the hand tip + thumb at the side
  const spread = [-0.32, -0.11, 0.11, 0.32];
  for (let i = 0; i < 4; i++) {
    const yOff = (i - 1.5) * fingerLen * 0.16;
    const base = `${handBoneName}_finger${i}`;
    bones.push({ name: base, parent: handBoneName, x: handLen * 0.9, y: yOff, rot: spread[i]!, length: fingerLen * 0.55 });
    bones.push({ name: `${base}_tip`, parent: base, x: fingerLen * 0.55, y: 0, rot: deg(8), length: fingerLen * 0.45 });
  }
  bones.push({ name: `${handBoneName}_thumb`, parent: handBoneName, x: handLen * 0.35, y: handLen * 0.3, rot: deg(-55), length: fingerLen * 0.5 });
  bones.push({ name: `${handBoneName}_thumb_tip`, parent: `${handBoneName}_thumb`, x: fingerLen * 0.5, y: 0, rot: deg(12), length: fingerLen * 0.4 });
  return bones;
}
/** Append hand/finger bones to a character definition (both hands by role). */
export function attachHands(def: CharacterDef, opts: HandBuildOptions = {}): CharacterDef {
  const handL = def.roles["hand_L"] ?? "hand_L";
  const handR = def.roles["hand_R"] ?? "hand_R";
  const lenOf = (name: string) => def.rig.bones.find((b) => b.name === name)?.length ?? def.height * 0.07;
  const extra = [
    ...buildHandBones(handL, lenOf(handL), def.height, opts),
    ...buildHandBones(handR, lenOf(handR), def.height, opts),
  ];
  const existing = new Set(def.rig.bones.map((b) => b.name));
  def.rig.bones.push(...extra.filter((b) => !existing.has(b.name)));
  return def;
}
function fingerNames(handBoneName: string, variant: HandVariant): { base: string; tip?: string }[] {
  if (variant === "mitten") return [{ base: `${handBoneName}_finger0` }, { base: `${handBoneName}_thumb` }];
  return [
    ...[0, 1, 2, 3].map((i) => ({ base: `${handBoneName}_finger${i}`, tip: `${handBoneName}_finger${i}_tip` })),
    { base: `${handBoneName}_thumb`, tip: `${handBoneName}_thumb_tip` },
  ];
}
export type HandPoseName = "fist" | "open" | "point" | "pinch" | "grip" | "thumbsUp" | "peace" | "relaxed";
const CURL = -2.1; // radians of curl at base joint for a clenched finger
/**
 * Finger pose offsets for one hand. `amount` blends from relaxed (0) to the
 * full pose (1); fingers not extended in a pose curl by `amount`.
 */
export function handPoseOffsets(handBoneName: string, poseName: HandPoseName | string, amount = 1, variant: HandVariant = "five"): Pose {
  const fingers = fingerNames(handBoneName, variant);
  // curl amount per finger [index, middle, ring, pinky, thumb]; 0 = extended (rest spread), 1 = fully curled
  const table: Record<string, number[]> = {
    fist: [1, 1, 1, 1, 0.7],
    open: [0, 0, 0, 0, 0.15],
    point: [0, 1, 1, 1, 0.7],
    pinch: [0.55, 1, 1, 1, 0.55],
    grip: [0.85, 0.85, 0.85, 0.85, 0.5],
    thumbsUp: [1, 1, 1, 1, 0],
    peace: [0, 0, 1, 1, 0.7],
    relaxed: [0.25, 0.25, 0.25, 0.25, 0.3],
  };
  const curls = table[poseName] ?? table["relaxed"]!;
  const pose: Pose = {};
  fingers.forEach((f, i) => {
    const curl = (curls[Math.min(i, curls.length - 1)] ?? 0.3) * amount;
    pose[f.base] = { rot: CURL * curl * 0.72 };
    if (f.tip) pose[f.tip] = { rot: CURL * curl * 0.55 };
  });
  return pose;
}
/** Counting pose 1..10: extends N fingers (1=index ... 5=open hand, 6..10 adds thumb combinations). */
export function countPoseOffsets(handBoneName: string, count: number, amount = 1, variant: HandVariant = "five"): Pose {
  const n = Math.max(1, Math.min(10, Math.round(count)));
  const extended = [false, false, false, false, false];
  if (n <= 5) { for (let i = 0; i < n; i++) extended[i] = true; }
  else { extended[4] = true; for (let i = 0; i < n - 5; i++) extended[i] = true; }
  const fingers = fingerNames(handBoneName, variant);
  const pose: Pose = {};
  fingers.forEach((f, i) => {
    const curl = (extended[i] ? 0.12 : 1) * amount;
    pose[f.base] = { rot: CURL * curl * 0.72 };
    if (f.tip) pose[f.tip] = { rot: CURL * curl * 0.55 };
  });
  return pose;
}
export const HAND_POSES: HandPoseName[] = ["fist", "open", "point", "pinch", "grip", "thumbsUp", "peace", "relaxed"];
/** Recommended grip pose per built-in prop kind. */
export const PROP_GRIPS: Record<string, HandPoseName> = {
  pointer: "point", microphone: "grip", ball: "grip", box: "grip", coin: "pinch",
  chair: "grip", table: "grip", lamp: "grip", arrow: "point", heart: "pinch", star: "pinch", tree: "grip",
};
export function gripPoseForProp(kind: string): HandPoseName { return PROP_GRIPS[kind] ?? "grip"; }
export function mergeHandPose(pose: Pose, handBoneName: string, poseName: HandPoseName | string, amount = 1, variant: HandVariant = "five"): Pose {
  return { ...pose, ...handPoseOffsets(handBoneName, poseName, amount, variant) };
}
