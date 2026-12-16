import { deg, smoothstep, wrapAngle, scalarTrack, type Track, type Vec2 } from "@animatic/core";
import { blendPoses, solveFK, type Pose, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, type CharSample, type GenOptions, type MotionOutput } from "./types.js";

export interface RagdollOptions extends GenOptions {
  start?: Vec2; groundY?: number; duration?: number;
  impulse?: Vec2; spin?: number; gravity?: number; iterations?: number; damping?: number;
  blendIn?: number; blendOut?: number;
  baseSample?: (t: number) => CharSample;
}
interface SimPoint { x: number; y: number; px: number; py: number }
interface Constraint { a: number; b: number; rest: number }
/**
 * Verlet ragdoll: bone origins+tips become particles joined by distance
 * constraints (the rig's own segment lengths), simulated at 120Hz inside the
 * generator's sequential bake. Blends from the base animation to ragdoll and
 * back with a smooth weight (also emitted as a `<char>.ragdoll` track).
 */
export function ragdollMotion(charId: string, rig: Rig, opts: RagdollOptions = {}): MotionOutput {
  const duration = opts.duration ?? 1.6;
  const start = opts.start ?? { x: 0, y: 0 };
  const groundY = opts.groundY ?? start.y;
  const gravity = opts.gravity ?? 1400;
  const iterations = opts.iterations ?? 8;
  const damping = opts.damping ?? 0.995;
  const blendIn = opts.blendIn ?? 0.12;
  const blendOut = opts.blendOut ?? 0.25;
  const baseSample = opts.baseSample ?? (() : CharSample => ({ root: { x: start.x, y: start.y }, bones: {} as Pose }));
  const base0 = baseSample(0);
  const fk0 = solveFK(rig, base0.bones ?? {}, [1, 0, 0, 1, start.x, start.y]);
  // Build point graph: origin + tip per bone.
  const points: SimPoint[] = [];
  const indexOf = new Map<string, number>();
  const addPoint = (key: string, p: Vec2): number => {
    const idx = points.length;
    indexOf.set(key, idx);
    const vx = (opts.impulse?.x ?? 0) + (opts.spin ?? 0) * -(p.y - start.y);
    const vy = (opts.impulse?.y ?? 0) + (opts.spin ?? 0) * (p.x - start.x);
    points.push({ x: p.x, y: p.y, px: p.x - vx * (1 / 120), py: p.y - vy * (1 / 120) });
    return idx;
  };
  for (const bone of rig.def.rig.bones) {
    const solved = fk0[bone.name]!;
    addPoint(bone.name, solved.origin);
    addPoint(`${bone.name}:tip`, solved.tip);
  }
  const constraints: Constraint[] = [];
  for (const bone of rig.def.rig.bones) {
    const a = indexOf.get(bone.name)!, b = indexOf.get(`${bone.name}:tip`)!;
    constraints.push({ a, b, rest: bone.length ?? 0 });
    if (bone.parent) {
      const pa = indexOf.get(bone.parent)!;
      const paPt = points[pa]!, pbPt = points[a]!;
      constraints.push({ a: pa, b: a, rest: Math.hypot(pbPt.x - paPt.x, pbPt.y - paPt.y) });
    }
  }
  let simT = 0;
  const dt = 1 / 120;
  const step = () => {
    for (const p of points) {
      const vx = (p.x - p.px) * damping;
      const vy = (p.y - p.py) * damping;
      p.px = p.x; p.py = p.y;
      p.x += vx; p.y += vy + gravity * dt * dt;
    }
    for (let iter = 0; iter < iterations; iter++) {
      for (const c of constraints) {
        const pa = points[c.a]!, pb = points[c.b]!;
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 1e-9;
        const diff = (dist - c.rest) / dist * 0.5;
        pa.x += dx * diff; pa.y += dy * diff;
        pb.x -= dx * diff; pb.y -= dy * diff;
      }
      for (const p of points) {
        if (p.y > groundY - 2) {
          p.y = groundY - 2;
          p.px = p.x - (p.x - p.px) * 0.55; // ground friction
          p.py = p.y;
        }
      }
    }
    simT += dt;
  };
  const advanceTo = (t: number) => { while (simT < t - 1e-9) step(); };
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const ragdollPose = (): { bones: Pose; rootPoint: Vec2 } => {
    const pose: Pose = {};
    let rootPoint = points[indexOf.get(rig.rootName)!]!;
    const parentWorld = new Map<string, number>();
    for (const bone of rig.def.rig.bones) {
      const o = points[indexOf.get(bone.name)!]!;
      const tip = points[indexOf.get(`${bone.name}:tip`)!]!;
      const world = Math.atan2(tip.y - o.y, tip.x - o.x);
      const pw = bone.parent ? (parentWorld.get(bone.parent) ?? 0) : 0;
      pose[bone.name] = { rot: wrapAngle(wrapAngle(world - pw) - (rest.get(bone.name) ?? 0)) };
      parentWorld.set(bone.name, world);
      if (!bone.parent) rootPoint = o;
    }
    return { bones: pose, rootPoint: { x: rootPoint.x, y: rootPoint.y } };
  };
  const out = bakeCharacterMotion(charId, rig, duration, (t) => {
    advanceTo(t);
    const { bones: ragBones, rootPoint } = ragdollPose();
    const wIn = blendIn > 0 ? smoothstep(0, blendIn, t) : 1;
    const wOut = blendOut > 0 ? 1 - smoothstep(Math.max(0, duration - blendOut), duration, t) : 1;
    const w = Math.min(wIn, wOut);
    const base = baseSample(t);
    const bones = blendPoses(base.bones ?? {}, ragBones, w);
    const bx = base.root?.x ?? start.x, by = base.root?.y ?? start.y;
    return {
      root: { x: bx + (rootPoint.x - bx) * w, y: by + (rootPoint.y - by) * w, rot: base.root?.rot ?? 0, scaleX: base.root?.scaleX ?? 1, scaleY: base.root?.scaleY ?? 1 },
      bones,
      channels: { ...base.channels, ragdoll: w },
    };
  }, opts);
  // descriptive blend-weight track (also present as sampled `ragdoll` channel above)
  out.tracks.push(scalarTrack(`${charId}.ragdollWeight`, [
    { t: 0, v: 0 }, { t: blendIn, v: 1 }, { t: Math.max(blendIn, duration - blendOut), v: 1 }, { t: duration, v: blendOut > 0 ? 0 : 1 },
  ]) as unknown as Track);
  void deg;
  return out;
}
export function ragdollBlendWeight(t: number, duration: number, blendIn: number, blendOut: number): number {
  const wIn = blendIn > 0 ? smoothstep(0, blendIn, t) : 1;
  const wOut = blendOut > 0 ? 1 - smoothstep(Math.max(0, duration - blendOut), duration, t) : 1;
  return Math.min(wIn, wOut);
}
