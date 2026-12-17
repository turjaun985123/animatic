import { clampNum, deg, wrapAngle, smoothstep, type Vec2 } from "@animatic/core";
import { roleBone, solveTwoBoneIK, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, resolveFps, resolveIntensity, styleParams, personalityFx, type CharSample, type GenOptions, type MotionOutput } from "./types.js";

export interface DistanceProfile { duration: number; distanceAt: (t: number) => number; speedAt: (t: number) => number }
/** Trapezoidal speed profile (smooth accel/decel) whose integral is exactly `distance`. */
export function distanceProfile(distance: number, cruiseSpeed: number, accelTime?: number): DistanceProfile {
  const target = Math.max(0, distance);
  const a = accelTime ?? Math.min(0.45, Math.max(0.08, 60 / Math.max(1, cruiseSpeed)));
  const speedShape = (t: number, T: number) => smoothstep(0, a, t) * (1 - smoothstep(Math.max(0, T - a), T, t));
  const integrate = (T: number, upto: number) => {
    const steps = Math.max(8, Math.round(upto * 240));
    let sum = 0;
    for (let i = 0; i < steps; i++) { const t = (upto * (i + 0.5)) / steps; sum += speedShape(t, T); }
    return (sum * upto) / steps;
  };
  let lo = target / Math.max(1e-6, cruiseSpeed) * 0.5, hi = Math.max(lo * 2, target / Math.max(1e-6, cruiseSpeed) * 2 + a * 2);
  for (let iter = 0; iter < 48; iter++) {
    const mid = (lo + hi) / 2;
    if (cruiseSpeed * integrate(mid, mid) < target) lo = mid; else hi = mid;
  }
  const T = (lo + hi) / 2;
  return {
    duration: T,
    distanceAt: (t) => cruiseSpeed * integrate(T, clampNum(t, 0, T)),
    speedAt: (t) => cruiseSpeed * speedShape(clampNum(t, 0, T), T),
  };
}
export type LocomotionKind = "walk" | "run" | "sneak" | "hop";
export interface LocomotionOptions extends GenOptions {
  distance: number; speed?: number; strideLength?: number;
  direction?: 1 | -1; start?: Vec2; kind?: LocomotionKind;
  /** Ground heightfield polyline [[x,y],...] in world coords (slopes/stairs). */
  groundPolyline?: Array<[number, number]>;
}
interface Preset { speedF: number; strideLegF: number; bobLegF: number; leanDeg: number; armAmpDeg: number; liftLegF: number; hipFactor: number; elbowDeg: number; crouchDeg: number }
const PRESETS: Record<LocomotionKind, Preset> = {
  walk: { speedF: 0.85, strideLegF: 0.78, bobLegF: 0.035, leanDeg: 6, armAmpDeg: 20, liftLegF: 0.22, hipFactor: 1, elbowDeg: 12, crouchDeg: 0 },
  run: { speedF: 2.1, strideLegF: 1.3, bobLegF: 0.07, leanDeg: 15, armAmpDeg: 42, liftLegF: 0.42, hipFactor: 1, elbowDeg: 55, crouchDeg: 0 },
  sneak: { speedF: 0.5, strideLegF: 0.62, bobLegF: 0.015, leanDeg: 20, armAmpDeg: 8, liftLegF: 0.1, hipFactor: 0.8, elbowDeg: 30, crouchDeg: 22 },
  hop: { speedF: 1.25, strideLegF: 1.05, bobLegF: 0, leanDeg: 10, armAmpDeg: 25, liftLegF: 0.3, hipFactor: 0.94, elbowDeg: 35, crouchDeg: 8 },
};
function footCycle(phaseSteps: number, sideOffset: number, stepLen: number, liftH: number, synced: boolean): { along: number; lift: number } {
  const cycle = phaseSteps * 0.5 + (synced ? 0 : sideOffset);
  const u = cycle - Math.floor(cycle);
  if (u < 0.5) { const f = u * 2; return { along: stepLen * (0.5 - f), lift: 0 }; }
  const s = (u - 0.5) * 2;
  const eased = s * s * (3 - 2 * s);
  return { along: stepLen * (-0.5 + eased), lift: liftH * Math.sin(Math.PI * clampNum(s, 0, 1)) };
}
export function locomotion(charId: string, rig: Rig, opts: LocomotionOptions): MotionOutput {
  const kind = opts.kind ?? "walk";
  const P = PRESETS[kind];
  const H = rig.def.height;
  const legLen = (rig.def.params["legLen"] as number) ?? H * 0.46;
  const thighL = (rig.def.params["thigh"] as number) ?? legLen * 0.52;
  const shinL = (rig.def.params["shin"] as number) ?? legLen * 0.48;
  const hipHalf = (rig.def.params["hipHalf"] as number) ?? H * 0.045;
  const dir = opts.direction ?? 1;
  const start = opts.start ?? { x: 0, y: 0 };
  const fx = personalityFx(opts);
  const speed = (opts.speed ?? H * P.speedF) * fx.speedMul;
  const stepLen = opts.strideLength ?? legLen * P.strideLegF;
  const intensity = resolveIntensity(opts) * fx.intensityMul;
  const sp = styleParams(opts.style);
  const profile = distanceProfile(Math.abs(opts.distance), speed);
  const duration = profile.duration / Math.max(0.2, opts.speed && opts.strideLength === undefined ? (opts.speed ? 1 : 1) : 1) * (opts.speed ? 1 : 1);
  void duration;
  const totalDur = profile.duration;
  const synced = kind === "hop";
  const bones = {
    hips: roleBone(rig, "hips"), torso: roleBone(rig, "torso"), head: roleBone(rig, "head"),
    thighL: roleBone(rig, "thigh_L"), shinL: roleBone(rig, "shin_L"), footL: roleBone(rig, "foot_L"),
    thighR: roleBone(rig, "thigh_R"), shinR: roleBone(rig, "shin_R"), footR: roleBone(rig, "foot_R"),
    upL: roleBone(rig, "upperArm_L"), foL: roleBone(rig, "forearm_L"),
    upR: roleBone(rig, "upperArm_R"), foR: roleBone(rig, "forearm_R"),
  };
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const groundAt = (x: number): number => {
    const line = opts.groundPolyline;
    if (!line || !line.length) return start.y;
    if (x <= line[0]![0]) return line[0]![1];
    for (let i = 1; i < line.length; i++) {
      if (x <= line[i]![0]) {
        const [x0, y0] = line[i - 1]!, [x1, y1] = line[i]!;
        const u = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
        return y0 + (y1 - y0) * u;
      }
    }
    return line[line.length - 1]![1];
  };
  const sample = (t: number): CharSample => {
    const dist = profile.distanceAt(t);
    const phaseSteps = stepLen > 0 ? dist / stepLen : 0;
    const rootX = start.x + dir * dist;
    const cyclePhase = phaseSteps * 0.5;
    let bob = -legLen * P.bobLegF * (0.5 - 0.5 * Math.cos(4 * Math.PI * cyclePhase));
    let hopY = 0, hopSquash = 0;
    if (kind === "hop") {
      const u = cyclePhase - Math.floor(cyclePhase);
      hopY = -legLen * 0.32 * Math.sin(Math.PI * clampNum(u, 0, 1));
      hopSquash = u > 0.85 ? 0.12 * Math.sin((u - 0.85) / 0.15 * Math.PI * 0.5) : 0;
    }
    const hipsOff = dir * deg(P.leanDeg + fx.leanDeg) * intensity;
    const torsoOff = dir * deg(P.crouchDeg) * intensity;
    const fcL0 = footCycle(phaseSteps, 0, stepLen, legLen * P.liftLegF, synced);
    const fcR0 = footCycle(phaseSteps, 0.5, stepLen, legLen * P.liftLegF, synced);
    // Blend in/out over the first/last step in WORLD space: a planted foot stays
    // world-fixed at the standing spot until it lifts, travels through the air,
    // and lands on its cycle position — no seam pop or slide when chained.
    const totalDist = Math.abs(opts.distance);
    const blendSpan = Math.max(1, stepLen * 1.2);
    const blendB = smoothstep(0, blendSpan, dist) * (1 - smoothstep(Math.max(0, totalDist - blendSpan), totalDist, dist));
    const stanceAlong = Math.max(fcL0.lift <= 0 ? Math.abs(fcL0.along) : 0, fcR0.lift <= 0 ? Math.abs(fcR0.along) : 0);
    let hipH = Math.sqrt(Math.max(legLen * legLen * 0.3, legLen * legLen - stanceAlong * stanceAlong)) * 0.985 * P.hipFactor;
    if (kind === "hop") hipH = legLen * 0.9 * P.hipFactor;
    let hipY = start.y - hipH + bob + hopY;
    let rootBaseY = start.y + (legLen - hipH) + bob + hopY;
    if (kind !== "hop") {
      // Guarantee planted targets reachable from the IK's assumed hip point
      // (no IK-clamp wobble = no foot slide): lower the hip just enough that
      // assumed-hip -> planted-ankle <= leg length.
      let adj = 0;
      for (const fc of [fcL0, fcR0]) {
        if (fc.lift > 0) continue;
        const d = Math.hypot(dir * fc.along, groundAt(rootX + dir * fc.along) - hipY);
        adj = Math.max(adj, d - legLen * 0.999);
      }
      if (adj > 0) { hipY += adj; rootBaseY += adj; }
    }
    const hipsW = -Math.PI / 2 + hipsOff;
    const torsoW = hipsW + torsoOff;
    const pose: CharSample["bones"] = {};
    pose[bones.hips] = { rot: hipsOff };
    pose[bones.torso] = { rot: torsoOff };
    pose[bones.head] = { rot: -torsoOff * 0.65 + Math.sin(2 * Math.PI * cyclePhase * 2 + t * 1.7) * deg(2.5) * intensity };
    const pole = Math.atan2(0.45, dir);
    const leg = (side: 0 | 1, thigh: string, shin: string, foot: string, sideSign: number) => {
      const fc = side === 0 ? fcL0 : fcR0;
      const hipJoint: Vec2 = { x: rootX + sideSign * hipHalf, y: hipY };
      let ankle: Vec2 = { x: hipJoint.x + dir * fc.along, y: 0, };
      ankle.y = groundAt(ankle.x) - fc.lift + (kind === "hop" ? hopY : 0);
      if (blendB < 1) {
        const endStandX = (dist < totalDist / 2 ? start.x : start.x + dir * totalDist) + sideSign * hipHalf;
        // sqrt-sin bump with a 6px floor: the foot leaves the ground quickly
        // as the blend starts so the stand->cycle transit happens airborne
        // (no planted-slide in the seam tails where smoothstep is slow).
        const liftBump = Math.sqrt(Math.sin(Math.PI * clampNum(blendB, 0, 1))) * Math.min(20, Math.max(6, Math.abs(ankle.x - endStandX) * 0.45));
        ankle = { x: endStandX + (ankle.x - endStandX) * blendB, y: ankle.y - liftBump };
      }
      const ik = solveTwoBoneIK(hipJoint, thighL, shinL, ankle, pole);
      const thighLocal = wrapAngle(ik.aAngle - hipsW);
      pose[thigh] = { rot: wrapAngle(thighLocal - (rest.get(thigh) ?? 0)) };
      const shinLocal = wrapAngle(ik.bAngle - ik.aAngle);
      pose[shin] = { rot: wrapAngle(shinLocal - (rest.get(shin) ?? 0)) };
      // Foot roll: heel-strike (toe up) -> flat -> toe-off (toe down) in stance; toe-down in swing.
      const baseFootAngle = dir > 0 ? 0 : Math.PI;
      let roll = 0;
      if (fc.lift <= 0 && stepLen > 0) {
        const stanceU = clampNum(0.5 - fc.along / stepLen, 0, 1);
        roll = -dir * deg(24) * (1 - smoothstep(0, 0.25, stanceU)) + dir * deg(32) * smoothstep(0.72, 1, stanceU);
      } else if (stepLen > 0) {
        const swingU = clampNum(0.5 + fc.along / stepLen, 0, 1);
        roll = dir * deg(18) * Math.sin(Math.PI * swingU);
      }
      const footWorld = baseFootAngle + roll;
      pose[foot] = { rot: wrapAngle(wrapAngle(footWorld - ik.bAngle) - (rest.get(foot) ?? 0)) };
      return ik;
    };
    leg(0, bones.thighL, bones.shinL, bones.footL, -1);
    leg(1, bones.thighR, bones.shinR, bones.footR, 1);
    const arm = (side: 0 | 1, up: string, fo: string) => {
      const ph = cyclePhase + (side === 0 ? 0 : 0.5) + 0.25;
      let swing = -Math.sin(2 * Math.PI * ph) * deg(P.armAmpDeg) * intensity;
      if (kind === "hop") { const u = cyclePhase - Math.floor(cyclePhase); swing = -deg(30) * Math.sin(Math.PI * u) * intensity; }
      if (kind === "sneak") swing *= 0.5;
      const upWorld = Math.PI / 2 + swing * dir;
      const upLocal = wrapAngle(upWorld - torsoW);
      pose[up] = { rot: wrapAngle(upLocal - (rest.get(up) ?? 0)) };
      const foWorld = upWorld - dir * deg(P.elbowDeg) * intensity * (0.7 + 0.3 * Math.sin(2 * Math.PI * ph));
      pose[fo] = { rot: wrapAngle(wrapAngle(foWorld - upWorld) - (rest.get(fo) ?? 0)) };
    };
    arm(0, bones.upL, bones.foL);
    arm(1, bones.upR, bones.foR);
    const scaleY = 1 - hopSquash * intensity;
    return {
      root: { x: rootX, y: rootBaseY, rot: 0, scaleX: 1 / Math.sqrt(Math.max(0.4, scaleY)), scaleY },
      bones: pose,
      channels: { gazeX: dir * 0.5 },
    };
  };
  void sp;
  return bakeCharacterMotion(charId, rig, totalDur, sample, opts);
}
export const walkCycle = (charId: string, rig: Rig, opts: LocomotionOptions = { distance: 0 }) => locomotion(charId, rig, { ...opts, kind: "walk" });
export const runCycle = (charId: string, rig: Rig, opts: LocomotionOptions = { distance: 0 }) => locomotion(charId, rig, { ...opts, kind: "run" });
export const sneakCycle = (charId: string, rig: Rig, opts: LocomotionOptions = { distance: 0 }) => locomotion(charId, rig, { ...opts, kind: "sneak" });
export const hopCycle = (charId: string, rig: Rig, opts: LocomotionOptions = { distance: 0 }) => locomotion(charId, rig, { ...opts, kind: "hop" });
export function estimateLocomotionDuration(rig: Rig, kind: LocomotionKind, distance: number, speed?: number): number {
  const P = PRESETS[kind];
  return distanceProfile(Math.abs(distance), speed ?? rig.def.height * P.speedF).duration;
}
export function turnInPlace(charId: string, rig: Rig, opts: GenOptions & { duration?: number; targetDirection?: 1 | -1; start?: Vec2 } = {}): MotionOutput {
  const duration = (opts.duration ?? 1.2) / Math.max(0.2, opts.speed ?? 1);
  const target = opts.targetDirection ?? -1;
  const start = opts.start ?? { x: 0, y: 0 };
  const H = rig.def.height;
  const thighL = roleBone(rig, "thigh_L"), thighR = roleBone(rig, "thigh_R");
  const shinL = roleBone(rig, "shin_L"), shinR = roleBone(rig, "shin_R");
  const head = roleBone(rig, "head");
  const fps = resolveFps(opts);
  void fps;
  const steps = Math.max(2, Math.round(duration * 2.2));
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const u = smoothstep(0, duration, t);
    const stepPh = (t / duration) * steps;
    const liftL = Math.max(0, Math.sin(stepPh * Math.PI * 2)) * deg(30);
    const liftR = Math.max(0, Math.sin(stepPh * Math.PI * 2 + Math.PI)) * deg(30);
    return {
      root: { x: start.x, y: start.y, rot: 0, scaleX: target > 0 ? 1 : 1 - 2 * u },
      bones: {
        [thighL]: { rot: -liftL }, [thighR]: { rot: -liftR },
        [shinL]: { rot: liftL * 0.8 }, [shinR]: { rot: liftR * 0.8 },
        [head]: { rot: Math.sin(stepPh * Math.PI) * deg(4) },
      },
      channels: { gazeX: (target > 0 ? 1 : -1) * 0.6 * u },
    };
  }, opts);
  void H;
}
