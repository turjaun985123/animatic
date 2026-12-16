import { clampNum, deg, smoothstep, type Vec2 } from "@animatic/core";
import { roleBone, blendPoses, type Pose, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, resolveIntensity, type CharSample, type GenOptions, type MotionOutput } from "./types.js";

export interface Trajectory { duration: number; posAt: (t: number) => Vec2; velAt: (t: number) => Vec2 }
/** Parabolic jump from A to B in T seconds with given apex height above the chord. */
export function jumpTrajectory(from: Vec2, to: Vec2, duration: number, apexHeight: number): Trajectory {
  return {
    duration,
    posAt: (t: number) => {
      const u = clampNum(t / duration, 0, 1);
      const x = from.x + (to.x - from.x) * u;
      const yChord = from.y + (to.y - from.y) * u;
      return { x, y: yChord - 4 * apexHeight * u * (1 - u) };
    },
    velAt: (t: number) => {
      const u = clampNum(t / duration, 0, 1);
      return {
        x: (to.x - from.x) / duration,
        y: (to.y - from.y) / duration - (4 * apexHeight * (1 - 2 * u)) / duration,
      };
    },
  };
}
/** Ballistic throw: initial velocity that lands exactly on target after T seconds. */
export function throwTrajectory(from: Vec2, target: Vec2, duration: number, gravity = 1400): Trajectory & { initialVelocity: Vec2 } {
  const vx = (target.x - from.x) / duration;
  const vy = (target.y - from.y) / duration - 0.5 * gravity * duration;
  return {
    duration,
    initialVelocity: { x: vx, y: vy },
    posAt: (t: number) => ({ x: from.x + vx * t, y: from.y + vy * t + 0.5 * gravity * t * t }),
    velAt: (t: number) => ({ x: vx, y: vy + gravity * t }),
  };
}
export interface JumpToOptions extends GenOptions { from?: Vec2; to: Vec2; duration?: number; apexHeight?: number }
function legCrouch(rig: Rig, amount: number): Pose {
  const pose: Pose = {};
  for (const side of ["L", "R"] as const) {
    pose[roleBone(rig, `thigh_${side}`)] = { rot: deg(-38) * amount };
    pose[roleBone(rig, `shin_${side}`)] = { rot: deg(52) * amount };
  }
  return pose;
}
/** Jump from current ground point to a target point (root follows the solved parabola). */
export function jumpTo(charId: string, rig: Rig, opts: JumpToOptions & { start?: Vec2 }): MotionOutput {
  const from = opts.start ?? opts.from ?? { x: 0, y: 0 };
  const duration = opts.duration ?? 1.1;
  const apex = opts.apexHeight ?? rig.def.height * 0.4;
  const traj = jumpTrajectory(from, opts.to, duration, apex);
  const intensity = resolveIntensity(opts);
  const head = roleBone(rig, "head");
  const torso = roleBone(rig, "torso");
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const u = clampNum(t / duration, 0, 1);
    const crouchIn = 1 - smoothstep(0.02, 0.22, u);
    const crouchOut = smoothstep(0.78, 0.98, u);
    const crouch = Math.max(crouchIn, crouchOut) * intensity;
    const legPose: Pose = { ...legCrouch(rig, crouch), [torso]: { rot: deg(8) * crouch }, [head]: { rot: deg(-4) * crouch } };
    const p = traj.posAt(t);
    // root.y is the ground-point track: subtract chord deviation is already in posAt (apex up).
    return {
      root: { x: p.x, y: p.y, rot: 0, scaleX: 1 + crouch * 0.08, scaleY: 1 - crouch * 0.1 },
      bones: legPose,
    } as CharSample;
  }, opts);
}
export interface ThrowToOptions extends GenOptions { start?: Vec2; target: Vec2; duration?: number; gravity?: number }
interface ThrowPoseSpec { torso: number; upperArmDeg: number; foreDeg: number }
/** Throw: windup → release (event) → follow-through, arm tracked from the solved release pose. */
export function throwTo(charId: string, rig: Rig, opts: ThrowToOptions): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const duration = opts.duration ?? 1;
  const gravity = opts.gravity ?? 1400;
  const dir: 1 | -1 = opts.target.x >= start.x ? 1 : -1;
  const torso = roleBone(rig, "torso");
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const armPose = (spec: ThrowPoseSpec): Pose => {
    const torsoWorldDeg = -90 + spec.torso;
    const upName = roleBone(rig, "upperArm_R"), foName = roleBone(rig, "forearm_R");
    return {
      [torso]: { rot: deg(spec.torso) },
      [upName]: { rot: deg(spec.upperArmDeg - torsoWorldDeg) - (rest.get(upName) ?? 0) },
      [foName]: { rot: deg(spec.foreDeg - spec.upperArmDeg) - (rest.get(foName) ?? 0) },
    };
  };
  const windup = armPose({ torso: -20 * dir, upperArmDeg: dir > 0 ? 150 : 30, foreDeg: dir > 0 ? 195 : -15 });
  const releasePose = armPose({ torso: 18 * dir, upperArmDeg: dir > 0 ? -15 : 195, foreDeg: dir > 0 ? 5 : 175 });
  const follow = armPose({ torso: 8 * dir, upperArmDeg: dir > 0 ? 65 : 115, foreDeg: dir > 0 ? 80 : 100 });
  const handStart: Vec2 = { x: start.x + dir * rig.def.height * 0.2, y: start.y - rig.def.height * 0.62 };
  const traj = throwTrajectory(handStart, opts.target, duration * 0.55, gravity);
  const out = bakeCharacterMotion(charId, rig, duration, (t) => {
    const releaseT = duration * 0.45;
    let bones: Pose;
    if (t < releaseT * 0.6) bones = blendPoses({}, windup, smoothstep(0, releaseT * 0.6, t));
    else if (t < releaseT) bones = blendPoses(windup, releasePose, smoothstep(releaseT * 0.6, releaseT, t));
    else bones = blendPoses(releasePose, follow, smoothstep(releaseT, Math.min(duration, releaseT + 0.25), t));
    return { root: { x: start.x, y: start.y }, bones };
  }, opts);
  out.events.push({ t: duration * 0.45, name: "release" });
  void traj;
  return out;
}
export { throwTrajectory as ballisticTrajectory };
