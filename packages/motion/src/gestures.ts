import { deg, clampNum, SimplexNoise, smoothstep, wrapAngle, normalizeTransform, transformToMat, type Vec2 } from "@animatic/core";
import { roleBone, solveFK, solveTwoBoneIK, type Rig, type Pose } from "@animatic/rig";
import { bakeCharacterMotion, samplePoseKeys, styleParams, resolveIntensity, personalityFx, type CharSample, type GenOptions, type MotionOutput, type PoseKeyFrame } from "./types.js";
import { turnInPlace } from "./locomotion.js";

export interface ActionOptions extends GenOptions { start?: Vec2; duration?: number; height?: number; seatHeight?: number; writing?: boolean }
interface ArmSpec { upperWorldDeg: number; foreWorldDeg: number }
/** Convert desired world arm angles (deg, screen: 0=right,90=down,-90=up) to bone rot offsets for a side. */
function armOffsets(rig: Rig, side: "L" | "R", spec: ArmSpec, torsoWorldDeg = -90): Pose {
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const upName = roleBone(rig, `upperArm_${side}`), foName = roleBone(rig, `forearm_${side}`);
  return {
    [upName]: { rot: deg(spec.upperWorldDeg - torsoWorldDeg) - (rest.get(upName) ?? 0) },
    [foName]: { rot: deg(spec.foreWorldDeg - spec.upperWorldDeg) - (rest.get(foName) ?? 0) },
  };
}
function mergePose(...ps: Pose[]): Pose { const out: Pose = {}; for (const p of ps) Object.assign(out, p); return out; }
function timed(charId: string, rig: Rig, keys: PoseKeyFrame[], duration: number, opts: ActionOptions, sampleFn?: (t: number, base: CharSample) => CharSample): MotionOutput {
  const sp = styleParams(opts.style);
  const dur = duration * sp.durationScale * personalityFx(opts).durationMul / Math.max(0.2, opts.speed ?? 1);
  const scaled = keys.map((k) => ({ ...k, t: k.t * (dur / duration) }));
  const start = opts.start ?? { x: 0, y: 0 };
  return bakeCharacterMotion(charId, rig, dur, (t) => {
    let s = samplePoseKeys(scaled, t, sp.ease, resolveIntensity(opts) * personalityFx(opts).gestureMul);
    if (!s.root?.x && !s.root?.y) s = { ...s, root: { x: start.x, y: start.y, ...(s.root ?? {}) } };
    else s = { ...s, root: { x: s.root.x ?? start.x, y: s.root.y ?? start.y, ...s.root } };
    if (sampleFn) s = sampleFn(t, s);
    return s;
  }, opts);
}
const rootAt = (start: Vec2, dy = 0, extra: Partial<CharSample["root"]> = {}) => ({ root: { x: start.x, y: start.y + dy, ...extra } });

export function wave(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const up = armOffsets(rig, "R", { upperWorldDeg: -55, foreWorldDeg: -75 });
  const w1 = armOffsets(rig, "R", { upperWorldDeg: -55, foreWorldDeg: -35 });
  const w2 = armOffsets(rig, "R", { upperWorldDeg: -55, foreWorldDeg: -110 });
  const down = mergePose(armOffsets(rig, "R", { upperWorldDeg: 90, foreWorldDeg: 90 }));
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.18, pose: up, ...rootAt(start) },
    { t: 0.34, pose: w1, channels: { brow: 0.7 }, ...rootAt(start) },
    { t: 0.5, pose: w2, ...rootAt(start) },
    { t: 0.66, pose: w1, ...rootAt(start) },
    { t: 0.82, pose: up, ...rootAt(start) },
    { t: 1.0, pose: down, ...rootAt(start) },
  ];
  return timed(charId, rig, keys, opts.duration ?? 1.1, opts);
}
export function point(charId: string, rig: Rig, opts: ActionOptions & { direction?: 1 | -1 } = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const target = dir > 0 ? 0 : 180;
  const fwd = armOffsets(rig, "R", { upperWorldDeg: target, foreWorldDeg: target });
  const cocked = armOffsets(rig, "R", { upperWorldDeg: target + dir * -25, foreWorldDeg: target + dir * 30 });
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.14, pose: cocked, channels: { gazeX: dir * 0.9 }, ...rootAt(start) },
    { t: 0.3, pose: fwd, channels: { gazeX: dir * 0.9, brow: 0.6 }, ...rootAt(start) },
    { t: 0.75, pose: fwd, ...rootAt(start) },
    { t: 1.0, pose: {}, ...rootAt(start) },
  ];
  return timed(charId, rig, keys, opts.duration ?? 0.9, opts);
}
export function shrug(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const pose = mergePose(
    armOffsets(rig, "L", { upperWorldDeg: 125, foreWorldDeg: 55 }),
    armOffsets(rig, "R", { upperWorldDeg: 55, foreWorldDeg: 125 }),
    { [roleBone(rig, "head")]: { rot: deg(6) } },
  );
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.25, pose, channels: { brow: 0.8, mouth: "rest" }, ...rootAt(start, -4 * (rig.def.height / 180)) },
    { t: 0.7, pose, ...rootAt(start, -4 * (rig.def.height / 180)) },
    { t: 1.0, pose: {}, ...rootAt(start) },
  ];
  return timed(charId, rig, keys, opts.duration ?? 0.9, opts);
}
export function nod(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const head = roleBone(rig, "head");
  const d = deg(14);
  const keys: PoseKeyFrame[] = [0, 0.16, 0.32, 0.48, 0.64, 0.8, 1].map((f, i) => ({
    t: f, pose: { [head]: { rot: i % 2 === 0 ? 0 : 0 } }, channels: { brow: 0.4 }, ...rootAt(start, i === 3 ? 0 : 0),
  }));
  // smoother: explicit down-up-down
  const seq: PoseKeyFrame[] = [
    { t: 0, pose: { [head]: { rot: 0 } }, ...rootAt(start) },
    { t: 0.18, pose: { [head]: { rot: d } }, ...rootAt(start, 3) },
    { t: 0.36, pose: { [head]: { rot: -d * 0.4 } }, ...rootAt(start) },
    { t: 0.54, pose: { [head]: { rot: d } }, ...rootAt(start, 3) },
    { t: 0.72, pose: { [head]: { rot: 0 } }, ...rootAt(start) },
    { t: 1, pose: { [head]: { rot: 0 } }, ...rootAt(start) },
  ];
  void keys;
  return timed(charId, rig, seq, opts.duration ?? 0.8, opts);
}
export function headShake(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const head = roleBone(rig, "head");
  const keys: PoseKeyFrame[] = [0.0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 1.0].map((f, i) => ({
    t: f,
    pose: { [head]: { rot: deg([-14, 14][i % 2] ?? 0) } },
    root: { x: start.x, y: start.y, scaleX: 1 - Math.abs(Math.sin(i * Math.PI / 2)) * 0.18 },
    channels: { brow: 0.15 },
  }));
  keys[0] = { t: 0, pose: { [head]: { rot: 0 } }, root: { x: start.x, y: start.y, scaleX: 1 } };
  keys[keys.length - 1] = { t: 1, pose: { [head]: { rot: 0 } }, root: { x: start.x, y: start.y, scaleX: 1 } };
  return timed(charId, rig, keys, opts.duration ?? 0.9, opts);
}
export function jump(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const H = rig.def.height;
  const height = opts.height ?? H * 0.55;
  const thighL = roleBone(rig, "thigh_L"), thighR = roleBone(rig, "thigh_R");
  const shinL = roleBone(rig, "shin_L"), shinR = roleBone(rig, "shin_R");
  const crouch = { [thighL]: { rot: deg(-35) }, [thighR]: { rot: deg(-35) }, [shinL]: { rot: deg(55) }, [shinR]: { rot: deg(55) } };
  const airPose = mergePose(
    { [thighL]: { rot: deg(-18) }, [thighR]: { rot: deg(-18) }, [shinL]: { rot: deg(35) }, [shinR]: { rot: deg(35) } },
    armOffsets(rig, "L", { upperWorldDeg: 130, foreWorldDeg: 150 }), armOffsets(rig, "R", { upperWorldDeg: 50, foreWorldDeg: 30 }),
  );
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.16, pose: crouch, root: { x: start.x, y: start.y + H * 0.09, scaleX: 1.12, scaleY: 0.84 }, channels: { brow: 0.5 } },
    { t: 0.3, pose: airPose, root: { x: start.x, y: start.y - height * 0.8, scaleX: 0.94, scaleY: 1.08 } },
    { t: 0.55, pose: airPose, root: { x: start.x, y: start.y - height, scaleX: 1, scaleY: 1 } },
    { t: 0.72, pose: {}, root: { x: start.x, y: start.y - height * 0.35, scaleX: 0.97, scaleY: 1.04 }, channels: { mouth: "AI" } },
    { t: 0.84, pose: crouch, root: { x: start.x, y: start.y + H * 0.07, scaleX: 1.1, scaleY: 0.86 } },
    { t: 1.0, pose: {}, ...rootAt(start) },
  ];
  const sp = styleParams(opts.style);
  const dur = (opts.duration ?? 0.95) * sp.durationScale / Math.max(0.2, opts.speed ?? 1);
  const scaled = keys.map((k) => ({ ...k, t: k.t * dur }));
  return bakeCharacterMotion(charId, rig, dur, (t) => {
    const base = samplePoseKeys(scaled, t, typeof sp.ease === "string" ? sp.ease : "cubicInOut", resolveIntensity(opts));
    const launch = 0.16 * dur, land = 0.82 * dur;
    const root = { x: start.x, y: start.y, ...(base.root ?? {}) };
    if (t > launch && t < land) {
      const u = (t - launch) / (land - launch);
      root.y = start.y - height * 4 * u * (1 - u);
    }
    return { ...base, root };
  }, opts);
}
export function fall(charId: string, rig: Rig, opts: ActionOptions & { dropHeight?: number } = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const drop = opts.dropHeight ?? rig.def.height * 1.4;
  const g = 1600;
  const duration = opts.duration ?? Math.sqrt((2 * drop) / g);
  const flail = mergePose(armOffsets(rig, "L", { upperWorldDeg: -140, foreWorldDeg: -100 }), armOffsets(rig, "R", { upperWorldDeg: -40, foreWorldDeg: -80 }));
  const land = { [roleBone(rig, "thigh_L")]: { rot: deg(-30) }, [roleBone(rig, "thigh_R")]: { rot: deg(-30) }, [roleBone(rig, "shin_L")]: { rot: deg(45) }, [roleBone(rig, "shin_R")]: { rot: deg(45) } };
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const u = clampNum(t / duration, 0, 1);
    const landed = u > 0.92;
    return {
      root: { x: start.x, y: start.y + drop * u * u * (landed ? 1 : 1), scaleX: landed ? 1.15 : 1, scaleY: landed ? 0.82 : 1 },
      bones: landed ? land : flail,
      channels: { mouth: u > 0.1 && !landed ? "AI" : "rest", brow: landed ? 0.2 : 1 },
    };
  }, opts);
}
function sitStandSample(rig: Rig, start: Vec2, seatHeight: number, downU: number, writing: boolean): CharSample {
  const legLen = (rig.def.params["legLen"] as number) ?? rig.def.height * 0.46;
  const thighL = (rig.def.params["thigh"] as number) ?? legLen * 0.52;
  const shinL = (rig.def.params["shin"] as number) ?? legLen * 0.48;
  const hipHalf = (rig.def.params["hipHalf"] as number) ?? rig.def.height * 0.045;
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  // Feet stay planted at their standing spots; hips descend to seat height and
  // knees bend via IK (no foot slide during sit-down / stand-up).
  const hipHeight = Math.max(legLen * 0.16, legLen - seatHeight * downU - (legLen - legLen) * 0);
  const hipH = downU <= 0 ? legLen : Math.max(legLen * 0.16, legLen - seatHeight * downU);
  void hipHeight;
  const rootY = start.y + (legLen - hipH);
  const hipsOff = deg(7) * downU;
  const torsoOff = deg(11) * downU;
  const hipsW = -Math.PI / 2 + hipsOff;
  const pose: Pose = {};
  pose[roleBone(rig, "hips")] = { rot: hipsOff };
  pose[roleBone(rig, "torso")] = { rot: torsoOff };
  pose[roleBone(rig, "head")] = { rot: deg(14) * downU };
  const pole = Math.atan2(-0.25, 1);
  for (const [side, sideSign] of [["L", -1], ["R", 1]] as const) {
    const hipJoint: Vec2 = { x: start.x + sideSign * hipHalf, y: start.y - hipH };
    const ankle: Vec2 = { x: start.x + sideSign * hipHalf, y: start.y };
    const ik = solveTwoBoneIK(hipJoint, thighL, shinL, ankle, pole);
    const thighName = roleBone(rig, `thigh_${side}`), shinName = roleBone(rig, `shin_${side}`), footName = roleBone(rig, `foot_${side}`);
    pose[thighName] = { rot: wrapAngle(wrapAngle(ik.aAngle - hipsW) - (rest.get(thighName) ?? 0)) };
    pose[shinName] = { rot: wrapAngle(wrapAngle(ik.bAngle - ik.aAngle) - (rest.get(shinName) ?? 0)) };
    pose[footName] = { rot: wrapAngle(wrapAngle(0 - ik.bAngle) - (rest.get(footName) ?? 0)) };
  }
  if (writing && downU > 0) {
    const armPose = mergePose(
      armOffsets(rig, "R", { upperWorldDeg: 58, foreWorldDeg: 22 }, -90 + declamp(toDeg(hipsW + torsoOff))),
      armOffsets(rig, "L", { upperWorldDeg: 70, foreWorldDeg: 45 }, -90 + declamp(toDeg(hipsW + torsoOff))),
    );
    for (const [k, v] of Object.entries(armPose)) pose[k] = { rot: (v.rot ?? 0) * downU };
  }
  return {
    root: { x: start.x, y: rootY, rot: 0, scaleX: 1, scaleY: 1 },
    bones: pose,
    channels: { gazeY: 0.45 * downU },
  };
}
function toDeg(r: number): number { return (r * 180) / Math.PI; }
function declamp(degVal: number): number { return Math.max(-40, Math.min(40, degVal + 90)); }
export function sit(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const seat = opts.seatHeight ?? (rig.def.params["thigh"] as number) ?? rig.def.height * 0.24;
  const sp = styleParams(opts.style);
  const dur = (opts.duration ?? 1.0) * sp.durationScale / Math.max(0.2, opts.speed ?? 1);
  return bakeCharacterMotion(charId, rig, dur, (t) => {
    const downU = smoothstep(0, dur * 0.55, t);
    return sitStandSample(rig, start, seat, downU, !!opts.writing);
  }, opts);
}
export function stand(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const seat = opts.seatHeight ?? (rig.def.params["thigh"] as number) ?? rig.def.height * 0.24;
  const sp = styleParams(opts.style);
  const dur = (opts.duration ?? 0.9) * sp.durationScale / Math.max(0.2, opts.speed ?? 1);
  return bakeCharacterMotion(charId, rig, dur, (t) => {
    const downU = 1 - smoothstep(0, dur * 0.6, t);
    return sitStandSample(rig, start, seat, downU, false);
  }, opts);
}
export function pickUp(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  // Leg compensation (IK-exact at the bend apex): solve both legs so the
  // ankles stay at their standing world positions while hips/torso bend and
  // the root drops — planted feet cannot slide during the bend.
  const drop = rig.def.height * 0.05;
  const bendCore: Pose = { [roleBone(rig, "hips")]: { rot: deg(18) }, [roleBone(rig, "torso")]: { rot: deg(38) }, [roleBone(rig, "head")]: { rot: deg(12) } };
  const restRot = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const restSolved = solveFK(rig, {}, transformToMat(normalizeTransform({ x: start.x, y: start.y, rot: 0 })));
  const bendSolved = solveFK(rig, bendCore, transformToMat(normalizeTransform({ x: start.x, y: start.y + drop, rot: 0 })));
  const hipsW = bendSolved[roleBone(rig, "hips")]!.rotWorld;
  const legComp: Pose = {};
  for (const side of ["L", "R"] as const) {
    const thighName = roleBone(rig, `thigh_${side}`), shinName = roleBone(rig, `shin_${side}`), footName = roleBone(rig, `foot_${side}`);
    const hipJoint = bendSolved[thighName]!.origin;
    const ankleTarget = restSolved[footName]!.origin;
    const ik = solveTwoBoneIK(hipJoint, bendSolved[thighName]!.length, bendSolved[shinName]!.length, ankleTarget, Math.atan2(0.45, 1));
    legComp[thighName] = { rot: wrapAngle(wrapAngle(ik.aAngle - hipsW) - (restRot.get(thighName) ?? 0)) };
    legComp[shinName] = { rot: wrapAngle(wrapAngle(ik.bAngle - ik.aAngle) - (restRot.get(shinName) ?? 0)) };
    legComp[footName] = { rot: wrapAngle(restSolved[footName]!.rotWorld - ik.bAngle - (restRot.get(footName) ?? 0)) };
  }
  const bend: Pose = mergePose(
    bendCore,
    legComp,
    armOffsets(rig, "R", { upperWorldDeg: 105, foreWorldDeg: 95 }, -90 + 56),
  );
  const carry = mergePose(armOffsets(rig, "R", { upperWorldDeg: 65, foreWorldDeg: 120 }), armOffsets(rig, "L", { upperWorldDeg: 65, foreWorldDeg: 120 }));
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.3, pose: bend, root: { x: start.x, y: start.y + rig.def.height * 0.05 }, channels: { gazeY: 0.8 } },
    { t: 0.45, pose: bend, root: { x: start.x, y: start.y + rig.def.height * 0.05 } },
    { t: 0.7, pose: carry, ...rootAt(start, -2) },
    { t: 1, pose: carry, ...rootAt(start) },
  ];
  return timed(charId, rig, keys, opts.duration ?? 1.2, opts);
}
export function throwAction(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const wind = mergePose({ [roleBone(rig, "torso")]: { rot: deg(-22) } }, armOffsets(rig, "R", { upperWorldDeg: 160, foreWorldDeg: 200 }, -90 - 22));
  const release = mergePose({ [roleBone(rig, "torso")]: { rot: deg(20) } }, armOffsets(rig, "R", { upperWorldDeg: -10, foreWorldDeg: 10 }, -90 + 20));
  const follow = mergePose({ [roleBone(rig, "torso")]: { rot: deg(8) } }, armOffsets(rig, "R", { upperWorldDeg: 70, foreWorldDeg: 80 }, -90 + 8));
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: carryPose(rig), ...rootAt(start) },
    { t: 0.3, pose: wind, ...rootAt(start), },
    { t: 0.48, pose: release, channels: { brow: 0.6 }, ...rootAt(start) },
    { t: 0.62, pose: follow, ...rootAt(start) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  const out = timed(charId, rig, keys, opts.duration ?? 0.9, opts);
  out.events.push({ t: out.duration * 0.48, name: "release" });
  return out;
}
function carryPose(rig: Rig): Pose {
  return mergePose(armOffsets(rig, "R", { upperWorldDeg: 65, foreWorldDeg: 120 }), armOffsets(rig, "L", { upperWorldDeg: 65, foreWorldDeg: 120 }));
}
export function clap(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const open = mergePose(armOffsets(rig, "L", { upperWorldDeg: 45, foreWorldDeg: -5 }), armOffsets(rig, "R", { upperWorldDeg: 135, foreWorldDeg: 185 }));
  const shut = mergePose(armOffsets(rig, "L", { upperWorldDeg: 20, foreWorldDeg: 25 }), armOffsets(rig, "R", { upperWorldDeg: 160, foreWorldDeg: 155 }));
  const keys: PoseKeyFrame[] = [{ t: 0, pose: open, ...rootAt(start) }];
  const n = 4;
  for (let i = 0; i < n; i++) {
    keys.push({ t: (i + 0.5) / n, pose: shut, ...rootAt(start) });
    keys.push({ t: (i + 1) / n, pose: open, channels: { brow: 0.5 }, ...rootAt(start) });
  }
  return timed(charId, rig, keys, opts.duration ?? 1.0, opts);
}
export function surprisePop(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const arms = mergePose(armOffsets(rig, "L", { upperWorldDeg: -135, foreWorldDeg: -110 }), armOffsets(rig, "R", { upperWorldDeg: -45, foreWorldDeg: -70 }));
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.12, pose: {}, root: { x: start.x, y: start.y + 4, scaleY: 0.88, scaleX: 1.1 }, channels: { brow: 0.2 } },
    { t: 0.28, pose: arms, root: { x: start.x, y: start.y - 10, scaleY: 1.12, scaleX: 0.94 }, channels: { brow: 1, mouth: "AI", jaw: 0.7 } },
    { t: 0.45, pose: arms, root: { x: start.x, y: start.y - 4, scaleY: 0.96, scaleX: 1.04 } },
    { t: 0.7, pose: {}, root: { x: start.x, y: start.y, scaleY: 1.02, scaleX: 0.99 }, channels: { brow: 0.4, jaw: 0.1 } },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  return timed(charId, rig, keys, opts.duration ?? 0.8, opts);
}
export function fearShake(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const noise = new SimplexNoise(opts.seed ?? 99);
  const head = roleBone(rig, "head"), torso = roleBone(rig, "torso");
  const duration = opts.duration ?? 0.9;
  return bakeCharacterMotion(charId, rig, duration, (t) => ({
    root: { x: start.x + noise.noise1D(t * 18, 3) * 2.2, y: start.y, rot: noise.noise1D(t * 18, 7) * deg(1.6) },
    bones: { [head]: { rot: noise.noise1D(t * 22, 11) * deg(4) }, [torso]: { rot: noise.noise1D(t * 20, 5) * deg(2.5) } },
    channels: { brow: 1, mouth: "teeth", jaw: 0.25 },
  }), opts);
}
export function dance(charId: string, rig: Rig, opts: ActionOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const duration = opts.duration ?? 2.4;
  const intensity = resolveIntensity(opts);
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const beat = (2 * Math.PI * t * 2) / duration * 2; // 4 beats over duration
    const sway = Math.sin(beat) * intensity;
    const armL = armOffsets(rig, "L", { upperWorldDeg: 140 + sway * 45, foreWorldDeg: 100 + sway * 30 });
    const armR = armOffsets(rig, "R", { upperWorldDeg: 40 - sway * 45, foreWorldDeg: 80 - sway * 30 });
    const tapL = Math.max(0, Math.sin(beat)) * deg(18) * intensity;
    const tapR = Math.max(0, Math.sin(beat + Math.PI)) * deg(18) * intensity;
    return {
      root: { x: start.x + sway * 6 * (rig.def.height / 180), y: start.y - Math.abs(Math.sin(beat)) * 5, rot: sway * deg(3), scaleY: 1 + Math.abs(Math.sin(beat * 2)) * 0.03 },
      bones: {
        ...armL, ...armR,
        [roleBone(rig, "hips")]: { rot: sway * deg(7) },
        [roleBone(rig, "head")]: { rot: -sway * deg(6) },
        [roleBone(rig, "thigh_L")]: { rot: -tapL }, [roleBone(rig, "thigh_R")]: { rot: -tapR },
        [roleBone(rig, "shin_L")]: { rot: tapL * 0.7 }, [roleBone(rig, "shin_R")]: { rot: tapR * 0.7 },
      },
      channels: { brow: 0.6 + 0.2 * Math.sin(beat * 2), gazeX: sway * 0.5 },
    };
  }, opts);
}
export const ACTION_NAMES = ["wave", "point", "shrug", "nod", "headShake", "jump", "fall", "sit", "stand", "pickUp", "pickup", "throw", "clap", "dance", "surprisePop", "surprise-pop", "fearShake", "fear-shake", "turnInPlace"] as const;
export function generateAction(name: string, charId: string, rig: Rig, opts: ActionOptions & { direction?: 1 | -1; dropHeight?: number } = {}): MotionOutput {
  switch (name) {
    case "wave": return wave(charId, rig, opts);
    case "point": return point(charId, rig, opts);
    case "shrug": return shrug(charId, rig, opts);
    case "nod": return nod(charId, rig, opts);
    case "headShake": case "head-shake": return headShake(charId, rig, opts);
    case "jump": return jump(charId, rig, opts);
    case "fall": return fall(charId, rig, opts);
    case "sit": return sit(charId, rig, opts);
    case "stand": return stand(charId, rig, opts);
    case "pickUp": case "pickup": case "pick-up": return pickUp(charId, rig, opts);
    case "throw": return throwAction(charId, rig, opts);
    case "clap": return clap(charId, rig, opts);
    case "dance": return dance(charId, rig, opts);
    case "surprisePop": case "surprise-pop": return surprisePop(charId, rig, opts);
    case "fearShake": case "fear-shake": return fearShake(charId, rig, opts);
    case "turnInPlace": case "turn-in-place": return turnInPlace(charId, rig, opts);
    default: throw new Error(`Unknown action "${name}". Available: ${ACTION_NAMES.join(", ")}`);
  }
}

