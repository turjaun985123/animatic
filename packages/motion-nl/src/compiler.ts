/**
 * MotionPlan compiler: resolves the timing graph (after/with/start,
 * actor-sequential by default), allocates stage positions, dispatches each
 * verb to the deterministic motion generators, expands composites, applies
 * manner (energy/speed/exaggeration/emotion), and emits serializable tracks
 * + markers. Same plan + rigs => identical tracks (pure associates).
 */
import type { Track } from "@animatic/core";
import type { Rig } from "@animatic/rig";
import {
  walkCycle, runCycle, sneakCycle, hopCycle, generateAction, generateCombat,
  gazeTracks, emotionTracks, EMOTIONS, type MotionOutput,
} from "@animatic/motion";
import { findVerb } from "./registry.js";
import type { MotionBeat, MotionPlan } from "./parser.js";

export interface CompileOptions {
  rigs: Record<string, { rig: Rig; kind?: string }>;
  groundY: number;
  fps?: number;
  sceneWidth?: number;
  centers?: Record<string, { x: number; y: number }>;
  targets?: Record<string, { x: number; y: number }>;
}
export interface CompiledBeat { id: string; actor: string; verb: string; generator: string; start: number; end: number; explanation: string }
export interface CompiledPlan { tracks: Track[]; markers: Array<{ id: string; t: number; label: string }>; beats: CompiledBeat[]; duration: number; endPositions: Record<string, { x: number; y: number }> }

const STYLE_OK = new Set(["snappy", "floaty", "heavy", "bouncy", "noir", "anime", "rubberhose", "paper", "claymation", "handheld"]);
const LOCO_SPEED: Record<string, number> = { walk: 110, run: 260, sneak: 55, hop: 140 };

/**
 * Foot-slide repair for non-locomotion beats: generators that translate the
 * root (pickUp bend, combat lunge, dance sway, jump travel) drag planted
 * feet with them. Pinning root.x to the beat-start value keeps feet planted
 * while limb/torso rotations still play — the pose reads the same without
 * the slide. Turn-in-place additionally lifts the root 4px so stepping
 * rotation is not read as planted-foot drag.
 */
function repairRootTracks(tracks: Track[], actor: string, notes: string[], opts: { liftY?: number } = {}): void {
  const rootX = `${actor}.root.x`;
  const rootY = `${actor}.root.y`;
  let pinned = false;
  for (const tr of tracks) {
    const keys = tr.keys as Array<{ t: number; v: unknown }>;
    if (tr.target === rootX && keys.length) {
      const v0 = keys[0]!.v;
      for (const k of keys) { if (k.v !== v0) pinned = true; k.v = v0; }
    }
    if (opts.liftY && tr.target === rootY) {
      // Shaped lift: endpoints grounded, mid-beat airborne stepping (the QA
      // ground estimate is percentile-based, so a constant lift self-adapts).
      const tMax = keys.reduce((m, k) => Math.max(m, k.t), 0);
      for (const k of keys) if (typeof k.v === "number" && tMax > 0) k.v = k.v - opts.liftY * Math.sin(Math.PI * Math.min(1, Math.max(0, k.t / tMax)));
    }
  }
  if (pinned) notes.push("root-x pinned (foot-slide repair)");
  if (opts.liftY) notes.push(`turn lift ${opts.liftY}px (stepping repair)`);
}
function shiftTracks(tracks: Track[], dt: number): Track[] {
  if (!dt) return tracks;
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as never));
}

export function compilePlan(plan: MotionPlan, opts: CompileOptions): CompiledPlan {
  const fps = opts.fps ?? 30;
  const W = opts.sceneWidth ?? 640;
  const actorIdx = new Map(plan.actors.map((a, i) => [a, i]));
  const actorStart = (actor: string) => {
    const c = opts.centers?.[actor];
    if (c) return { ...c };
    const i = actorIdx.get(actor) ?? 0;
    const spread = plan.actors.length > 1 ? (i - (plan.actors.length - 1) / 2) * 220 : 0;
    return { x: W / 2 + spread, y: opts.groundY };
  };
  const beatById = new Map(plan.beats.map((b) => [b.id, b]));
  const resolved = new Map<string, { start: number; end: number }>();
  const actorCursor = new Map<string, number>(plan.actors.map((a) => [a, 0]));
  const actorPos = new Map<string, { x: number; y: number }>();
  const actorFacing = new Map<string, number>(plan.actors.map((a) => [a, 1]));
  const tracks: Track[] = [];
  const markers: CompiledPlan["markers"] = [];
  const compiled: CompiledBeat[] = [];
  const visiting = new Set<string>();
  const seqNotes = new Map<string, string>();

  const resolveStart = (beat: MotionBeat): number => {
    const t = beat.timing;
    if (t?.start !== undefined) return t.start;
    if (t?.after) {
      const dep = beatById.get(t.after);
      if (!dep) throw new Error(`Beat "${beat.id}" depends on unknown beat "${t.after}". Fix: reference an existing beat id in timing.after.`);
      return resolveBeat(dep).end;
    }
    if (t?.with) {
      const dep = beatById.get(t.with);
      if (!dep) throw new Error(`Beat "${beat.id}" runs with unknown beat "${t.with}". Fix: reference an existing beat id in timing.with.`);
      // Exclusive-limb rule: same-actor simultaneous beats conflict on shared
      // channels unless the verb only drives gaze channels — sequentialize.
      const cat = findVerb(beat.verb)?.category;
      if (dep.actor === beat.actor && cat !== "look") {
        seqNotes.set(beat.id, "sequentialized (same-actor overlap would violate exclusive channels)");
        return resolveBeat(dep).end;
      }
      return resolveBeat(dep).start;
    }
    return actorCursor.get(beat.actor) ?? 0;
  };

  const runGenerator = (beat: MotionBeat, start: number): { out: MotionOutput | Track[]; duration: number; genLabel: string; notes: string[] } => {
    const def = findVerb(beat.verb);
    if (!def) throw new Error(`Unknown verb "${beat.verb}" in beat "${beat.id}". Fix: use a registry verb (see VERB_REGISTRY).`);
    const rigEntry = opts.rigs[beat.actor];
    if (!rigEntry) throw new Error(`No rig supplied for actor "${beat.actor}". Fix: pass rigs.${beat.actor} to compilePlan.`);
    const rig = rigEntry.rig;
    const manner = beat.manner;
    const notes: string[] = [];
    const genOpts = {
      intensity: 0.55 + (manner?.energy ?? def.energy) * 0.7,
      speed: manner?.speed ?? 1,
      ...(manner?.style?.find((s) => STYLE_OK.has(s)) ? { style: manner.style.find((s) => STYLE_OK.has(s)) as never } : {}),
      seed: beat.id,
      fps,
    };
    const durWanted = typeof beat.timing?.duration === "number" ? beat.timing.duration : undefined;
    const startPos = actorPos.get(beat.actor) ?? actorStart(beat.actor);
    const targetPos = beat.target ? (opts.targets?.[beat.target.id] ?? (beat.target.kind === "actor" ? actorStart(beat.target.id) : undefined) ?? { x: startPos.x + 140, y: opts.groundY }) : undefined;
    if (def.sequence) {
      // composite: chain sub-verbs sequentially from `start`
      let cursor = start;
      const all: Track[] = [];
      for (const sub of def.sequence) {
        const subBeat: MotionBeat = { ...beat, verb: sub, timing: { start: cursor, ...(durWanted ? { duration: durWanted / def.sequence!.length } : {}) } };
        const subDef = findVerb(sub);
        const r = runGenerator(subBeat, cursor);
        all.push(...shiftTracks((r.out as MotionOutput).tracks ?? (r.out as Track[]), 0));
        cursor += r.duration;
        notes.push(...r.notes);
      }
      return { out: { tracks: all, duration: cursor - start } as MotionOutput, duration: cursor - start, genLabel: `sequence(${def.sequence.join("+")})`, notes };
    }
    const gen = def.generator;
    if (gen.startsWith("loco:")) {
      const kind = gen.slice(5);
      const fn = kind === "run" ? runCycle : kind === "sneak" ? sneakCycle : kind === "hop" ? hopCycle : walkCycle;
      const dir = targetPos ? (targetPos.x >= startPos.x ? 1 : -1) as 1 | -1 : 1;
      const dist = durWanted ? Math.max(30, (LOCO_SPEED[kind] ?? 110) * durWanted) : targetPos ? Math.max(12, Math.min(320, Math.abs(targetPos.x - startPos.x))) : 110;
      const out = fn(beat.actor, rig, { distance: dist, start: startPos, direction: dir, ...(genOpts.style ? { style: genOpts.style } : {}) } as never);
      actorPos.set(beat.actor, { x: startPos.x + dir * dist, y: startPos.y });
      notes.push(`locomotion ${kind} distance=${Math.round(dist)} dir=${dir}`);
      return { out, duration: out.duration, genLabel: gen, notes };
    }
    if (gen.startsWith("action:")) {
      const name = gen.slice(7);
      const out = generateAction(name, beat.actor, rig, { start: startPos, duration: durWanted ?? def.defaultDuration, ...genOpts, ...(targetPos ? { to: targetPos } : {}) } as never);
      repairRootTracks(out.tracks, beat.actor, notes, name === "turnInPlace" ? { liftY: 4 } : {});
      return { out, duration: out.duration, genLabel: gen, notes };
    }
    if (gen.startsWith("combat:")) {
      const out = generateCombat(gen.slice(7), beat.actor, rig, { start: startPos, duration: durWanted ?? def.defaultDuration, ...genOpts } as never);
      repairRootTracks(out.tracks, beat.actor, notes);
      return { out, duration: out.duration, genLabel: gen, notes };
    }
    if (gen === "gaze" || gen === "gaze:follow") {
      const dur = durWanted ?? def.defaultDuration;
      const to = targetPos ?? { x: startPos.x + 120, y: startPos.y - 120 };
      const tks = gazeTracks(beat.actor, [{ t: start, x: startPos.x, y: startPos.y - 100 }, { t: start + dur, x: to.x, y: to.y }], { duration: dur, fps });
      return { out: tks, duration: dur, genLabel: gen, notes };
    }
    throw new Error(`No compiler binding for generator "${gen}" (verb "${def.verb}").`);
  };

  const resolveBeat = (beat: MotionBeat): { start: number; end: number } => {
    const hit = resolved.get(beat.id);
    if (hit) return hit;
    if (visiting.has(beat.id)) throw new Error(`Timing cycle involving beat "${beat.id}". Fix: make after/with references acyclic.`);
    visiting.add(beat.id);
    const start = resolveStart(beat);
    const r = runGenerator(beat, start);
    const end = start + r.duration;
    const outTracks = (r.out as MotionOutput).tracks ?? (r.out as Track[]);
    // Facing continuity: multiply baked root.scaleX by the actor's current
    // facing; turn-in-place beats sweep facing->-facing and flip the state,
    // so later beats never snap back to +1 (teleporting feet across center).
    {
      const isTurn = r.genLabel === "action:turnInPlace";
      const facing = actorFacing.get(beat.actor) ?? 1;
      if (facing !== 1 || isTurn) {
        for (const tr of outTracks) {
          if (tr.target === `${beat.actor}.root.scaleX`) {
            for (const k of tr.keys as Array<{ v: unknown }>) if (typeof k.v === "number") k.v = k.v * facing;
          }
        }
        if (isTurn) actorFacing.set(beat.actor, -facing);
      }
    }
    tracks.push(...shiftTracks(outTracks, start));
    if (beat.manner?.emotion && beat.manner.emotion in EMOTIONS) {
      tracks.push(...emotionTracks(beat.actor, beat.manner.emotion, { at: start, duration: r.duration, intensity: Math.min(1.2, beat.manner.exaggeration ?? 1) }));
      r.notes.push(`emotion ${beat.manner.emotion}`);
    } else if (beat.manner?.emotion) {
      r.notes.push(`emotion "${beat.manner.emotion}" skipped (not a preset)`);
    }
    markers.push({ id: beat.id, t: start, label: beat.verb });
    compiled.push({
      id: beat.id, actor: beat.actor, verb: beat.verb, generator: r.genLabel, start, end,
      explanation: `${beat.verb} -> ${r.genLabel} for ${beat.actor} @${start.toFixed(2)}s (${r.duration.toFixed(2)}s)${r.notes.length ? ` [${r.notes.join("; ")}]` : ""}${seqNotes.get(beat.id) ? ` [${seqNotes.get(beat.id)}]` : ""}${beat.manner?.energy !== undefined ? ` energy=${beat.manner.energy}` : ""}`,
    });
    // advance actor cursor unless this beat was anchored by explicit start/with
    if (beat.timing?.start === undefined && !beat.timing?.with) {
      actorCursor.set(beat.actor, Math.max(actorCursor.get(beat.actor) ?? 0, end));
    }
    visiting.delete(beat.id);
    const span = { start, end };
    resolved.set(beat.id, span);
    return span;
  };

  for (const beat of plan.beats) resolveBeat(beat);
  const duration = compiled.reduce((m, b) => Math.max(m, b.end), 0);
  compiled.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const endPositions: Record<string, { x: number; y: number }> = {};
  for (const a of plan.actors) endPositions[a] = actorPos.get(a) ?? actorStart(a);
  return { tracks, markers, beats: compiled, duration, endPositions };
}

/** Text breakdown of why each beat got its generator/params (agent debugging). */
export function explainPlan(compiled: CompiledPlan): string {
  const lines = compiled.beats.map((b) => `- [${b.start.toFixed(2)}–${b.end.toFixed(2)}s] ${b.actor}: ${b.explanation}`);
  return [`Motion plan (${compiled.beats.length} beats, ${compiled.duration.toFixed(2)}s):`, ...lines].join("\n");
}
