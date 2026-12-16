import { deg, scalarTrack, type Track, type Vec2 } from "@animatic/core";
import { blendPoses, roleBone, type Pose, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, samplePoseKeys, styleParams, resolveIntensity, type CharSample, type GenOptions, type MotionOutput, type PoseKeyFrame } from "./types.js";

export interface CombatOptions extends GenOptions { start?: Vec2; duration?: number; direction?: 1 | -1; distance?: number }
function timedPose(rig: Rig): { rest: Map<string, number>; pose: (specs: Record<string, { upper: number; fore: number }>, torsoDeg?: number) => Pose } {
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const arm = (side: "L" | "R", upperWorldDeg: number, foreWorldDeg: number, torsoWorldDeg = -90): Pose => {
    const up = roleBone(rig, `upperArm_${side}`), fo = roleBone(rig, `forearm_${side}`);
    return {
      [up]: { rot: deg(upperWorldDeg - torsoWorldDeg) - (rest.get(up) ?? 0) },
      [fo]: { rot: deg(foreWorldDeg - upperWorldDeg) - (rest.get(fo) ?? 0) },
    };
  };
  return {
    rest,
    pose: (specs, torsoDeg = 0) => {
      const out: Pose = { [roleBone(rig, "torso")]: { rot: deg(torsoDeg) } };
      for (const [side, spec] of Object.entries(specs) as Array<["L" | "R", { upper: number; fore: number }]>) {
        Object.assign(out, arm(side, spec.upper, spec.fore, -90 + torsoDeg));
      }
      return out;
    },
  };
}
function combatOut(charId: string, rig: Rig, keys: PoseKeyFrame[], duration: number, opts: CombatOptions, start: Vec2): MotionOutput {
  const sp = styleParams(opts.style);
  const dur = duration * sp.durationScale / Math.max(0.2, opts.speed ?? 1);
  const scaled = keys.map((k) => ({ ...k, t: k.t * (dur / duration) }));
  return bakeCharacterMotion(charId, rig, dur, (t) => {
    const s = samplePoseKeys(scaled, t, sp.ease, resolveIntensity(opts));
    return { ...s, root: { x: s.root?.x ?? start.x, y: s.root?.y ?? start.y, ...(s.root ?? {}) } } as CharSample;
  }, opts);
}
const rootAt = (start: Vec2, dx = 0, dy = 0) => ({ root: { x: start.x + dx, y: start.y + dy } });
export function punch(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const { pose } = timedPose(rig);
  const windup = pose({ R: { upper: dir > 0 ? 140 : 40, fore: dir > 0 ? 170 : 10 } }, -14 * dir);
  const extend = pose({ R: { upper: dir > 0 ? 0 : 180, fore: dir > 0 ? 4 : 176 } }, 16 * dir);
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.3, pose: windup, ...rootAt(start, -dir * 6) },
    { t: 0.42, pose: extend, ...rootAt(start, dir * 22), channels: { brow: 0.9 } },
    { t: 0.55, pose: extend, ...rootAt(start, dir * 18) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  const out = combatOut(charId, rig, keys, opts.duration ?? 0.65, opts, start);
  out.events.push({ t: out.duration * 0.42, name: "impact" });
  return out;
}
export function kick(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const { pose, rest } = timedPose(rig);
  void rest;
  const thighR = roleBone(rig, "thigh_R"), shinR = roleBone(rig, "shin_R");
  const chamber: Pose = { ...pose({ R: { upper: 120, fore: 70 } }, -8 * dir), [thighR]: { rot: deg(dir > 0 ? -105 : -75) }, [shinR]: { rot: deg(85) } };
  const extend: Pose = { ...pose({ R: { upper: dir > 0 ? 160 : 20, fore: dir > 0 ? 190 : -10 } }, 10 * dir), [thighR]: { rot: deg(dir > 0 ? -88 : -92) }, [shinR]: { rot: deg(4) } };
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.32, pose: chamber, ...rootAt(start, -dir * 5, 4) },
    { t: 0.48, pose: extend, ...rootAt(start, dir * 16, -4), channels: { brow: 0.8 } },
    { t: 0.62, pose: extend, ...rootAt(start, dir * 12, -2) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  const out = combatOut(charId, rig, keys, opts.duration ?? 0.8, opts, start);
  out.events.push({ t: out.duration * 0.48, name: "impact" });
  return out;
}
export function block(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const { pose } = timedPose(rig);
  const guard = pose({ L: { upper: 55, fore: 115 }, R: { upper: 125, fore: 65 } }, 6);
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.25, pose: guard, ...rootAt(start, 0, 5), channels: { brow: 0.55 } },
    { t: 0.7, pose: guard, ...rootAt(start, 0, 5) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  return combatOut(charId, rig, keys, opts.duration ?? 0.7, opts, start);
}
export function dodge(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const { pose } = timedPose(rig);
  const duck = pose({ L: { upper: 130, fore: 170 }, R: { upper: 50, fore: 10 } }, 22 * dir);
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.25, pose: duck, ...rootAt(start, -dir * 40, 26), channels: { brow: 0.5 } },
    { t: 0.5, pose: duck, ...rootAt(start, -dir * 46, 28) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  return combatOut(charId, rig, keys, opts.duration ?? 0.75, opts, start);
}
export function hitReact(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const { pose } = timedPose(rig);
  const head = roleBone(rig, "head");
  const snap: Pose = { ...pose({ L: { upper: 150, fore: 120 }, R: { upper: 30, fore: 60 } }, -18 * dir), [head]: { rot: deg(-24 * dir) } };
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: snap, ...rootAt(start, -dir * 24, -3), channels: { brow: 1, mouth: "AI" } },
    { t: 0.25, pose: snap, ...rootAt(start, -dir * 30, -2) },
    { t: 0.6, pose: {}, ...rootAt(start, -dir * 10, 2), channels: { brow: 0.4 } },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  const out = combatOut(charId, rig, keys, opts.duration ?? 0.7, opts, start);
  out.events.push({ t: 0, name: "hit" });
  return out;
}
export function knockback(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const dir = opts.direction ?? 1;
  const dist = opts.distance ?? rig.def.height * 1.1;
  const { pose } = timedPose(rig);
  const flail = pose({ L: { upper: -60, fore: -20 }, R: { upper: -120, fore: -80 } }, -26 * dir);
  return bakeCharacterMotion(charId, rig, opts.duration ?? 0.8, (t) => {
    const dur = opts.duration ?? 0.8;
    const u = Math.min(1, t / dur);
    const easeOut = 1 - (1 - u) * (1 - u);
    const windmill = Math.sin(u * Math.PI * 6) * deg(18);
    const bones = blendPoses(flail, {}, easeOut * 0.7);
    for (const k of Object.keys(bones)) if (k.includes("upperArm")) bones[k] = { rot: (bones[k]?.rot ?? 0) + windmill };
    return { root: { x: start.x - dir * dist * easeOut, y: start.y - Math.sin(u * Math.PI) * 14 }, bones };
  }, opts);
}
export function victory(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const { pose } = timedPose(rig);
  const up = pose({ L: { upper: -150, fore: -170 }, R: { upper: -30, fore: -10 } });
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.2, pose: up, ...rootAt(start, 0, -10), channels: { brow: 0.8, mouth: "AI" } },
    { t: 0.45, pose: up, ...rootAt(start, 0, -18) },
    { t: 0.7, pose: up, ...rootAt(start, 0, -8) },
    { t: 1, pose: {}, ...rootAt(start) },
  ];
  return combatOut(charId, rig, keys, opts.duration ?? 1.1, opts, start);
}
export function defeat(charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  const start = opts.start ?? { x: 0, y: 0 };
  const { pose } = timedPose(rig);
  const head = roleBone(rig, "head");
  const slump: Pose = { ...pose({ L: { upper: 100, fore: 95 }, R: { upper: 100, fore: 95 } }, 14), [head]: { rot: deg(20) } };
  const keys: PoseKeyFrame[] = [
    { t: 0, pose: {}, ...rootAt(start) },
    { t: 0.4, pose: slump, ...rootAt(start, 0, 16), channels: { brow: 0.6 } },
    { t: 1, pose: slump, ...rootAt(start, 0, 20) },
  ];
  return combatOut(charId, rig, keys, opts.duration ?? 1.2, opts, start);
}
/** Freeze-frame hit-stop: hold all keys at `at` for `freezeSec`, shifting later keys. */
export function hitStopTracks(tracks: Track[], at: number, freezeSec: number): Track[] {
  return tracks.map((tr) => {
    const keys = tr.keys as Array<{ t: number; v: unknown; ease?: unknown; hold?: boolean }>;
    const sorted = [...keys].sort((a, b) => a.t - b.t);
    let holdKey: { t: number; v: unknown } | undefined;
    for (const k of sorted) if (k.t <= at) holdKey = k;
    const out: typeof sorted = [];
    for (const k of sorted) {
      if (k.t <= at) out.push(k);
      else out.push({ ...k, t: k.t + freezeSec });
    }
    if (holdKey) {
      const atIdx = out.findIndex((k) => k.t === holdKey!.t);
      out.splice(Math.max(0, atIdx + 1), 0, { ...holdKey, t: holdKey.t + freezeSec });
    }
    return { ...tr, keys: out } as unknown as Track;
  });
}
export function impactShakeTracks(charId: string, at: number, opts: { amplitude?: number; duration?: number; seed?: number | string } = {}): Track[] {
  const amp = opts.amplitude ?? 0.02;
  const dur = opts.duration ?? 0.25;
  const keys: Array<{ t: number; v: number }> = [
    { t: at, v: 0 }, { t: at + dur * 0.3, v: amp }, { t: at + dur * 0.55, v: -amp * 0.6 }, { t: at + dur * 0.8, v: amp * 0.3 }, { t: at + dur, v: 0 },
  ];
  void opts.seed;
  return [scalarTrack(`${charId}.root.rot`, keys) as unknown as Track];
}
export const COMBAT_ACTIONS = ["punch", "kick", "block", "dodge", "hitReact", "knockback", "victory", "defeat"] as const;
export function generateCombat(name: string, charId: string, rig: Rig, opts: CombatOptions = {}): MotionOutput {
  switch (name) {
    case "punch": return punch(charId, rig, opts);
    case "kick": return kick(charId, rig, opts);
    case "block": return block(charId, rig, opts);
    case "dodge": return dodge(charId, rig, opts);
    case "hitReact": case "hit-react": return hitReact(charId, rig, opts);
    case "knockback": return knockback(charId, rig, opts);
    case "victory": return victory(charId, rig, opts);
    case "defeat": return defeat(charId, rig, opts);
    default: throw new Error(`Unknown combat action "${name}". Available: ${COMBAT_ACTIONS.join(", ")}`);
  }
}
