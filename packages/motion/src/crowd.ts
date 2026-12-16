import { Mulberry32, SimplexNoise, scalarTrack, type Track, type Vec2 } from "@animatic/core";
import { generateAction } from "./gestures.js";
import { createRig, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, type GenOptions, type MotionOutput } from "./types.js";

export interface CrowdAgentState { pos: Vec2; vel: Vec2; facing: number }
export interface FlockOptions {
  count: number; seed?: number | string;
  bounds?: { minX: number; maxX: number; minY: number; maxY: number };
  waypoints?: Vec2[]; maxSpeed?: number; separation?: number; alignment?: number; cohesion?: number;
}
export interface FlockSample { t: number; agents: CrowdAgentState[] }
/** Deterministic boids (separation/alignment/cohesion/wander + waypoint seek), 30Hz. */
export function simulateFlock(opts: FlockOptions & { duration: number; fps?: number }): FlockSample[] {
  const fps = opts.fps ?? 30;
  const dt = 1 / fps;
  const rand = new Mulberry32(opts.seed ?? 3);
  const noise = new SimplexNoise(opts.seed ?? 3);
  const bounds = opts.bounds ?? { minX: 0, maxX: 1000, minY: 0, maxY: 600 };
  const maxSpeed = opts.maxSpeed ?? 90;
  const sepR = opts.separation ?? 34;
  const agents: CrowdAgentState[] = [];
  for (let i = 0; i < opts.count; i++) {
    agents.push({
      pos: { x: rand.range(bounds.minX + 40, bounds.maxX - 40), y: rand.range(bounds.minY + 40, bounds.maxY - 40) },
      vel: { x: rand.range(-30, 30), y: rand.range(-12, 12) },
      facing: rand.range(-0.4, 0.4),
    });
  }
  const waypoints = opts.waypoints?.length ? opts.waypoints : [null];
  let wpIdx = 0;
  const samples: FlockSample[] = [];
  const steps = Math.round(opts.duration * fps);
  for (let s = 0; s <= steps; s++) {
    const t = s * dt;
    samples.push({ t, agents: agents.map((a) => ({ pos: { ...a.pos }, vel: { ...a.vel }, facing: a.facing })) });
    if (s === steps) break;
    const wp = waypoints[wpIdx % waypoints.length];
    const next: CrowdAgentState[] = [];
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i]!;
      let fx = 0, fy = 0;
      let sepX = 0, sepY = 0, sepN = 0, aliX = 0, aliY = 0, cohX = 0, cohY = 0;
      for (let j = 0; j < agents.length; j++) {
        if (j === i) continue;
        const o = agents[j]!;
        const dx = a.pos.x - o.pos.x, dy = a.pos.y - o.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-6 && d < sepR) { sepX += (dx / d) * (1 - d / sepR); sepY += (dy / d) * (1 - d / sepR); sepN++; }
        if (d < 180) { aliX += o.vel.x; aliY += o.vel.y; cohX += o.pos.x; cohY += o.pos.y; }
      }
      const others = Math.max(1, agents.length - 1);
      fx += sepX * 260 * (opts.separation !== undefined ? 1 : 0.6);
      fy += sepY * 260 * (opts.separation !== undefined ? 1 : 0.6);
      void sepN;
      fx += (aliX / others - a.vel.x) * (opts.alignment ?? 0.35) * 2;
      fy += (aliY / others - a.vel.y) * (opts.alignment ?? 0.35) * 2;
      fx += (cohX / others - a.pos.x) * (opts.cohesion ?? 0.002) * 60;
      fy += (cohY / others - a.pos.y) * (opts.cohesion ?? 0.002) * 60;
      fx += noise.noise1D(t * 0.6, i * 3.7) * 40;
      fy += noise.noise1D(t * 0.6, i * 9.1 + 40) * 18;
      if (wp) {
        const dx = wp.x - a.pos.x, dy = wp.y - a.pos.y;
        const d = Math.hypot(dx, dy) || 1;
        fx += (dx / d) * 60; fy += (dy / d) * 60;
      }
      let vx = a.vel.x + fx * dt;
      let vy = a.vel.y + fy * dt;
      const sp = Math.hypot(vx, vy);
      if (sp > maxSpeed) { vx = (vx / sp) * maxSpeed; vy = (vy / sp) * maxSpeed; }
      const pos = {
        x: Math.max(bounds.minX + 12, Math.min(bounds.maxX - 12, a.pos.x + vx * dt)),
        y: Math.max(bounds.minY + 12, Math.min(bounds.maxY - 12, a.pos.y + vy * dt)),
      };
      const facing = Math.abs(vx) > 4 ? Math.atan2(vy, vx) : a.facing;
      next.push({ pos, vel: { x: vx, y: vy }, facing });
    }
    agents.splice(0, agents.length, ...next);
    if (wp && agents.every((a) => Math.hypot(a.pos.x - wp.x, a.pos.y - wp.y) < 70)) wpIdx++;
  }
  return samples;
}
export type FormationKind = "line" | "circle" | "grid" | "wedge";
export function formationPositions(kind: FormationKind, count: number, opts: { center: Vec2; spacing?: number; angle?: number; cols?: number } = { center: { x: 0, y: 0 } }): Vec2[] {
  const c = opts.center;
  const sp = opts.spacing ?? 70;
  const ang = opts.angle ?? 0;
  const rot = (x: number, y: number): Vec2 => {
    const cs = Math.cos(ang), sn = Math.sin(ang);
    return { x: c.x + x * cs - y * sn, y: c.y + x * sn + y * cs };
  };
  const out: Vec2[] = [];
  if (kind === "line") for (let i = 0; i < count; i++) out.push(rot((i - (count - 1) / 2) * sp, 0));
  else if (kind === "circle") {
    const r = Math.max(sp, (count * sp) / (2 * Math.PI));
    for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; out.push(rot(Math.cos(a) * r, Math.sin(a) * r * 0.45)); }
  } else if (kind === "grid") {
    const cols = opts.cols ?? Math.ceil(Math.sqrt(count));
    for (let i = 0; i < count; i++) out.push(rot(((i % cols) - (cols - 1) / 2) * sp, (Math.floor(i / cols) - (Math.ceil(count / cols) - 1) / 2) * sp * 0.8));
  } else {
    // wedge: rows of 1,3,5... narrowing forward (+x)
    let row = 0, inRow = 0, placed = 0;
    while (placed < count) {
      const nInRow = row * 2 + 1;
      for (let k = 0; k < nInRow && placed < count; k++) {
        out.push(rot(-row * sp * 0.9, (k - (nInRow - 1) / 2) * sp * 0.85));
        placed++; inRow++;
      }
      row++; inRow = 0;
    }
  }
  return out;
}
/**
 * LOD crowd tracks: root motion + bob + facing flip per agent. Positions come
 * from the flock sim (or explicit formation targets with arrival easing).
 */
export function crowdTracks(charIds: string[], opts: {
  duration: number; fps?: number; seed?: number | string;
  bounds?: FlockOptions["bounds"]; formation?: { kind: FormationKind; center: Vec2; spacing?: number };
  groundY?: number; height?: number;
} = { duration: 4 }): Track[] {
  const fps = opts.fps ?? 30;
  const groundY = opts.groundY ?? 0;
  const H = opts.height ?? 170;
  let perAgent: Array<Array<{ t: number; x: number; y: number; flip: number }>> = charIds.map(() => []);
  if (opts.formation) {
    const targets = formationPositions(opts.formation.kind, charIds.length, { center: opts.formation.center, spacing: opts.formation.spacing });
    const rand = new Mulberry32(opts.seed ?? 1);
    const starts = targets.map((t) => ({ x: t.x + rand.range(-60, 60), y: t.y + rand.range(-16, 16) }));
    const n = Math.max(1, Math.round(opts.duration * fps));
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * opts.duration;
      const u = Math.min(1, t / Math.max(0.1, opts.duration * 0.7));
      const e = u * u * (3 - 2 * u);
      targets.forEach((tg, ai) => {
        const st = starts[ai]!;
        perAgent[ai]!.push({ t, x: st.x + (tg.x - st.x) * e, y: st.y + (tg.y - st.y) * e, flip: tg.x >= st.x ? 1 : -1 });
      });
    }
  } else {
    const samples = simulateFlock({ count: charIds.length, duration: opts.duration, fps, seed: opts.seed, bounds: opts.bounds });
    for (const s of samples) {
      s.agents.forEach((a, ai) => perAgent[ai]!.push({ t: s.t, x: a.pos.x, y: a.pos.y, flip: Math.cos(a.facing) >= 0 ? 1 : -1 }));
    }
  }
  const tracks: Track[] = [];
  charIds.forEach((id, ai) => {
    const series = perAgent[ai]!;
    const baseY = series[0]?.y ?? groundY;
    void baseY;
    tracks.push(scalarTrack(`${id}.root.x`, series.map((s) => ({ t: s.t, v: s.x }))) as unknown as Track);
    tracks.push(scalarTrack(`${id}.root.y`, series.map((s, i) => ({ t: s.t, v: s.y + Math.abs(Math.sin(s.t * 7 + ai * 1.7)) * -3 * (H / 170) * (i > 0 ? 1 : 0) }))) as unknown as Track);
    tracks.push(scalarTrack(`${id}.root.scaleX`, series.map((s) => ({ t: s.t, v: s.flip }))) as unknown as Track);
  });
  return tracks;
}
/** Distance-delayed group reaction ("wave of surprise" radiating from a center point). */
export function groupReactionWave(charIds: string[], positions: Vec2[], opts: { at: number; center: Vec2; delayPerMeter?: number; action?: string; rigs?: Record<string, Rig> } & GenOptions): Track[] {
  const tracks: Track[] = [];
  charIds.forEach((id, i) => {
    const pos = positions[i] ?? { x: 0, y: 0 };
    const delay = Math.hypot(pos.x - opts.center.x, pos.y - opts.center.y) * (opts.delayPerMeter ?? 0.004);
    const at = opts.at + delay;
    if (opts.rigs?.[id] && opts.action) {
      const out = generateAction(opts.action, id, opts.rigs[id]!, { start: pos, fps: opts.fps, seed: opts.seed });
      tracks.push(...out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + at })) } as unknown as Track)));
    } else {
      // hop reaction on root.y
      const hop = 10;
      tracks.push(scalarTrack(`${id}.root.y`, [
        { t: at, v: pos.y }, { t: at + 0.12, v: pos.y - hop }, { t: at + 0.3, v: pos.y },
      ]) as unknown as Track);
    }
  });
  return tracks;
}
export { bakeCharacterMotion };
export type { MotionOutput };
