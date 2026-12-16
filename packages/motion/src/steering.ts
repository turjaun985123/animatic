import { SimplexNoise, clampNum, len, norm, sub, add, mul, perp, angleOf, wrapAngle, lerpAngle, type Vec2 } from "@animatic/core";

export interface PathPoint { x: number; y: number }
abstract class ArcLengthPath {
  protected table: Vec2[] = []; protected cum: number[] = []; length = 0;
  abstract rawPoint(u: number): Vec2;
  build(samples = 240): void {
    this.table = []; this.cum = [0];
    let prev = this.rawPoint(0);
    this.table.push(prev);
    for (let i = 1; i <= samples; i++) { const p = this.rawPoint(i / samples); this.table.push(p); this.cum.push(this.cum[i - 1]! + len(sub(p, prev))); prev = p; }
    this.length = this.cum[samples]!;
  }
  pointAtDistance(d: number): Vec2 {
    const target = clampNum(d, 0, this.length);
    let lo = 0, hi = this.cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.cum[mid]! < target) lo = mid + 1; else hi = mid; }
    const i = Math.max(1, lo);
    const d0 = this.cum[i - 1]!, d1 = this.cum[i]!;
    const u = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
    const a = this.table[i - 1]!, b = this.table[i]!;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  }
  tangentAtDistance(d: number): Vec2 {
    const e = 0.5;
    const a = this.pointAtDistance(Math.max(0, d - e)), b = this.pointAtDistance(Math.min(this.length, d + e));
    return norm(sub(b, a));
  }
}
export class CatmullRomPath extends ArcLengthPath {
  constructor(private readonly points: Vec2[], private readonly closed = false) { super(); this.build(); }
  rawPoint(u: number): Vec2 {
    const pts = this.points; if (pts.length === 0) return { x: 0, y: 0 }; if (pts.length === 1) return pts[0]!;
    const n = this.closed ? pts.length : pts.length - 1;
    const segF = clampNum(u, 0, 0.999999) * n;
    const i = Math.floor(segF); const t = segF - i;
    const get = (idx: number): Vec2 => {
      if (this.closed) return pts[((idx % pts.length) + pts.length) % pts.length]!;
      return pts[clampNum(idx, 0, pts.length - 1)]!;
    };
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const t2 = t * t, t3 = t2 * t;
    const cr = (a: number, b: number, c: number, d: number) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    return { x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y) };
  }
}
export class BezierPath extends ArcLengthPath {
  constructor(private readonly p0: Vec2, private readonly p1: Vec2, private readonly p2: Vec2, private readonly p3: Vec2) { super(); this.build(); }
  rawPoint(u: number): Vec2 {
    const v = 1 - u;
    const a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
    return { x: a * this.p0.x + b * this.p1.x + c * this.p2.x + d * this.p3.x, y: a * this.p0.y + b * this.p1.y + c * this.p2.y + d * this.p3.y };
  }
}
export type Path = CatmullRomPath | BezierPath;
export function faceDirection(current: number, targetAngle: number, maxTurnRate: number, dt: number): number {
  const d = wrapAngle(targetAngle - current);
  const maxStep = maxTurnRate * dt;
  return current + clampNum(d, -maxStep, maxStep);
}
export function smoothFace(current: number, targetAngle: number, smoothing: number, dt: number): number {
  return lerpAngle(current, targetAngle, 1 - Math.exp(-smoothing * dt));
}
export interface SteeringAgentState { pos: Vec2; vel: Vec2; facing: number }
export interface Obstacle { x: number; y: number; r: number }
export interface SteeringParams { maxSpeed: number; maxForce: number; arriveRadius?: number; slowRadius?: number; wanderRadius?: number; wanderDistance?: number; wanderJitter?: number; avoidRadius?: number }
export function steerSeek(state: SteeringAgentState, target: Vec2, p: SteeringParams): Vec2 {
  const desired = mul(norm(sub(target, state.pos)), p.maxSpeed);
  return limit(sub(desired, state.vel), p.maxForce);
}
export function steerArrive(state: SteeringAgentState, target: Vec2, p: SteeringParams): Vec2 {
  const to = sub(target, state.pos); const dist = len(to);
  const slow = p.slowRadius ?? 80; const arrive = p.arriveRadius ?? 8;
  const speed = dist > slow ? p.maxSpeed : dist > arrive ? p.maxSpeed * (dist / slow) : 0;
  const desired = dist > 1e-6 ? mul(norm(to), speed) : { x: 0, y: 0 };
  return limit(sub(desired, state.vel), p.maxForce);
}
export function steerFlee(state: SteeringAgentState, threat: Vec2, p: SteeringParams, panicRadius = 160): Vec2 {
  const away = sub(state.pos, threat); const d = len(away);
  if (d > panicRadius) return { x: 0, y: 0 };
  return limit(mul(norm(away), p.maxSpeed * (1 - d / panicRadius) + p.maxSpeed * 0.4), p.maxForce);
}
export function limit(v: Vec2, max: number): Vec2 { const l = len(v); return l > max && l > 0 ? mul(v, max / l) : v; }
export class Wander {
  private angle = 0;
  constructor(private readonly noise: SimplexNoise, private readonly seedSalt = 0) {}
  steer(state: SteeringAgentState, p: SteeringParams, t: number): Vec2 {
    const wanderDist = p.wanderDistance ?? 24, wanderRad = p.wanderRadius ?? 18, jitter = p.wanderJitter ?? 0.6;
    this.angle += this.noise.noise1D(t * 0.7, this.seedSalt * 17.3) * jitter;
    const heading = len(state.vel) > 1e-4 ? angleOf(state.vel) : state.facing;
    const circleCenter = { x: state.pos.x + Math.cos(heading) * wanderDist, y: state.pos.y + Math.sin(heading) * wanderDist };
    const target = { x: circleCenter.x + Math.cos(this.angle + heading) * wanderRad, y: circleCenter.y + Math.sin(this.angle + heading) * wanderRad };
    return steerSeek(state, target, p);
  }
}
export function steerAvoid(state: SteeringAgentState, obstacles: Obstacle[], p: SteeringParams): Vec2 {
  let force: Vec2 = { x: 0, y: 0 };
  const avoidR = p.avoidRadius ?? 60;
  const velDir = norm(state.vel);
  const ahead = { x: state.pos.x + velDir.x * avoidR, y: state.pos.y + velDir.y * avoidR };
  for (const o of obstacles) {
    const dAhead = len(sub(ahead, o));
    const dPos = len(sub(state.pos, o));
    if (dAhead < o.r + 14 || dPos < o.r + 4) {
      const away = norm(sub(state.pos, o));
      const strength = (o.r + 20 - Math.min(dPos, dAhead)) / Math.max(1, o.r);
      force = add(force, mul(away, p.maxForce * clampNum(strength, 0.2, 2)));
      force = add(force, mul(perp(velDir), p.maxForce * 0.4 * (away.x * velDir.y - away.y * velDir.x >= 0 ? 1 : -1) * 0));
    }
  }
  return limit(force, p.maxForce * 1.5);
}
export interface Behavior { seek?: Vec2; arrive?: Vec2; flee?: Vec2; wander?: Wander; avoid?: Obstacle[]; weight?: number }
export function stepSteering(state: SteeringAgentState, behavior: Behavior, p: SteeringParams, dt: number, t: number): SteeringAgentState {
  let force: Vec2 = { x: 0, y: 0 };
  const w = behavior.weight ?? 1;
  if (behavior.seek) force = add(force, mul(steerSeek(state, behavior.seek, p), w));
  if (behavior.arrive) force = add(force, mul(steerArrive(state, behavior.arrive, p), w));
  if (behavior.flee) force = add(force, mul(steerFlee(state, behavior.flee, p), w));
  if (behavior.wander) force = add(force, mul(behavior.wander.steer(state, p, t), w));
  if (behavior.avoid) force = add(force, steerAvoid(state, behavior.avoid, p));
  force = limit(force, p.maxForce);
  const vel = limit(add(state.vel, mul(force, dt)), p.maxSpeed);
  const pos = add(state.pos, mul(vel, dt));
  const facing = len(vel) > 2 ? smoothFace(state.facing, angleOf(vel), 8, dt) : state.facing;
  return { pos, vel, facing };
}
export function simulateSteering(initial: SteeringAgentState, behavior: (t: number, s: SteeringAgentState) => Behavior, p: SteeringParams, duration: number, dt = 1 / 60): Array<{ t: number; pos: Vec2; vel: Vec2; facing: number }> {
  const out: Array<{ t: number; pos: Vec2; vel: Vec2; facing: number }> = [];
  let state: SteeringAgentState = { pos: { ...initial.pos }, vel: { ...initial.vel }, facing: initial.facing };
  const steps = Math.round(duration / dt);
  out.push({ t: 0, pos: { ...state.pos }, vel: { ...state.vel }, facing: state.facing });
  for (let i = 1; i <= steps; i++) {
    const t = i * dt;
    state = stepSteering(state, behavior(t, state), p, dt, t);
    out.push({ t, pos: { ...state.pos }, vel: { ...state.vel }, facing: state.facing });
  }
  return out;
}
export { perp };
