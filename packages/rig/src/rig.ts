import {
  normalizeTransform, transformToMat, multiply, applyMat, wrapAngle,
  type BoneDef, type CharacterDef, type Mat3, type Vec2,
} from "@animatic/core";

export interface BonePoseOffset { x?: number; y?: number; rot?: number; scaleX?: number; scaleY?: number }
export type Pose = Record<string, BonePoseOffset>;
export interface Rig {
  def: CharacterDef;
  bones: Map<string, BoneDef>;
  children: Map<string, string[]>;
  roles: Record<string, string>;
  rootName: string;
}
export function createRig(def: CharacterDef): Rig {
  const bones = new Map(def.rig.bones.map((b) => [b.name, b]));
  const children = new Map<string, string[]>();
  let rootName = def.rig.bones[0]?.name ?? "root";
  for (const b of def.rig.bones) {
    if (b.parent) { const a = children.get(b.parent) ?? []; a.push(b.name); children.set(b.parent, a); }
    else rootName = b.name;
  }
  return { def, bones, children, roles: { ...def.roles }, rootName };
}
export interface SolvedBone { name: string; origin: Vec2; tip: Vec2; rotWorld: number; rotLocal: number; length: number; parent: string | null; matrix: Mat3 }
const orderCache = new WeakMap<BoneDef[], { size: number; ordered: BoneDef[] }>();
/** Parent-before-child bone order, cached per bone list. */
function orderBones(rig: Rig): BoneDef[] {
  const all = rig.def.rig.bones;
  const hit = orderCache.get(all);
  if (hit && hit.size === all.length) return hit.ordered;
  const ordered: BoneDef[] = [];
  const done = new Set<string>();
  let progress = true;
  while (ordered.length < all.length && progress) {
    progress = false;
    for (const b of all) if (!done.has(b.name) && (!b.parent || done.has(b.parent))) { done.add(b.name); ordered.push(b); progress = true; }
  }
  for (const b of all) if (!done.has(b.name)) ordered.push(b);
  orderCache.set(all, { size: all.length, ordered });
  return ordered;
}
export function solveFK(rig: Rig, pose: Pose = {}, rootMat: Mat3 = [1, 0, 0, 1, 0, 0], limits?: Record<string, [number, number]>): Record<string, SolvedBone> {
  const out: Record<string, SolvedBone> = {};
  const matrices = new Map<string, Mat3>();
  const ordered = orderBones(rig);
  for (const bone of ordered) {
    const off = pose[bone.name] ?? {};
    let rot = (bone.rot ?? 0) + (off.rot ?? 0);
    const lim = limits?.[bone.name] ?? (rig.def.params["limits"] as Record<string, [number, number]> | undefined)?.[bone.name];
    if (lim) rot = Math.min(lim[1], Math.max(lim[0], rot));
    const parentMat = bone.parent ? (matrices.get(bone.parent) ?? rootMat) : rootMat;
    const tr = normalizeTransform({ x: (bone.x ?? 0) + (off.x ?? 0), y: (bone.y ?? 0) + (off.y ?? 0), rot, scaleX: off.scaleX ?? 1, scaleY: off.scaleY ?? 1 });
    const world = multiply(parentMat, transformToMat(tr));
    matrices.set(bone.name, world);
    out[bone.name] = {
      name: bone.name, origin: applyMat(world, { x: 0, y: 0 }), tip: applyMat(world, { x: bone.length ?? 0, y: 0 }),
      rotWorld: Math.atan2(world[1], world[0]), rotLocal: rot, length: bone.length ?? 0, parent: bone.parent ?? null, matrix: world,
    };
  }
  return out;
}
export function roleBone(rig: Rig, role: string): string {
  const name = rig.roles[role];
  if (!name || !rig.bones.has(name)) throw new Error(`Rig has no bone for role "${role}". Roles: ${Object.keys(rig.roles).join(", ")}`);
  return name;
}
export function clampAngleLimits(angle: number, limits: readonly [number, number] | undefined): number {
  if (!limits) return angle;
  const [mn, mx] = limits;
  // pick the turn of the angle nearest the interval midpoint, then clamp
  const mid = (mn + mx) / 2;
  const a = mid + wrapAngle(angle - mid);
  return Math.min(mx, Math.max(mn, a));
}
export function aimAngle(from: Vec2, to: Vec2): number { return Math.atan2(to.y - from.y, to.x - from.x); }
export function angleDelta(a: number, b: number): number { return wrapAngle(b - a); }
export { wrapAngle };
