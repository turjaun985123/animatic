import { clampNum, evaluateTrack, wrapAngle, type Track, type Vec2 } from "@animatic/core";
import { z } from "zod";
import { bakeCharacterMotion, type CharSample, type GenOptions, type MotionOutput } from "./types.js";
import { mergeLayers, sampleNumericChannels, channelDistance } from "./edit.js";
import type { Pose, Rig } from "@animatic/rig";

export interface PhasePoint { name: string; t: number }
export interface MotionClip {
  name: string; duration: number; tracks: Track[];
  phasePoints: PhasePoint[]; tags: string[]; loop?: boolean;
  rootMotion?: boolean;
}
export const MotionClipSchema = z.object({
  name: z.string(),
  duration: z.number().positive(),
  tracks: z.array(z.object({
    target: z.string(), kind: z.enum(["scalar", "vec2", "color", "discrete"]),
    keys: z.array(z.object({ t: z.number(), v: z.unknown() })),
  }).passthrough()),
  phasePoints: z.array(z.object({ name: z.string(), t: z.number() })).default([]),
  tags: z.array(z.string()).default([]),
  loop: z.boolean().optional(),
  rootMotion: z.boolean().optional(),
});
export type MotionClipJson = z.infer<typeof MotionClipSchema>;
/** Serialize a clip to the `.animotion.json` library format (charId templated as `{char}`). */
export function exportClip(clip: MotionClip, charId: string): string {
  const json: MotionClipJson = {
    name: clip.name, duration: clip.duration,
    tracks: clip.tracks.map((tr) => ({
      target: tr.target.startsWith(`${charId}.`) ? `{char}${tr.target.slice(charId.length)}` : tr.target,
      kind: tr.kind, keys: tr.keys as Array<{ t: number; v: unknown }>,
    })),
    phasePoints: clip.phasePoints, tags: clip.tags, loop: clip.loop, rootMotion: clip.rootMotion,
  };
  return JSON.stringify({ format: "animotion", version: 1, clip: json }, null, 2);
}
export function importClip(jsonText: string, charId: string): MotionClip {
  const parsed = JSON.parse(jsonText) as { format?: string; version?: number; clip?: unknown };
  if (parsed.format !== "animotion") throw new Error(`Not an .animotion clip (format="${String(parsed.format)}")`);
  const clip = MotionClipSchema.parse(parsed.clip);
  return {
    name: clip.name, duration: clip.duration,
    tracks: clip.tracks.map((tr) => ({ ...tr, target: tr.target.replace("{char}", charId) }) as unknown as Track),
    phasePoints: clip.phasePoints, tags: clip.tags, loop: clip.loop, rootMotion: clip.rootMotion,
  };
}
export interface MotionTransition { from: string; to: string; fromT: number; toT: number; blend: number; distance: number }
export class MotionGraph {
  clips = new Map<string, MotionClip>();
  addClip(clip: MotionClip): this { this.clips.set(clip.name, clip); return this; }
  /** Best phase-matched transition between two clips (min pose distance over annotated phase points). */
  findTransition(fromName: string, toName: string): MotionTransition {
    const from = this.clips.get(fromName), to = this.clips.get(toName);
    if (!from || !to) throw new Error(`MotionGraph missing clip "${!from ? fromName : toName}"`);
    const fromCandidates = [...from.phasePoints, { name: "end", t: from.duration }];
    const toCandidates = [{ name: "start", t: 0 }, ...to.phasePoints];
    let best: MotionTransition = { from: fromName, to: toName, fromT: from.duration, toT: 0, blend: 0.12, distance: Infinity };
    for (const fc of fromCandidates) for (const tc of toCandidates) {
      const d = channelDistance(sampleNumericChannels(from.tracks, fc.t), sampleNumericChannels(to.tracks, tc.t));
      if (d < best.distance) best = { from: fromName, to: toName, fromT: fc.t, toT: tc.t, blend: 0.12, distance: d };
    }
    return best;
  }
  /** Bake a transition: play `from` until fromT, blend 0.12s into `to` at toT, continue to. */
  blendTransition(charId: string, rig: Rig, fromName: string, toName: string, opts: GenOptions & { blend?: number } = {}): MotionOutput {
    const tr = this.findTransition(fromName, toName);
    const from = this.clips.get(fromName)!, to = this.clips.get(toName)!;
    const blend = opts.blend ?? tr.blend;
    const duration = tr.fromT + blend + (to.duration - tr.toT);
    const sampleClip = (clip: MotionClip, t: number): CharSample => tracksToSample(clip.tracks, t, charId);
    return bakeCharacterMotion(charId, rig, duration, (t) => {
      if (t < tr.fromT) return sampleClip(from, t);
      if (t < tr.fromT + blend) {
        const u = (t - tr.fromT) / blend;
        return blendCharSamples(sampleClip(from, tr.fromT), sampleClip(to, tr.toT + (t - tr.fromT)), u);
      }
      return sampleClip(to, tr.toT + (t - tr.fromT));
    }, opts);
  }
}
export function blendCharSamples(a: CharSample, b: CharSample, u: number): CharSample {
  const bones: Pose = {};
  for (const name of new Set([...Object.keys(a.bones ?? {}), ...Object.keys(b.bones ?? {})])) {
    const pa = a.bones?.[name] ?? {}, pb = b.bones?.[name] ?? {};
    bones[name] = {
      rot: (pa.rot ?? 0) + wrapAngle((pb.rot ?? 0) - (pa.rot ?? 0)) * u,
      x: (pa.x ?? 0) + ((pb.x ?? 0) - (pa.x ?? 0)) * u,
      y: (pa.y ?? 0) + ((pb.y ?? 0) - (pa.y ?? 0)) * u,
    };
  }
  const root: CharSample["root"] = {};
  for (const k of ["x", "y", "rot", "scaleX", "scaleY"] as const) {
    const va = a.root?.[k], vb = b.root?.[k];
    if (va !== undefined || vb !== undefined) {
      const x = va ?? (k === "scaleX" || k === "scaleY" ? 1 : 0), y = vb ?? (k === "scaleX" || k === "scaleY" ? 1 : 0);
      root[k] = k === "rot" ? x + wrapAngle(y - x) * u : x + (y - x) * u;
    }
  }
  const channels: Record<string, number | string | boolean> = {};
  for (const name of new Set([...Object.keys(a.channels ?? {}), ...Object.keys(b.channels ?? {})])) {
    const va = a.channels?.[name], vb = b.channels?.[name];
    channels[name] = typeof va === "number" && typeof vb === "number" ? va + (vb - va) * u : (u < 0.5 ? (va ?? vb) : (vb ?? va)) as number;
  }
  return { root, bones, channels };
}
/** Convert a track set (for one character) at time t into a CharSample. */
export function tracksToSample(tracks: Track[], t: number, charId: string): CharSample {
  const bones: Pose = {};
  const root: CharSample["root"] = {};
  const channels: Record<string, number | string | boolean> = {};
  for (const tr of tracks) {
    if (!tr.target.startsWith(`${charId}.`)) continue;
    const suffix = tr.target.slice(charId.length + 1);
    const v = evaluateTrack(tr as never, t);
    if (v === undefined) continue;
    if (suffix.startsWith("root.")) {
      const key = suffix.slice(5) as "x" | "y" | "rot" | "scaleX" | "scaleY";
      if (typeof v === "number") root[key] = v;
      continue;
    }
    const dot = suffix.lastIndexOf(".");
    if (dot > 0 && ["rot", "x", "y", "scaleX", "scaleY"].includes(suffix.slice(dot + 1)) && typeof v === "number") {
      const bone = suffix.slice(0, dot);
      const field = suffix.slice(dot + 1) as "rot" | "x" | "y" | "scaleX" | "scaleY";
      bones[bone] = { ...bones[bone], [field]: v };
      continue;
    }
    channels[suffix] = v as number | string | boolean;
  }
  return { root, bones, channels };
}
export interface BvhJoint { name: string; parent: string | null; channels: string[]; offset: Vec3 }
export interface Vec3 { x: number; y: number; z: number }
export interface ParsedBvh { joints: BvhJoint[]; frames: number[][]; frameTime: number }
/** Minimal BVH parser (hierarchy + MOTION frames subset; Euler order per channel list). */
export function parseBVH(text: string): ParsedBvh {
  const joints: BvhJoint[] = [];
  const motionIdx = text.indexOf("MOTION");
  if (motionIdx < 0) throw new Error("BVH missing MOTION section");
  const head = text.slice(0, motionIdx);
  const frameLine = text.slice(motionIdx).match(/Frames:\s*(\d+)\s*\r?\n\s*Frame Time:\s*([\d.]+)/);
  if (!frameLine) throw new Error("BVH missing Frames/Frame Time");
  const frameCount = Number(frameLine[1]);
  const frameTime = Number(frameLine[2]);
  const tokenRe = /(ROOT|JOINT)\s+(\S+)|End Site|\}\s*/g;
  const stack: string[] = [];
  let m: RegExpExecArray | null;
  let pendingParent: string | null = null;
  const jointBlocks: Array<{ name: string; parent: string | null; bodyStart: number }> = [];
  while ((m = tokenRe.exec(head)) !== null) {
    if (m[1]) {
      const name = m[2]!;
      const parent = stack.length ? stack[stack.length - 1]! : pendingParent;
      jointBlocks.push({ name, parent: parent ?? null, bodyStart: tokenRe.lastIndex });
      stack.push(name);
      pendingParent = null;
    } else if (m[0].trim() === "}") {
      stack.pop();
    }
  }
  for (const jb of jointBlocks) {
    const slice = head.slice(jb.bodyStart, jb.bodyStart + 600);
    const offM = slice.match(/OFFSET\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/);
    const chM = slice.match(/CHANNELS\s+\d+\s+([A-Za-z0-9 ]+)/);
    joints.push({
      name: jb.name, parent: jb.parent,
      offset: offM ? { x: Number(offM[1]), y: Number(offM[2]), z: Number(offM[3]) } : { x: 0, y: 0, z: 0 },
      channels: chM ? chM[1]!.trim().split(/\s+/) : [],
    });
  }
  const frameText = text.slice(motionIdx + (frameLine.index ?? 0) + frameLine[0].length);
  const nums = frameText.split(/\s+/).filter(Boolean).map(Number);
  const perFrame = joints.reduce((a, j) => a + j.channels.length, 0);
  const frames: number[][] = [];
  for (let f = 0; f < frameCount; f++) frames.push(nums.slice(f * perFrame, (f + 1) * perFrame));
  return { joints, frames, frameTime };
}
function eulerToMat3(rx: number, ry: number, rz: number): [number, number, number, number, number, number, number, number, number] {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // Rz * Ry * Rx (typical BVH ZXY-ish approximation documented in motion2 limitations)
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}
function matVec(m: number[], v: Vec3): Vec3 {
  return {
    x: m[0]! * v.x + m[1]! * v.y + m[2]! * v.z,
    y: m[3]! * v.x + m[4]! * v.y + m[5]! * v.z,
    z: m[6]! * v.x + m[7]! * v.y + m[8]! * v.z,
  };
}
/**
 * Project BVH (front view: screen x = X, screen y = -Z... actually height axis
 * Z-up sources map screen y = -Z for Z-up BVH; Y-up sources use -Y) onto a
 * 2D rig by role-name matching. Produces bone-rotation + root tracks.
 */
export function projectBVH(bvh: ParsedBvh, rig: Rig, opts: { roleMap?: Record<string, string>; scale?: number; fps?: number; yUp?: boolean } = {}): MotionOutput {
  const scale = opts.scale ?? 1;
  const fps = opts.fps ?? (bvh.frameTime > 0 ? 1 / bvh.frameTime : 30);
  const roleMap = opts.roleMap ?? {};
  const boneForJoint = (jointName: string): string | null => {
    const mapped = roleMap[jointName];
    if (mapped && rig.bones.has(mapped)) return mapped;
    if (rig.bones.has(jointName)) return jointName;
    const byRole = rig.roles[jointName];
    return byRole && rig.bones.has(byRole) ? byRole : null;
  };
  const duration = bvh.frames.length / fps;
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const samples: CharSample[] = [];
  for (const frame of bvh.frames) {
    // forward kinematics in 3D
    const worldPos = new Map<string, Vec3>();
    const worldRot = new Map<string, number[]>();
    let cursor = 0;
    const channelValues = new Map<string, Record<string, number>>();
    for (const j of bvh.joints) {
      const vals: Record<string, number> = {};
      for (const ch of j.channels) { vals[ch] = frame[cursor] ?? 0; cursor++; }
      channelValues.set(j.name, vals);
    }
    for (const j of bvh.joints) {
      const vals = channelValues.get(j.name)!;
      const rx = ((vals["Xrotation"] ?? 0) * Math.PI) / 180;
      const ry = ((vals["Yrotation"] ?? 0) * Math.PI) / 180;
      const rz = ((vals["Zrotation"] ?? 0) * Math.PI) / 180;
      const local = eulerToMat3(rx, ry, rz);
      const parentName = j.parent;
      const parentRot = parentName ? worldRot.get(parentName) : null;
      const rot = parentRot ? multiply3(parentRot, local) : local;
      worldRot.set(j.name, rot);
      const off = matVec(rot, j.offset);
      const parentPos = parentName ? worldPos.get(parentName)! : { x: 0, y: 0, z: 0 };
      const base = parentName ? matVec(parentRot!, j.offset) : { x: j.offset.x, y: j.offset.y, z: j.offset.z };
      void off;
      const posVals = vals;
      const rootPos: Vec3 = !parentName
        ? { x: (posVals["Xposition"] ?? 0), y: (posVals["Yposition"] ?? 0), z: (posVals["Zposition"] ?? 0) }
        : { x: 0, y: 0, z: 0 };
      worldPos.set(j.name, { x: parentPos.x + base.x + rootPos.x, y: parentPos.y + base.y + rootPos.y, z: parentPos.z + base.z + rootPos.z });
    }
    const to2d = (p: Vec3): Vec2 => opts.yUp ? { x: p.x * scale, y: -p.y * scale } : { x: p.x * scale, y: -p.z * scale };
    const bones: Pose = {};
    const parentWorldAng = new Map<string, number>();
    for (const j of bvh.joints) {
      const boneName = boneForJoint(j.name);
      if (!boneName) continue;
      const child = bvh.joints.find((c) => c.parent === j.name);
      const p0 = to2d(worldPos.get(j.name)!);
      const p1 = child ? to2d(worldPos.get(child.name)!) : p0;
      const worldAng = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      // parent world angle from the rig hierarchy chain above this bone
      let pw = 0;
      let cur = rig.bones.get(boneName)?.parent ?? null;
      const seen = new Set<string>();
      while (cur && !seen.has(cur)) { seen.add(cur); pw = parentWorldAng.get(cur) ?? pw; cur = rig.bones.get(cur)?.parent ?? null; }
      bones[boneName] = { rot: wrapAngle(wrapAngle(worldAng - pw) - (rest.get(boneName) ?? 0)) };
      parentWorldAng.set(boneName, worldAng);
    }
    const rootJoint = bvh.joints[0]!;
    const rp = worldPos.get(rootJoint.name)!;
    const r2 = to2d(rp);
    samples.push({ root: { x: r2.x, y: r2.y }, bones });
  }
  return bakeCharacterMotion("{char}", rig, duration, (t) => {
    const idx = clampNum(Math.round(t * fps), 0, samples.length - 1);
    return samples[idx]!;
  }, { fps });
}
function multiply3(a: number[], b: number[]): number[] {
  const out = Array.from({ length: 9 }, () => 0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  }
  return out;
}
export { mergeLayers };
