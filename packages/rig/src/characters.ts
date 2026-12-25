import type { BoneDef, CharacterDef } from "@animatic/core";
import { deg } from "@animatic/core";

export interface CharacterOptions {
  height?: number; seed?: number | string;
  colors?: Partial<Record<string, string>>;
  lineWeight?: number; headScale?: number; torsoScale?: number; legScale?: number; armScale?: number;
  shoulderScale?: number; hair?: boolean; hairStyle?: "tuft" | "ponytail" | "cap";
  mouthSet?: string; eyeStyle?: string; name?: string;
  proportions?: Record<string, number>;
}
export interface CharacterPreset { kind: CharacterDef["kind"]; label: string; description: string }
export const CHARACTER_PRESETS: CharacterPreset[] = [
  { kind: "stickman", label: "Stickman", description: "Minimal line stick figure, parametric proportions" },
  { kind: "blob", label: "Blob", description: "Round soft body character with stubby limbs" },
  { kind: "humanoid", label: "Humanoid", description: "Simple clothed humanoid with skin/hair/shirt/pants colors" },
];
function build(kind: CharacterDef["kind"], opts: CharacterOptions): CharacterDef {
  if (!CHARACTER_PRESETS.some((p) => p.kind === kind)) throw new Error(`Unknown character kind "${kind}"`);
  for (const key of ["height", "headScale", "torsoScale", "legScale", "armScale", "shoulderScale", "lineWeight"] as const) {
    const v = opts[key];
    if (v !== undefined && !(Number.isFinite(v) && v > 0)) throw new Error(`Character option "${key}" must be a positive number, got ${v}`);
  }
  const H = opts.height ?? 180;
  const headScale = opts.headScale ?? (kind === "blob" ? 1.35 : 1);
  const legLen = H * 0.46 * (opts.legScale ?? 1);
  const torsoLen = H * 0.30 * (opts.torsoScale ?? 1);
  const headLen = H * 0.17 * headScale;
  const headR = headLen * 0.52;
  const thigh = legLen * 0.52, shin = legLen * 0.48;
  const upperArm = H * 0.17 * (opts.armScale ?? 1), forearm = H * 0.155 * (opts.armScale ?? 1), handLen = H * 0.07;
  const shoulderHalf = H * 0.105 * (opts.shoulderScale ?? 1) * (kind === "blob" ? 0.8 : 1);
  const hipHalf = H * 0.045 * (opts.shoulderScale ?? 1);
  const hipsLen = torsoLen * 0.55, torsoSegLen = torsoLen * 0.45;
  const bones: BoneDef[] = [
    { name: "root", parent: null, x: 0, y: 0, rot: 0, length: 0 },
    { name: "hips", parent: "root", x: 0, y: -legLen, rot: -Math.PI / 2, length: hipsLen },
    { name: "torso", parent: "hips", x: hipsLen, y: 0, rot: 0, length: torsoSegLen },
    { name: "head", parent: "torso", x: torsoSegLen, y: 0, rot: 0, length: headLen },
    { name: "upperArm_L", parent: "torso", x: torsoSegLen * 0.85, y: -shoulderHalf, rot: Math.PI, length: upperArm },
    { name: "forearm_L", parent: "upperArm_L", x: upperArm, y: 0, rot: 0, length: forearm },
    { name: "hand_L", parent: "forearm_L", x: forearm, y: 0, rot: 0, length: handLen },
    { name: "upperArm_R", parent: "torso", x: torsoSegLen * 0.85, y: shoulderHalf, rot: Math.PI, length: upperArm },
    { name: "forearm_R", parent: "upperArm_R", x: upperArm, y: 0, rot: 0, length: forearm },
    { name: "hand_R", parent: "forearm_R", x: forearm, y: 0, rot: 0, length: handLen },
    { name: "thigh_L", parent: "hips", x: 0, y: -hipHalf, rot: Math.PI, length: thigh },
    { name: "shin_L", parent: "thigh_L", x: thigh, y: 0, rot: 0, length: shin },
    { name: "foot_L", parent: "shin_L", x: shin, y: 0, rot: -Math.PI / 2, length: H * 0.045 },
    { name: "thigh_R", parent: "hips", x: 0, y: hipHalf, rot: Math.PI, length: thigh },
    { name: "shin_R", parent: "thigh_R", x: thigh, y: 0, rot: 0, length: shin },
    { name: "foot_R", parent: "shin_R", x: shin, y: 0, rot: -Math.PI / 2, length: H * 0.045 },
  ];
  const springs: CharacterDef["springs"] = [];
  if (opts.hair ?? kind !== "stickman") {
    const style = opts.hairStyle ?? "tuft";
    const seg = headR * 0.5;
    const baseRot = style === "ponytail" ? deg(55) : deg(-8);
    bones.push(
      { name: "hair1", parent: "head", x: headLen * 0.62, y: -headR * 0.28, rot: baseRot, length: seg },
      { name: "hair2", parent: "hair1", x: seg, y: 0, rot: deg(14), length: seg * 0.9 },
      { name: "hair3", parent: "hair2", x: seg * 0.9, y: 0, rot: deg(18), length: seg * 0.8 },
    );
    springs.push({ bones: ["hair1", "hair2", "hair3"], anchor: "head", stiffness: 0.22, damping: 0.92, gravity: 700, iterations: 3 });
  }
  const defaults: Record<string, string> = kind === "stickman"
    ? { line: "#20242c", skin: "#20242c", shirt: "#20242c", pants: "#20242c", hair: "#20242c", shoe: "#20242c", body: "#20242c" }
    : kind === "blob"
      ? { line: "#1f2430", skin: "#ffd9a0", shirt: "#ffb703", pants: "#ffb703", hair: "#3a2a1e", shoe: "#1f2430", body: "#ffb703" }
      : { line: "#1f2430", skin: "#f2c29b", shirt: "#3b82f6", pants: "#374151", hair: "#3a2a1e", shoe: "#111827", body: "#3b82f6" };
  const limbWidth = kind === "blob" ? H * 0.075 : kind === "humanoid" ? H * 0.05 : H * 0.033;
  return {
    kind, seed: opts.seed ?? 1, height: H,
    params: {
      headR, headLen, legLen, torsoLen, thigh, shin, upperArm, forearm, shoulderHalf, hipHalf,
      limbWidth, torsoWidth: H * (kind === "blob" ? 0.30 : 0.20),
      limits: { forearm_L: [deg(-150), deg(150)], forearm_R: [deg(-150), deg(150)], shin_L: [deg(-10), deg(150)], shin_R: [deg(-10), deg(150)] },
      ...(opts.hairStyle ? { hairStyle: opts.hairStyle } : {}),
      ...opts.proportions,
    },
    colors: { ...defaults, ...Object.fromEntries(Object.entries(opts.colors ?? {}).filter(([, v]) => v !== undefined)) as Record<string, string> },
    lineWeight: opts.lineWeight ?? Math.max(2, limbWidth),
    mouthSet: opts.mouthSet ?? "vis9", eyeStyle: opts.eyeStyle ?? (kind === "stickman" ? "dot" : "oval"),
    roles: {
      root: "root", hips: "hips", torso: "torso", spine: "torso", chest: "torso", head: "head", neck: "head",
      upperArm_L: "upperArm_L", forearm_L: "forearm_L", hand_L: "hand_L",
      upperArm_R: "upperArm_R", forearm_R: "forearm_R", hand_R: "hand_R",
      thigh_L: "thigh_L", shin_L: "shin_L", foot_L: "foot_L",
      thigh_R: "thigh_R", shin_R: "shin_R", foot_R: "foot_R",
    },
    rig: { bones }, springs,
  };
}
export function buildStickman(opts: CharacterOptions = {}): CharacterDef { return build("stickman", { hair: false, ...opts }); }
export function buildBlob(opts: CharacterOptions = {}): CharacterDef { return build("blob", opts); }
export function buildHumanoid(opts: CharacterOptions = {}): CharacterDef { return build("humanoid", opts); }
export function buildCharacter(kind: CharacterDef["kind"], opts: CharacterOptions = {}): CharacterDef { return build(kind, opts); }
