import { scalarTrack, type Track, type Vec2 } from "@animatic/core";
import { resolveFps, type GenOptions } from "./types.js";

export interface CircleObstacle { x: number; y: number; r: number; kind?: "circle" }
export interface AabbObstacle { x: number; y: number; w: number; h: number; kind: "aabb" }
export type PhysicsObstacle = CircleObstacle | AabbObstacle;
export interface DropOptions extends GenOptions {
  start: Vec2; velocity?: Vec2; groundY: number; radius?: number;
  gravity?: number; restitution?: number; friction?: number; duration?: number;
  obstacles?: PhysicsObstacle[]; spin?: number;
}
export interface DropResult { tracks: Track[]; duration: number; restPosition: Vec2; bounces: number }
/** Physics-lite prop drop: gravity, ground bounce+friction, circle/AABB collision. Fixed substeps, deterministic. */
export function dropPhysics(propId: string, opts: DropOptions): DropResult {
  const fps = resolveFps(opts);
  const g = opts.gravity ?? 1400;
  const rest_ = opts.restitution ?? 0.45;
  const fric = opts.friction ?? 0.82;
  const r = opts.radius ?? 10;
  const sub = 1 / 240;
  let pos = { ...opts.start };
  let vel = { ...(opts.velocity ?? { x: 0, y: 0 }) };
  let rot = 0;
  const spinVel = opts.spin ?? 0;
  const samples: Array<{ t: number; x: number; y: number; rot: number }> = [{ t: 0, x: pos.x, y: pos.y, rot }];
  const durationCap = opts.duration ?? 3;
  let bounces = 0;
  const steps = Math.round(durationCap / sub);
  let rest = false;
  for (let i = 1; i <= steps; i++) {
    vel = { x: vel.x, y: vel.y + g * sub };
    pos = { x: pos.x + vel.x * sub, y: pos.y + vel.y * sub };
    rot += spinVel * sub;
    // ground
    if (pos.y + r > opts.groundY) {
      pos = { ...pos, y: opts.groundY - r };
      if (Math.abs(vel.y) > 40) { vel = { x: vel.x * fric, y: -vel.y * rest_ }; bounces++; }
      else { vel = { x: vel.x * Math.pow(fric, sub * 60), y: 0 }; if (Math.abs(vel.x) < 4) { vel.x = 0; rest = true; } }
      rot += vel.x * sub * 0.3;
    }
    for (const ob of opts.obstacles ?? []) {
      if (ob.kind === "aabb") {
        const closest = { x: Math.max(ob.x, Math.min(pos.x, ob.x + ob.w)), y: Math.max(ob.y, Math.min(pos.y, ob.y + ob.h)) };
        const dx = pos.x - closest.x, dy = pos.y - closest.y; const d = Math.hypot(dx, dy);
        if (d < r && d > 1e-9) {
          const nx = dx / d, ny = dy / d;
          pos = { x: closest.x + nx * r, y: closest.y + ny * r };
          const vn = vel.x * nx + vel.y * ny;
          if (vn < 0) { vel = { x: (vel.x - (1 + rest_) * vn * nx) * fric, y: (vel.y - (1 + rest_) * vn * ny) * fric }; bounces++; }
        }
      } else {
        const dx = pos.x - ob.x, dy = pos.y - ob.y; const d = Math.hypot(dx, dy);
        const minD = r + ob.r;
        if (d < minD && d > 1e-9) {
          const nx = dx / d, ny = dy / d;
          pos = { x: ob.x + nx * minD, y: ob.y + ny * minD };
          const vn = vel.x * nx + vel.y * ny;
          if (vn < 0) { vel = { x: (vel.x - (1 + rest_) * vn * nx) * fric, y: (vel.y - (1 + rest_) * vn * ny) * fric }; bounces++; }
        }
      }
    }
    const t = i * sub;
    if (Math.abs(t * fps - Math.round(t * fps)) < 1e-6 || i === steps) {
      samples.push({ t: Math.round(t * fps) / fps, x: pos.x, y: pos.y, rot });
    }
    if (rest && Math.abs(vel.y) < 1) break;
  }
  const dedup = samples.filter((s, i) => i === 0 || s.t > samples[i - 1]!.t);
  const tracks: Track[] = [
    scalarTrack(`${propId}.x`, dedup.map((s) => ({ t: s.t, v: s.x }))) as unknown as Track,
    scalarTrack(`${propId}.y`, dedup.map((s) => ({ t: s.t, v: s.y }))) as unknown as Track,
    scalarTrack(`${propId}.rot`, dedup.map((s) => ({ t: s.t, v: s.rot }))) as unknown as Track,
  ];
  const last = dedup[dedup.length - 1]!;
  return { tracks, duration: last.t, restPosition: { x: last.x, y: last.y }, bounces };
}
/** Prop follows a moving hand/target point (attach): bake x/y tracks from a world-point function. */
export function propFollowTracks(propId: string, targetAt: (t: number) => Vec2, opts: GenOptions & { duration: number; offset?: Vec2 } = { duration: 1 }): Track[] {
  const fps = resolveFps(opts);
  const off = opts.offset ?? { x: 0, y: 0 };
  const n = Math.max(1, Math.round(opts.duration * fps));
  const xs: Array<{ t: number; v: number }> = [], ys: Array<{ t: number; v: number }> = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * opts.duration;
    const p = targetAt(t);
    xs.push({ t, v: p.x + off.x }); ys.push({ t, v: p.y + off.y });
  }
  return [scalarTrack(`${propId}.x`, xs) as unknown as Track, scalarTrack(`${propId}.y`, ys) as unknown as Track];
}
/** move_to via steering baked to character-style root tracks (caller supplies sample mapping). */
export function moveToPath(duration: number, posAt: (t: number) => Vec2, fps = 30): Track[] { return propFollowTracks("mover", posAt, { duration, fps }); }
