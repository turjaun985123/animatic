export { autoWeights, deformLBS, deformFFD, distToSegment, type BoneSegment, type FfdLattice } from "@animatic/core";
import { autoWeights as autoWeightsCore, type BoneSegment } from "@animatic/core";
import type { Vec2 } from "@animatic/core";
import type { Rig } from "./rig.js";
import { solveFK, type Pose } from "./rig.js";
import type { Mat3 } from "@animatic/core";

/** Bone world/rest segment pairs for a rig pose (for weight painting). */
export function boneSegmentsAt(rig: Rig, pose: Pose = {}, rootMat: Mat3 = [1, 0, 0, 1, 0, 0]): BoneSegment[] {
  const fk = solveFK(rig, pose, rootMat);
  return rig.def.rig.bones.filter((b) => (b.length ?? 0) > 0).map((b) => ({
    name: b.name, from: fk[b.name]!.origin, to: fk[b.name]!.tip,
  }));
}
/** Auto-paint skin weights for points in character-local space (rest pose). */
export function paintWeights(points: readonly Vec2[], rig: Rig, pose: Pose = {}): { bones: string[]; weights: number[][] } {
  const segments = boneSegmentsAt(rig, pose);
  return { bones: segments.map((s) => s.name), weights: autoWeightsCore(points, segments) };
}
