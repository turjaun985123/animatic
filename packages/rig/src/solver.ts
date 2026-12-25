import { clampNum, len, sub, norm, perp, angleOf, wrapAngle, type Vec2, type Mat3 } from "@animatic/core";
import { aimAngle, clampAngleLimits, solveFK, type Pose, type Rig } from "./rig.js";

export interface TwoBoneResult { elbow: Vec2; end: Vec2; aAngle: number; bAngle: number; reachable: boolean; dist: number }
export const FULL_REACH_EPS = 1e-6;
/** Analytic 2-bone IK in world space. poleAngle = direction the elbow bends toward. */
export function solveTwoBoneIK(root: Vec2, l1: number, l2: number, target: Vec2, poleAngle = Math.PI / 2, limits?: Record<string, [number, number]>): TwoBoneResult {
  const toT = sub(target, root);
  let dist = len(toT);
  const maxD = l1 + l2 - FULL_REACH_EPS;
  const minD = Math.abs(l1 - l2) + FULL_REACH_EPS;
  const reachable = dist <= maxD && dist >= minD;
  dist = clampNum(dist, minD, maxD);
  const dir = dist > 1e-9 ? { x: toT.x / (len(toT) || 1), y: toT.y / (len(toT) || 1) } : { x: 1, y: 0 };
  const clampedTarget: Vec2 = { x: root.x + dir.x * dist, y: root.y + dir.y * dist };
  const cosElbow = clampNum((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1);
  const interior = Math.acos(cosElbow); // angle at elbow between segments
  const aInterior = Math.acos(clampNum((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1));
  const baseAngle = angleOf(dir);
  // elbow on the pole side
  void poleAngle;
  let elbowAngle = baseAngle + aInterior;
  const elbowPos = (ang: number): Vec2 => ({ x: root.x + Math.cos(ang) * l1, y: root.y + Math.sin(ang) * l1 });
  let e1 = elbowPos(elbowAngle), e2 = elbowPos(baseAngle - aInterior);
  const poleDir = { x: Math.cos(poleAngle), y: Math.sin(poleAngle) };
  const score = (e: Vec2) => (e.x - root.x) * poleDir.x + (e.y - root.y) * poleDir.y;
  if (score(e2) > score(e1)) { const t = e1; e1 = e2; e2 = t; elbowAngle = baseAngle - aInterior; void e2; }
  void interior;
  const elbow = e1;
  let aAngle = elbowAngle;
  let bAngle = aimAngle(elbow, clampedTarget);
  if (limits?.["a"] ) aAngle = clampAngleLimits(aAngle, limits["a"]);
  if (limits?.["b"] ) bAngle = clampAngleLimits(bAngle, limits["b"]);
  // keep elbow/end consistent with the (possibly clamped) angles
  const solvedElbow = elbowPos(aAngle);
  const solvedEnd = { x: solvedElbow.x + Math.cos(bAngle) * l2, y: solvedElbow.y + Math.sin(bAngle) * l2 };
  const limited = Math.hypot(solvedEnd.x - clampedTarget.x, solvedEnd.y - clampedTarget.y) > 1e-4;
  return limited
    ? { elbow: solvedElbow, end: solvedEnd, aAngle, bAngle, reachable: false, dist }
    : { elbow, end: clampedTarget, aAngle, bAngle, reachable, dist };
}
/** FABRIK for an N-bone chain. Returns new points (root pinned), success, end error. */
export function solveFABRIK(initial: Vec2[], lengths: number[], target: Vec2, opts: { iterations?: number; tolerance?: number } = {}): { points: Vec2[]; success: boolean; error: number } {
  const pts = initial.map((p) => ({ ...p }));
  if (pts.length > 0 && lengths.length !== pts.length - 1) throw new Error(`FABRIK needs ${pts.length - 1} lengths, got ${lengths.length}`);
  if (pts.length === 0) return { points: pts, success: false, error: Infinity };
  const root = pts[0]!;
  const total = lengths.reduce((a, b) => a + b, 0);
  const toTarget = sub(target, root); const d = len(toTarget);
  if (d > total) {
    const dir = norm(toTarget); let cur = { ...root };
    pts[0] = cur;
    lengths.forEach((L, i) => { const nx = { x: cur.x + dir.x * L, y: cur.y + dir.y * L }; pts[i + 1] = nx; cur = nx; });
    return { points: pts, success: false, error: d - total };
  }
  const tol = opts.tolerance ?? 1e-4, maxIter = opts.iterations ?? 24;
  let error = Infinity;
  for (let iter = 0; iter < maxIter; iter++) {
    pts[pts.length - 1] = { ...target };
    for (let i = pts.length - 2; i >= 0; i--) {
      const dirv = sub(pts[i]!, pts[i + 1]!); const dist = len(dirv) || 1e-9;
      const r = lengths[i]!;
      pts[i] = { x: pts[i + 1]!.x + (dirv.x / dist) * r, y: pts[i + 1]!.y + (dirv.y / dist) * r };
    }
    pts[0] = { ...root };
    for (let i = 1; i < pts.length; i++) {
      const dirv = sub(pts[i]!, pts[i - 1]!); const dist = len(dirv) || 1e-9;
      const r = lengths[i - 1]!;
      pts[i] = { x: pts[i - 1]!.x + (dirv.x / dist) * r, y: pts[i - 1]!.y + (dirv.y / dist) * r };
    }
    const end = pts[pts.length - 1]!;
    error = Math.hypot(end.x - target.x, end.y - target.y);
    if (error <= tol) break;
  }
  return { points: pts, success: error <= tol * 10, error };
}
/** Look-at: world angle a bone must have to aim its +X at target. */
export function solveLookAt(from: Vec2, target: Vec2, parentWorldAngle = 0): number {
  return wrapAngle(aimAngle(from, target) - parentWorldAngle);
}
export { perp };

export interface IkTarget { bone: string; point: "tip" | "origin"; pos: Vec2 }
/** Bone chain from root (exclusive) to the named bone (inclusive). */
export function boneChain(rig: Rig, boneName: string): string[] {
  const chain: string[] = [];
  let cur: string | undefined = boneName;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    chain.unshift(cur);
    cur = rig.bones.get(cur)?.parent ?? undefined;
  }
  return chain;
}
/**
 * CCD IK: iteratively rotate each bone in the chain (tip→root) toward the
 * target point, respecting per-bone angle limits from rig params.
 */
export function solveCCD(rig: Rig, pose: Pose, targets: IkTarget[], opts: { iterations?: number; tolerance?: number; rootMat?: Mat3 } = {}): Pose {
  const work: Pose = JSON.parse(JSON.stringify(pose)) as Pose;
  const limits = rig.def.params["limits"] as Record<string, [number, number]> | undefined;
  const iterations = opts.iterations ?? 10;
  const tolerance = opts.tolerance ?? 1e-3;
  for (let iter = 0; iter < iterations; iter++) {
    const now = solveFK(rig, work, opts.rootMat);
    if (targets.every((t) => { const b = now[t.bone]; return !b || Math.hypot(b[t.point].x - t.pos.x, b[t.point].y - t.pos.y) <= tolerance; })) break;
    for (const target of targets) {
      const chain = boneChain(rig, target.bone);
      for (let ci = chain.length - 1; ci >= 0; ci--) {
        const boneName = chain[ci]!;
        if (boneName === rig.rootName) continue;
        const fk = solveFK(rig, work, opts.rootMat);
        const bone = fk[boneName];
        const effBone = fk[target.bone];
        if (!bone || !effBone) continue;
        const effPos = target.point === "tip" ? effBone.tip : effBone.origin;
        const aEff = Math.atan2(effPos.y - bone.origin.y, effPos.x - bone.origin.x);
        const aTgt = Math.atan2(target.pos.y - bone.origin.y, target.pos.x - bone.origin.x);
        let delta = aTgt - aEff;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta < -Math.PI) delta += 2 * Math.PI;
        const cur = work[boneName] ?? {};
        let nextRot = (cur.rot ?? 0) + delta;
        const lim = limits?.[boneName];
        if (lim) nextRot = clampAngleLimits(nextRot, lim);
        work[boneName] = { ...cur, rot: nextRot };
      }
    }
  }
  return work;
}
/**
 * Priority full-body IK: targets are listed highest-priority first
 * (feet > hands > head). Lower-priority targets solve first; the final
 * pass re-solves in priority order so high-priority points (planted feet)
 * win any conflict with reaching hands/head.
 */
export function solvePriorityIK(rig: Rig, pose: Pose, targets: IkTarget[], opts: { iterations?: number } = {}): Pose {
  let work = pose;
  const perTarget = Math.max(2, Math.round((opts.iterations ?? 10) / 2));
  for (const target of [...targets].reverse()) work = solveCCD(rig, work, [target], { iterations: perTarget });
  for (const target of targets) work = solveCCD(rig, work, [target], { iterations: perTarget });
  return work;
}
