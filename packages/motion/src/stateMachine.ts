import { blendPoses, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, type CharSample, type GenOptions, type MotionOutput } from "./types.js";

export type SampleFn = (tLocal: number, dtTotal: number) => CharSample;
export interface SMState { name: string; sample: SampleFn; duration?: number; loop?: boolean; interruptible?: boolean }
export interface SMTransition { from: string; to: string; after?: number; event?: string; blend?: number; interrupt?: boolean }
export interface TimelineEvent { t: number; name: string }
function blendSamples(a: CharSample, b: CharSample, u: number): CharSample {
  const bones = blendPoses(a.bones ?? {}, b.bones ?? {}, u);
  const rootA = a.root ?? {}, rootB = b.root ?? {};
  const root: CharSample["root"] = {};
  for (const k of ["x", "y", "rot", "scaleX", "scaleY"] as const) {
    const va = rootA[k], vb = rootB[k];
    if (va !== undefined || vb !== undefined) {
      const x = va ?? (k === "scaleX" || k === "scaleY" ? 1 : 0), y = vb ?? (k === "scaleX" || k === "scaleY" ? 1 : 0);
      root[k] = k === "rot" ? x + (Math.atan2(Math.sin(y - x), Math.cos(y - x))) * u : x + (y - x) * u;
    }
  }
  const channels: Record<string, number | string | boolean> = {};
  for (const name of new Set([...Object.keys(a.channels ?? {}), ...Object.keys(b.channels ?? {})])) {
    const va = a.channels?.[name], vb = b.channels?.[name];
    channels[name] = typeof va === "number" && typeof vb === "number" ? va + (vb - va) * u : (u < 0.5 ? (va ?? vb) : (vb ?? va)) as number;
  }
  return { root, bones, channels };
}
function blendAdditive(base: CharSample, add: CharSample, weight: number): CharSample {
  const bones: Record<string, { rot?: number; x?: number; y?: number }> = {};
  for (const name of new Set([...Object.keys(base.bones ?? {}), ...Object.keys(add.bones ?? {})])) {
    const b = base.bones?.[name] ?? {}, a = add.bones?.[name] ?? {};
    bones[name] = { rot: ((b.rot ?? 0) + (a.rot ?? 0) * weight), x: (b.x ?? 0) + (a.x ?? 0) * weight, y: (b.y ?? 0) + (a.y ?? 0) * weight };
  }
  const root: CharSample["root"] = { ...(base.root ?? {}) };
  if (add.root) {
    if (add.root.x !== undefined) root.x = (root.x ?? 0) + add.root.x * weight;
    if (add.root.y !== undefined) root.y = (root.y ?? 0) + add.root.y * weight;
    if (add.root.rot !== undefined) root.rot = (root.rot ?? 0) + add.root.rot * weight;
  }
  const channels = { ...(add.channels ?? {}), ...(base.channels ?? {}) };
  return { root, bones, channels };
}
interface Segment { state: SMState; start: number; blendFrom?: { sample: SampleFn; start: number; blend: number } }
export class MotionStateMachine {
  states = new Map<string, SMState>();
  transitions: SMTransition[] = [];
  initial = "";
  constructor(initial?: string) { if (initial) this.initial = initial; }
  addState(s: SMState): this { this.states.set(s.name, s); if (!this.initial) this.initial = s.name; return this; }
  addTransition(t: SMTransition): this { this.transitions.push(t); return this; }
  private schedule(events: TimelineEvent[]): Array<{ state: SMState; start: number; end: number; blendPrev?: string; blendDur: number }> {
    const segs: Array<{ state: SMState; start: number; end: number; blendPrev?: string; blendDur: number }> = [];
    const sortedEvents = [...events].sort((a, b) => a.t - b.t);
    let cur = this.states.get(this.initial);
    if (!cur) throw new Error(`State machine has no initial state "${this.initial}"`);
    let start = 0;
    let blendPrev: string | undefined;
    let blendDur = 0;
    let guard = 0;
    while (guard++ < 200) {
      const trans = this.transitions.filter((t) => t.from === cur!.name);
      let nextAt = Infinity;
      let nextTrans: SMTransition | undefined;
      for (const tr of trans) {
        if (tr.after !== undefined) { const at = start + tr.after; if (at < nextAt) { nextAt = at; nextTrans = tr; } }
        if (tr.event) { const ev = sortedEvents.find((e) => e.name === tr.event && e.t >= start); if (ev && ev.t < nextAt) { nextAt = ev.t; nextTrans = tr; } }
      }
      if (cur.duration !== undefined && !cur.loop && isFinite(nextAt) === false) {
        // expiry transitions to the first declared transition from here
        if (trans[0]) { nextAt = start + cur.duration; nextTrans = trans[0]; }
      }
      if (!nextTrans || !isFinite(nextAt)) {
        segs.push({ state: cur, start, end: Infinity, blendPrev, blendDur });
        break;
      }
      if (!nextTrans.interrupt && cur.interruptible === false && nextTrans.event && cur.duration !== undefined && nextAt < start + cur.duration) {
        nextAt = start + cur.duration;
      }
      segs.push({ state: cur, start, end: nextAt, blendPrev, blendDur });
      const next = this.states.get(nextTrans.to);
      if (!next) throw new Error(`Transition to unknown state "${nextTrans.to}"`);
      blendPrev = cur.name;
      blendDur = nextTrans.blend ?? 0.15;
      cur = next;
      start = nextAt;
    }
    return segs;
  }
  evaluate(t: number, events: TimelineEvent[] = []): CharSample {
    const segs = this.schedule(events);
    let seg = segs[0]!;
    for (const s of segs) if (t >= s.start) seg = s;
    const local = t - seg.start;
    const curSample = seg.state.sample(local, t);
    if (seg.blendPrev && seg.blendDur > 0 && local < seg.blendDur) {
      const prevSeg = [...segs].filter((s) => s.state.name === seg.blendPrev && s.start <= seg.start).pop();
      if (prevSeg) {
        const prevSample = prevSeg.state.sample(local + (seg.start - prevSeg.start), t);
        return blendSamples(prevSample, curSample, local / seg.blendDur);
      }
    }
    return curSample;
  }
  bake(charId: string, rig: Rig, duration: number, events: TimelineEvent[] = [], opts: GenOptions = {}): MotionOutput {
    return bakeCharacterMotion(charId, rig, duration, (t) => this.evaluate(t, events), opts);
  }
}
export class LayeredMotion {
  layers: Array<{ machine: MotionStateMachine; weight: number; additive: boolean; name: string }> = [];
  addLayer(name: string, machine: MotionStateMachine, opts: { weight?: number; additive?: boolean } = {}): this {
    this.layers.push({ name, machine, weight: opts.weight ?? 1, additive: opts.additive ?? false }); return this;
  }
  evaluate(t: number, events: TimelineEvent[] = []): CharSample {
    let out: CharSample = { bones: {}, root: {}, channels: {} };
    let first = true;
    for (const layer of this.layers) {
      const s = layer.machine.evaluate(t, events);
      if (first && !layer.additive) { out = s; first = false; }
      else if (layer.additive) out = blendAdditive(out, s, layer.weight);
      else out = blendSamples(out, s, layer.weight);
      first = false;
    }
    return out;
  }
  bake(charId: string, rig: Rig, duration: number, events: TimelineEvent[] = [], opts: GenOptions = {}): MotionOutput {
    return bakeCharacterMotion(charId, rig, duration, (t) => this.evaluate(t, events), opts);
  }
}
export type { Segment as _Segment };
export { blendSamples, blendAdditive };
