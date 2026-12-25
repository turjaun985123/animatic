/** Body-level helpers: IK reach, look-at, balance, grounding, validation and body types. */
import { wrapAngle, type CharacterDef, type Vec2 } from "@animatic/core";
import { roleBone, solveFK, type Pose, type Rig } from "./rig.js";
import { solveTwoBoneIK } from "./solver.js";
import { buildCharacter, type CharacterOptions } from "./characters.js";

/** Place a hand at a target (character space). Returns pose offsets for that arm. */
export function reachHand(rig: Rig, side: "L" | "R", target: Vec2, pose: Pose = {}): { pose: Pose; reachable: boolean } {
  const upper = roleBone(rig, `upperArm_${side}`), fore = roleBone(rig, `forearm_${side}`);
  const fk = solveFK(rig, pose);
  const u = fk[upper]!, f = fk[fore]!;
  const parentRot = u.parent ? fk[u.parent]!.rotWorld : 0;
  const poleAngle = side === "L" ? Math.PI * 0.8 : Math.PI * 0.2;
  const ik = solveTwoBoneIK(u.origin, u.length, f.length, target, poleAngle);
  const offset = (name: string, local: number) => ({ ...pose[name], rot: wrapAngle(local - (rig.bones.get(name)!.rot ?? 0)) });
  return {
    pose: { ...pose, [upper]: offset(upper, ik.aAngle - parentRot), [fore]: offset(fore, ik.bAngle - ik.aAngle) },
    reachable: ik.reachable,
  };
}
/** Turn the head toward a target, sharing part of the turn with the torso. */
export function lookAtPose(rig: Rig, target: Vec2, pose: Pose = {}, maxAngle = Math.PI / 4, torsoShare = 0.25): Pose {
  const head = roleBone(rig, "head"), torso = roleBone(rig, "torso");
  const h = solveFK(rig, pose)[head]!;
  const delta = wrapAngle(Math.atan2(target.y - h.origin.y, target.x - h.origin.x) - h.rotWorld);
  const turn = Math.min(maxAngle, Math.max(-maxAngle, delta));
  return {
    ...pose,
    [torso]: { ...pose[torso], rot: (pose[torso]?.rot ?? 0) + turn * torsoShare },
    [head]: { ...pose[head], rot: (pose[head]?.rot ?? 0) + turn * (1 - torsoShare) },
  };
}
const MASS: Record<string, number> = { hips: 15, torso: 35, head: 8, upperArm: 3, forearm: 2, hand: 0.6, thigh: 10, shin: 4.5, foot: 1.4 };
/** Approximate centre of mass from segment midpoints. */
export function centerOfMass(rig: Rig, pose: Pose = {}): Vec2 {
  let x = 0, y = 0, total = 0;
  for (const b of Object.values(solveFK(rig, pose))) {
    const m = MASS[b.name.replace(/_(L|R)$/, "")] ?? 0;
    x += ((b.origin.x + b.tip.x) / 2) * m; y += ((b.origin.y + b.tip.y) / 2) * m; total += m;
  }
  return total ? { x: x / total, y: y / total } : { x: 0, y: 0 };
}
function footPoints(rig: Rig, pose: Pose): Vec2[] {
  const fk = solveFK(rig, pose);
  return (["L", "R"] as const).flatMap((s) => { const b = fk[roleBone(rig, `foot_${s}`)]!; return [b.origin, b.tip]; });
}
/** Is the centre of mass above the feet? offset is how far outside the support span it is. */
export function balanceOf(rig: Rig, pose: Pose = {}, margin = rig.def.height * 0.02): { balanced: boolean; offset: number } {
  const xs = footPoints(rig, pose).map((p) => p.x), com = centerOfMass(rig, pose).x;
  const lo = Math.min(...xs) - margin, hi = Math.max(...xs) + margin;
  const offset = com < lo ? com - lo : com > hi ? com - hi : 0;
  return { balanced: offset === 0, offset };
}
/** Shift the root vertically so the lowest foot point rests on the ground (y = 0). */
export function groundPose(rig: Rig, pose: Pose): Pose {
  const lowest = Math.max(...footPoints(rig, pose).map((p) => p.y));
  return { ...pose, [rig.rootName]: { ...pose[rig.rootName], y: (pose[rig.rootName]?.y ?? 0) - lowest } };
}
/** Rescale a pose's translations from one character height to another. */
export function retargetPose(pose: Pose, fromHeight: number, toHeight: number): Pose {
  const k = toHeight / fromHeight;
  return Object.fromEntries(Object.entries(pose).map(([n, o]) => [n, { ...o, ...(o.x !== undefined ? { x: o.x * k } : {}), ...(o.y !== undefined ? { y: o.y * k } : {}) }]));
}
/** Structural checks for a character definition. An empty list means no problems found. */
export function validateCharacterDef(def: CharacterDef): string[] {
  const issues: string[] = [];
  const bones = new Map(def.rig.bones.map((b) => [b.name, b]));
  if (bones.size !== def.rig.bones.length) issues.push("duplicate bone names");
  if (def.rig.bones.filter((b) => !b.parent).length !== 1) issues.push("rig needs exactly one root bone");
  for (const b of def.rig.bones) {
    if (b.parent && !bones.has(b.parent)) issues.push(`bone "${b.name}" has missing parent "${b.parent}"`);
    const seen = new Set<string>();
    for (let c: string | undefined = b.name; c; c = bones.get(c)?.parent ?? undefined) {
      if (seen.has(c)) { issues.push(`bone "${b.name}" is in a parent cycle`); break; }
      seen.add(c);
    }
    if (!Number.isFinite(b.length ?? 0) || (b.length ?? 0) < 0) issues.push(`bone "${b.name}" has an invalid length`);
  }
  for (const [role, name] of Object.entries(def.roles)) if (!bones.has(name)) issues.push(`role "${role}" points to missing bone "${name}"`);
  for (const s of def.springs) for (const n of [s.anchor, ...s.bones]) if (!bones.has(n)) issues.push(`spring refers to missing bone "${n}"`);
  return issues;
}
export const BODY_TYPES: Record<string, CharacterOptions> = {
  adult: {},
  child: { height: 125, headScale: 1.35, legScale: 0.86, armScale: 0.88 },
  teen: { height: 165, headScale: 1.1, shoulderScale: 0.92 },
  elder: { height: 170, headScale: 1.05, legScale: 0.94, torsoScale: 0.95 },
  heroic: { height: 205, headScale: 0.88, shoulderScale: 1.3, legScale: 1.05 },
  chibi: { height: 120, headScale: 2.1, legScale: 0.65, torsoScale: 0.85, armScale: 0.75 },
};
export function buildBodyType(type: string, kind: CharacterDef["kind"] = "humanoid", overrides: CharacterOptions = {}): CharacterDef {
  const base = BODY_TYPES[type];
  if (!base) throw new Error(`Unknown body type "${type}". Available: ${Object.keys(BODY_TYPES).join(", ")}`);
  return buildCharacter(kind, { ...base, ...overrides });
}
