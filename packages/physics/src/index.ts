import { scalarTrack, hashSeed, clampNum, type Track, type Vec2 } from "@animatic/core";

export type BodyKind = "circle" | "box";
export interface BodySpec {
  id: string; kind: BodyKind; x: number; y: number; angle?: number;
  radius?: number; w?: number; h?: number;
  vx?: number; vy?: number; angularVelocity?: number;
  mass?: number; friction?: number; restitution?: number;
}
export type JointSpec =
  | { type: "distance"; a: string; b: string; length: number; stiffness?: number }
  | { type: "spring"; a: string; b: string; length: number; stiffness: number; damping?: number }
  | { type: "pin"; a: string; b: string; anchorA?: Vec2; anchorB?: Vec2; stiffness?: number }
  | { type: "weld"; a: string; b: string; anchorA?: Vec2; anchorB?: Vec2 }
  | { type: "motor"; body: string; targetAngularVelocity: number; maxTorque?: number };
export interface WorldSpec {
  gravity?: number; groundY?: number | null;
  bodies: BodySpec[]; joints?: JointSpec[];
}
export interface BodyState { id: string; kind: BodyKind; x: number; y: number; angle: number; vx: number; vy: number; av: number; invMass: number; invI: number; sleeping: boolean; sleepTimer: number }
export interface ContactEvent { t: number; a: string; b: string; impulse: number; nx: number; ny: number }
export interface BodySample { t: number; x: number; y: number; rot: number }
const SUBSTEP = 1 / 240;

function invInertia(spec: BodySpec, mass: number): number {
  if (mass <= 0) return 0;
  if (spec.kind === "circle") { const r = spec.radius ?? 10; return 1 / (0.5 * mass * r * r); }
  const w = spec.w ?? 20, h = spec.h ?? 20;
  return 12 / (mass * (w * w + h * h));
}
function boundingRadius(spec: BodySpec): number {
  return spec.kind === "circle" ? (spec.radius ?? 10) : 0.5 * Math.hypot(spec.w ?? 20, spec.h ?? 20);
}
export function createBodyStates(spec: WorldSpec): BodyState[] {
  return [...spec.bodies].sort((a, b) => (a.id < b.id ? -1 : 1)).map((b) => {
    const mass = b.mass ?? 1;
    return {
      id: b.id, kind: b.kind, x: b.x, y: b.y, angle: b.angle ?? 0,
      vx: b.vx ?? 0, vy: b.vy ?? 0, av: b.angularVelocity ?? 0,
      invMass: mass > 0 ? 1 / mass : 0, invI: invInertia(b, mass),
      sleeping: false, sleepTimer: 0,
    };
  });
}
function specOf(spec: WorldSpec, id: string): BodySpec { return spec.bodies.find((b) => b.id === id)!; }
function rotate(v: Vec2, a: number): Vec2 { const c = Math.cos(a), s = Math.sin(a); return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }; }
function cross(ax: number, ay: number, bx: number, by: number): number { return ax * by - ay * bx; }

interface ContactInfo { nx: number; ny: number; px: number; py: number; penetration: number }

function collideCircleCircle(a: BodyState, b: BodyState, sa: BodySpec, sb: BodySpec): ContactInfo | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  const ra = sa.radius ?? 10, rb = sb.radius ?? 10;
  const dist = Math.hypot(dx, dy);
  const min = ra + rb;
  if (dist >= min) return null;
  const n = dist > 1e-9 ? { x: dx / dist, y: dy / dist } : { x: 1, y: 0 };
  return { nx: n.x, ny: n.y, px: a.x + n.x * ra, py: a.y + n.y * ra, penetration: min - dist };
}
function collideCircleBox(circle: BodyState, box: BodyState, sc: BodySpec, sb: BodySpec, flip: boolean): ContactInfo | null {
  const r = sc.radius ?? 10;
  const hw = (sb.w ?? 20) / 2, hh = (sb.h ?? 20) / 2;
  const local = rotate({ x: circle.x - box.x, y: circle.y - box.y }, -box.angle);
  const clamped = { x: clampNum(local.x, -hw, hw), y: clampNum(local.y, -hh, hh) };
  const inside = clamped.x === local.x && clamped.y === local.y;
  let nLocal: Vec2; let pen: number; let pointLocal: Vec2;
  if (inside) {
    const dx = hw - Math.abs(local.x), dy = hh - Math.abs(local.y);
    if (dx < dy) { nLocal = { x: Math.sign(local.x) || 1, y: 0 }; pen = dx + r; }
    else { nLocal = { x: 0, y: Math.sign(local.y) || 1 }; pen = dy + r; }
    pointLocal = { x: local.x + nLocal.x * r * 0.5, y: local.y + nLocal.y * r * 0.5 };
  } else {
    const ddx = local.x - clamped.x, ddy = local.y - clamped.y;
    const d = Math.hypot(ddx, ddy);
    if (d >= r) return null;
    nLocal = d > 1e-9 ? { x: ddx / d, y: ddy / d } : { x: 1, y: 0 };
    pen = r - d;
    pointLocal = clamped;
  }
  const nWorld = rotate(nLocal, box.angle);
  const pw = rotate(pointLocal, box.angle);
  // normal points from box toward circle; flip if needed (a=box,b=circle ordering handled by caller)
  const n = flip ? { x: -nWorld.x, y: -nWorld.y } : nWorld;
  return { nx: n.x, ny: n.y, px: box.x + pw.x, py: box.y + pw.y, penetration: pen };
}
function boxCorners(b: BodyState, s: BodySpec): Vec2[] {
  const hw = (s.w ?? 20) / 2, hh = (s.h ?? 20) / 2;
  const corners: Array<[number, number]> = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  return corners.map(([x, y]) => {
    const r = rotate({ x: x!, y: y! }, b.angle);
    return { x: b.x + r.x, y: b.y + r.y };
  });
}
function collideBoxBox(a: BodyState, b: BodyState, sa: BodySpec, sb: BodySpec): ContactInfo | null {
  const axes: Vec2[] = [];
  for (const ang of [a.angle, b.angle]) axes.push({ x: Math.cos(ang), y: Math.sin(ang) }, { x: -Math.sin(ang), y: Math.cos(ang) });
  const ca = boxCorners(a, sa), cb = boxCorners(b, sb);
  let minPen = Infinity; let bestAxis = { x: 1, y: 0 };
  for (const axis of axes) {
    const proj = (pts: Vec2[]) => { let mn = Infinity, mx = -Infinity; for (const p of pts) { const d = p.x * axis.x + p.y * axis.y; mn = Math.min(mn, d); mx = Math.max(mx, d); } return { mn, mx }; };
    const pa = proj(ca), pb = proj(cb);
    const overlap = Math.min(pa.mx, pb.mx) - Math.max(pa.mn, pb.mn);
    if (overlap <= 0) return null;
    if (overlap < minPen) { minPen = overlap; bestAxis = axis; }
  }
  // orient a -> b
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx * bestAxis.x + dy * bestAxis.y < 0) bestAxis = { x: -bestAxis.x, y: -bestAxis.y };
  // contact point: deepest vertex of either box inside the other (approx: midpoint of centers projected)
  return { nx: bestAxis.x, ny: bestAxis.y, px: (a.x + b.x) / 2, py: (a.y + b.y) / 2, penetration: minPen };
}
function collide(a: BodyState, b: BodyState, sa: BodySpec, sb: BodySpec): ContactInfo | null {
  if (sa.kind === "circle" && sb.kind === "circle") return collideCircleCircle(a, b, sa, sb);
  if (sa.kind === "circle" && sb.kind === "box") return collideCircleBox(a, b, sa, sb, true);
  if (sa.kind === "box" && sb.kind === "circle") return collideCircleBox(b, a, sb, sa, false);
  return collideBoxBox(a, b, sa, sb);
}
function applyImpulse(a: BodyState, b: BodyState, c: ContactInfo, restitution: number, friction: number): number {
  const rax = c.px - a.x, ray = c.py - a.y;
  const rbx = c.px - b.x, rby = c.py - b.y;
  const rvx = (b.vx - b.av * rby) - (a.vx - a.av * ray);
  const rvy = (b.vy + b.av * rbx) - (a.vy + a.av * rax);
  const velAlong = rvx * c.nx + rvy * c.ny;
  if (velAlong > 0) return 0;
  const rnA = cross(rax, ray, c.nx, c.ny), rnB = cross(rbx, rby, c.nx, c.ny);
  const effMassN = a.invMass + b.invMass + rnA * rnA * a.invI + rnB * rnB * b.invI;
  if (effMassN <= 0) return 0;
  const e = velAlong < -30 ? restitution : 0;
  let j = (-(1 + e) * velAlong) / effMassN;
  const jx = j * c.nx, jy = j * c.ny;
  a.vx -= jx * a.invMass; a.vy -= jy * a.invMass; a.av -= a.invI * cross(rax, ray, jx, jy);
  b.vx += jx * b.invMass; b.vy += jy * b.invMass; b.av += b.invI * cross(rbx, rby, jx, jy);
  // friction
  const tx = -c.ny, ty = c.nx;
  const rvx2 = (b.vx - b.av * rby) - (a.vx - a.av * ray);
  const rvy2 = (b.vy + b.av * rbx) - (a.vy + a.av * rax);
  const rtA = cross(rax, ray, tx, ty), rtB = cross(rbx, rby, tx, ty);
  const effMassT = a.invMass + b.invMass + rtA * rtA * a.invI + rtB * rtB * b.invI;
  if (effMassT > 0) {
    let jt = -(rvx2 * tx + rvy2 * ty) / effMassT;
    const maxF = friction * j;
    jt = clampNum(jt, -maxF, maxF);
    j = Math.abs(j) + Math.abs(jt) * 0.001;
    a.vx -= jt * tx * a.invMass; a.vy -= jt * ty * a.invMass; a.av -= a.invI * cross(rax, ray, jt * tx, jt * ty);
    b.vx += jt * tx * b.invMass; b.vy += jt * ty * b.invMass; b.av += b.invI * cross(rbx, rby, jt * tx, jt * ty);
  }
  return Math.abs(j) * 10;
}
function positionalCorrect(a: BodyState, b: BodyState, c: ContactInfo): void {
  const total = a.invMass + b.invMass;
  if (total <= 0) return;
  const percent = 0.8;
  const corr = (Math.max(0, c.penetration - 0.01) * percent) / total;
  a.x -= c.nx * corr * a.invMass; a.y -= c.ny * corr * a.invMass;
  b.x += c.nx * corr * b.invMass; b.y += c.ny * corr * b.invMass;
}
export interface PhysicsSimState { bodies: BodyState[]; t: number; step: number; events: ContactEvent[] }
export function stepPhysics(state: PhysicsSimState, spec: WorldSpec, dt: number): PhysicsSimState {
  const gravity = spec.gravity ?? 1200;
  const byId = new Map(state.bodies.map((b) => [b.id, b]));
  const joints = spec.joints ?? [];
  // motors + spring forces (velocity updates)
  for (const j of joints) {
    if (j.type === "motor") {
      const b = byId.get(j.body);
      if (b && !b.sleeping && b.invI > 0) {
        // Critically-damped approach to target angular velocity, torque-capped.
        const err = j.targetAngularVelocity - b.av;
        const dv = clampNum(err * 10 * dt, -(j.maxTorque ?? 50) * dt, (j.maxTorque ?? 50) * dt);
        b.av += dv;
      }
    } else if (j.type === "spring") {
      const a = byId.get(j.a), b = byId.get(j.b);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1e-9;
      const nx = dx / dist, ny = dy / dist;
      const relV = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      const force = j.stiffness * (dist - j.length) + (j.damping ?? 0) * relV;
      a.vx += nx * force * dt * a.invMass; a.vy += ny * force * dt * a.invMass;
      b.vx -= nx * force * dt * b.invMass; b.vy -= ny * force * dt * b.invMass;
      a.sleeping = false; b.sleeping = false;
    }
  }
  for (const b of state.bodies) {
    if (b.invMass === 0 || b.sleeping) continue;
    b.vy += gravity * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.angle += b.av * dt;
  }
  // collision + joint iterations
  const bodies = state.bodies;
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i]!, b = bodies[j]!;
      const sa = specOf(spec, a.id), sb = specOf(spec, b.id);
      const reach = boundingRadius(sa) + boundingRadius(sb);
      if (Math.abs(b.x - a.x) > reach || Math.abs(b.y - a.y) > reach) continue;
      const c = collide(a, b, sa, sb);
      if (!c) continue;
      const restitution = Math.max(sa.restitution ?? 0.2, sb.restitution ?? 0.2);
      const friction = Math.sqrt((sa.friction ?? 0.5) * (sb.friction ?? 0.5));
      if (iter === 0 && (a.invMass > 0 || b.invMass > 0)) {
        const imp = applyImpulse(a, b, c, restitution, friction);
        if (imp > 8) {
          state.events.push({ t: state.t + dt, a: a.id, b: b.id, impulse: imp, nx: c.nx, ny: c.ny });
          a.sleeping = false; b.sleeping = false;
        }
      } else if (a.invMass > 0 || b.invMass > 0) {
        applyImpulse(a, b, c, restitution, friction);
      }
      positionalCorrect(a, b, c);
    }
    // joints (positional)
    for (const j of joints) {
      if (j.type === "motor") continue;
      const a = byId.get(j.a)!, b = byId.get(j.b)!;
      if (!a || !b) continue;
      const anchorWorld = (body: BodyState, local?: Vec2) => {
        const l = local ?? { x: 0, y: 0 };
        const r = rotate(l, body.angle);
        return { x: body.x + r.x, y: body.y + r.y };
      };
      if (j.type === "distance") {
        const pa = anchorWorld(a), pb = anchorWorld(b);
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 1e-9;
        const diff = (dist - j.length) / dist;
        const total = a.invMass + b.invMass;
        if (total <= 0) continue;
        const stiff = j.stiffness ?? 1;
        a.x += dx * diff * stiff * (a.invMass / total); a.y += dy * diff * stiff * (a.invMass / total);
        b.x -= dx * diff * stiff * (b.invMass / total); b.y -= dy * diff * stiff * (b.invMass / total);
        a.sleeping = false; b.sleeping = false;
      } else if (j.type === "pin" || j.type === "weld") {
        const pa = anchorWorld(a, j.anchorA), pb = anchorWorld(b, j.anchorB);
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const total = a.invMass + b.invMass;
        if (total > 0) {
          const stiff = j.type === "pin" ? (j.stiffness ?? 0.9) : 0.9;
          a.x += dx * stiff * (a.invMass / total); a.y += dy * stiff * (a.invMass / total);
          b.x -= dx * stiff * (b.invMass / total); b.y -= dy * stiff * (b.invMass / total);
        }
        if (j.type === "weld") {
          // rotate both toward a common angle (shortest arc, split by inertia share)
          let d = b.angle - a.angle;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          const totalI = a.invI + b.invI;
          if (totalI > 0) {
            a.angle += d * 0.5 * (a.invI / totalI) * 2 * 0.5;
            b.angle -= d * 0.5 * (b.invI / totalI) * 2 * 0.5;
          }
        }
        a.sleeping = false; b.sleeping = false;
      }
    }
    // ground plane
    if (spec.groundY !== null && spec.groundY !== undefined) {
      const gy = spec.groundY;
      for (const b of bodies) {
        if (b.invMass === 0) continue;
        const s = specOf(spec, b.id);
        const r = boundingRadius(s) * (s.kind === "box" ? 0.82 : 1);
        if (b.y + r > gy) {
          b.y = gy - r;
          if (b.vy > 0) {
            const imp = (1 + (s.restitution ?? 0.2)) * b.vy * b.invMass;
            if (iter === 0 && imp > 0.5) state.events.push({ t: state.t + dt, a: b.id, b: "__ground__", impulse: imp * 10, nx: 0, ny: -1 });
            b.vy = b.vy > 40 ? -b.vy * (s.restitution ?? 0.2) : 0;
            b.vx *= Math.pow(Math.max(0, 1 - (s.friction ?? 0.5)), dt * 10);
            if (Math.abs(b.vy) < 1) b.vy = 0;
          }
        }
      }
    }
  }
  // sleeping
  for (const b of state.bodies) {
    if (b.invMass === 0) { b.sleeping = true; continue; }
    const speed = Math.hypot(b.vx, b.vy) + Math.abs(b.av) * 10;
    if (speed < 4) { b.sleepTimer += dt; if (b.sleepTimer > 0.5) { b.sleeping = true; b.vx = 0; b.vy = 0; b.av = 0; } }
    else { b.sleepTimer = 0; b.sleeping = false; }
  }
  state.t += dt;
  state.step++;
  return state;
}
export function createSim(spec: WorldSpec): PhysicsSimState {
  return { bodies: createBodyStates(spec), t: 0, step: 0, events: [] };
}
function cloneState(s: PhysicsSimState): PhysicsSimState {
  return { bodies: s.bodies.map((b) => ({ ...b })), t: s.t, step: s.step, events: [] };
}
export class PhysicsSim {
  private main: PhysicsSimState;
  private checkpoints: Array<{ t: number; state: PhysicsSimState }> = [];
  constructor(private readonly spec: WorldSpec) {
    this.spec = { ...spec, bodies: [...spec.bodies].sort((a, b) => (a.id < b.id ? -1 : 1)) };
    this.main = createSim(this.spec);
  }
  private advanceTo(state: PhysicsSimState, t: number, recordCheckpoints: boolean): PhysicsSimState {
    while (state.t < t - 1e-12) {
      stepPhysics(state, this.spec, SUBSTEP);
      if (recordCheckpoints && state.step % 240 === 0) {
        const last = this.checkpoints[this.checkpoints.length - 1];
        if (!last || state.t > last.t + 1e-9) this.checkpoints.push({ t: state.t, state: cloneState(state) });
      }
    }
    return state;
  }
  stateAt(t: number): BodyState[] {
    const tt = Math.max(0, t);
    if (tt >= this.main.t) {
      this.main = this.advanceTo(this.main, tt, true);
      return this.main.bodies.map((b) => ({ ...b }));
    }
    let base: { t: number; state: PhysicsSimState } | null = null;
    for (const c of this.checkpoints) if (c.t <= tt && (!base || c.t > base.t)) base = c;
    const work = base ? cloneState(base.state) : createSim(this.spec);
    this.advanceTo(work, tt, false);
    return work.bodies.map((b) => ({ ...b }));
  }
  eventsUpTo(t: number): ContactEvent[] {
    if (t > this.main.t) this.stateAt(t);
    return this.main.events.filter((e) => e.t <= t + 1e-9).map((e) => ({ ...e }));
  }
  sampleBody(id: string, t: number): BodySample {
    const b = this.stateAt(t).find((x) => x.id === id);
    if (!b) throw new Error(`Unknown body "${id}"`);
    return { t, x: b.x, y: b.y, rot: b.angle };
  }
}
export function simulatePhysics(spec: WorldSpec, duration: number, opts: { sampleFps?: number } = {}): { samples: Record<string, BodySample[]>; contacts: ContactEvent[]; duration: number } {
  const sim = new PhysicsSim(spec);
  const fps = opts.sampleFps ?? 30;
  const samples: Record<string, BodySample[]> = {};
  for (const b of spec.bodies) samples[b.id] = [];
  const n = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    for (const b of sim.stateAt(t)) samples[b.id]!.push({ t, x: b.x, y: b.y, rot: b.angle });
  }
  return { samples, contacts: sim.eventsUpTo(duration), duration };
}
export function bodyTracks(spec: WorldSpec, duration: number, opts: { fps?: number; prefix?: string } = {}): Track[] {
  const fps = opts.fps ?? 30;
  const sim = new PhysicsSim(spec);
  const tracks: Track[] = [];
  const n = Math.max(1, Math.round(duration * fps));
  const perBody = new Map<string, { x: Array<{ t: number; v: number }>; y: Array<{ t: number; v: number }>; rot: Array<{ t: number; v: number }> }>();
  for (const b of spec.bodies) perBody.set(b.id, { x: [], y: [], rot: [] });
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    for (const b of sim.stateAt(t)) {
      const rec = perBody.get(b.id)!;
      rec.x.push({ t, v: b.x }); rec.y.push({ t, v: b.y }); rec.rot.push({ t, v: b.angle });
    }
  }
  const prefix = opts.prefix ?? "";
  for (const [id, rec] of perBody) {
    tracks.push(scalarTrack(`${prefix}${id}.x`, rec.x) as unknown as Track);
    tracks.push(scalarTrack(`${prefix}${id}.y`, rec.y) as unknown as Track);
    tracks.push(scalarTrack(`${prefix}${id}.rot`, rec.rot) as unknown as Track);
  }
  return tracks;
}
export { hashSeed };
