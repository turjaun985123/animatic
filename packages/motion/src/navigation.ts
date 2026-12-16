import { scalarTrack, type Track, type Vec2 } from "@animatic/core";
import type { Rig } from "@animatic/rig";
import { locomotion, distanceProfile, type LocomotionKind, type LocomotionOptions } from "./locomotion.js";
import { CatmullRomPath, type Path } from "./steering.js";
import type { GenOptions, MotionOutput } from "./types.js";

export interface MoveToOptions extends GenOptions {
  to: Vec2; from?: Vec2; speed?: number; kind?: LocomotionKind; strideLength?: number;
}
export function moveTo(charId: string, rig: Rig, opts: MoveToOptions): MotionOutput {
  const from = opts.from ?? { x: 0, y: 0 };
  const dx = opts.to.x - from.x;
  const distance = Math.hypot(dx, opts.to.y - from.y);
  const out = locomotion(charId, rig, { distance, direction: dx >= 0 ? 1 : -1, start: from, kind: opts.kind ?? "walk", speed: opts.speed, strideLength: opts.strideLength, intensity: opts.intensity, style: opts.style, seed: opts.seed, fps: opts.fps });
  if (Math.abs(opts.to.y - from.y) > 1e-9) {
    const tracks = out.tracks.map((tr) => {
      if (tr.target === `${charId}.root.y`) {
        const u = (tr.keys as Array<{ t: number; v: number }>).map((k) => ({ t: k.t, v: k.v + (opts.to.y - from.y) * (out.duration > 0 ? k.t / out.duration : 0) }));
        return scalarTrack(tr.target, u) as unknown as Track;
      }
      return tr;
    });
    return { ...out, tracks };
  }
  return out;
}
export interface FollowPathOptions extends GenOptions { points: Vec2[]; speed?: number; kind?: LocomotionKind; closed?: boolean; strideLength?: number }
export function followPath(charId: string, rig: Rig, opts: FollowPathOptions): MotionOutput {
  const path: Path = new CatmullRomPath(opts.points, opts.closed ?? false);
  const start = opts.points[0] ?? { x: 0, y: 0 };
  const speed = opts.speed ?? rig.def.height * 0.85;
  const profile = distanceProfile(path.length, speed);
  const out = locomotion(charId, rig, { distance: path.length, direction: 1, start, kind: opts.kind ?? "walk", speed, strideLength: opts.strideLength, intensity: opts.intensity, style: opts.style, seed: opts.seed, fps: opts.fps });
  const tracks = out.tracks.map((tr) => {
    if (tr.target === `${charId}.root.x` || tr.target === `${charId}.root.y`) {
      const isX = tr.target.endsWith(".x");
      const keys = (tr.keys as Array<{ t: number; v: number }>).map((k) => {
        const s = profile.distanceAt(k.t);
        const p = path.pointAtDistance(s);
        const along = start.x + s;
        return { t: k.t, v: isX ? k.v + (p.x - along) : k.v + (p.y - start.y) };
      });
      return scalarTrack(tr.target, keys, { blend: tr.blend } as never) as unknown as Track;
    }
    return tr;
  });
  return { ...out, tracks: [...tracks], duration: profile.duration };
}
export type { LocomotionOptions };
