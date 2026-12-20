import type { SceneDocument, SceneNode, CharacterDef, ShapeDef, ParticlesEmitterDef, BlendMode, NodeFilterDef, NodeMaskDef } from "./schemas.js";
import { DEFAULT_FOCAL_LENGTH, projectMatrix25D } from "./depth25d.js";
import { Mulberry32 } from "./prng.js";
import { deformFFD, autoWeights, deformLBS } from "./skin.js";
import { evaluateTrack, type Track, type TrackValue } from "./tracks.js";
import { normalizeTransform, transformToMat, multiply, invert, decompose, applyMat, type Mat3, type Transform, type Rect, rectFromPoints } from "./mat.js";
import type { Vec2 } from "./vec.js";
import { parseColor, type Color } from "./color.js";
import { SPRING_SUBSTEP, stepSpringChain, initSpringChain, cloneChain, type SpringChainState } from "./springSim.js";

export interface FrameBone { name: string; origin: Vec2; tip: Vec2; rotWorld: number; length: number; parent: string | null }
export interface FrameCharacter {
  kind: string; height: number; lineWeight: number; colors: Record<string, string>;
  params: Record<string, unknown>; mouthSet: string; eyeStyle: string;
  bones: Record<string, FrameBone>; roles: Record<string, string>;
  head: { center: Vec2; dir: Vec2; right: Vec2; radius: number; mouthCenter: Vec2; eyeL: Vec2; eyeR: Vec2; browL: Vec2; browR: Vec2 };
  mouth: { viseme: string; jaw: number; lipWidth: number; lipRound: number; teeth: number };
  blink: number; gaze: Vec2; brow: number; flipX: boolean;
  headYaw?: number; headPitch?: number;
  au: Record<string, number>;
  root: Vec2;
}
export interface FrameNode {
  id: string; name: string; type: string; z: number; depth?: number; visible: boolean; opacity: number;
  matrix: Mat3; decomposed: { x: number; y: number; rot: number; scaleX: number; scaleY: number };
  bbox: Rect; shape?: ShapeDef & { pointsWorld: Vec2[] }; text?: string; fontSize?: number; fill?: Color;
  align?: string; src?: string; character?: FrameCharacter; zoom?: number; screenSpace?: boolean; fontFamily?: string; weight?: string;
  particles?: Array<{ x: number; y: number; size: number; alpha: number; color: string; rot: number; shape: string }>;
  textPath?: Vec2[];
  blendMode?: BlendMode; filter?: NodeFilterDef; mask?: NodeMaskDef;
}
export interface FrameLight {
  id: string; kind: "ambient" | "point" | "spot"; color: Color;
  intensity: number; radius: number; spread: number; direction: number; softness: number;
  mode: "screen" | "overlay" | "soft-light" | "multiply";
  position: Vec2;
}
export interface FrameLens {
  vignette: number; dof: number; focusY: number; focusRange: number; bloom: number; bloomRadius: number;
}
export interface FrameState {
  t: number; width: number; height: number; fps: number;
  background: { color: Color; gradientTo?: Color; angle: number };
  view: Mat3; camera: { x: number; y: number; rot: number; zoom: number };
  nodes: FrameNode[]; overlay: { opacity: number; wipe: number; iris: number; slideX: number; slideY: number; color: Color };
  channels: Record<string, TrackValue>;
  lights: FrameLight[];
  lens: FrameLens;
  /** Shallow copy of scene.style so render entry points resolve craft/look style without core importing render packages. */
  style?: Record<string, unknown>;
}
export type ChannelMap = Map<string, TrackValue>;
/** Action-unit-lite facial channels (v2): `<char>.<au>` scalar tracks. */
export const AU_CHANNELS = [
  "browInner", "browOuter", "browLower", "browAngle", "lidOpen", "lidTighten", "lowerLidRaise", "squint", "eyeWide",
  "cheekRaise", "noseWrinkle", "upperLipRaise", "mouthCornerUp", "mouthCornerDown", "lipCornerPull", "lipCornerDepress",
  "dimple", "lipPress", "lipStretch", "lipPucker", "jawSide", "jawDrop", "tongueShow", "chinRaise", "pupil",
] as const;
export type AuChannel = (typeof AU_CHANNELS)[number];
interface CompiledEntry { track: Track; startT: number; endT: number; clipStart: number | null }
const compiledCache = new WeakMap<object, { fp: number; entries: CompiledEntry[] }>();
function compileTracks(scene: SceneDocument): CompiledEntry[] {
  let fp = scene.tracks.length * 1000003 + scene.clips.length * 97 + scene.nodes.length;
  for (const tr of scene.tracks) {
    const keys = tr.keys as Array<{ t: number }>;
    fp += keys.length * 131 + (keys.length ? Math.round((keys[0]!.t + keys[keys.length - 1]!.t) * 1000) : 0);
  }
  const cached = compiledCache.get(scene);
  if (cached && cached.fp === fp) return cached.entries;
  const clipById = new Map(scene.clips.map((c) => [c.id, c]));
  const clipWindowStart = (clipId: string): number | null => {
    let clip = clipById.get(clipId);
    if (!clip) return null;
    let start = clip.start;
    const seen = new Set<string>();
    while (clip.parentId && !seen.has(clip.id)) {
      seen.add(clip.id);
      const parent = clipById.get(clip.parentId);
      if (!parent) break;
      start += parent.start;
      clip = parent;
    }
    return start;
  };
  const entries: CompiledEntry[] = [];
  for (const raw of scene.tracks) {
    const track = raw as unknown as Track;
    if (!track.keys.length) continue;
    const sorted = track.keys.some((k, i) => i > 0 && k.t < track.keys[i - 1]!.t) ? [...track.keys].sort((a, b) => a.t - b.t) : track.keys;
    const compiled: Track = sorted === track.keys ? track : { ...track, keys: sorted };
    entries.push({
      track: compiled,
      startT: sorted[0]!.t,
      endT: sorted[sorted.length - 1]!.t,
      clipStart: track.clipId ? clipWindowStart(track.clipId) : null,
    });
  }
  compiledCache.set(scene, { fp, entries });
  return entries;
}
export function sampleChannels(scene: SceneDocument, t: number, onlyNodeIds?: Set<string>): ChannelMap {
  // Channel resolution across overlapping tracks (sequential actions on one channel):
  //  1. tracks *within* their key window win (later in array wins; additive adds)
  //  2. else the last *ended* track holds its final value
  //  3. else the earliest *upcoming* track holds its initial value
  // Loop/pingpong tracks stay "within" after their first key.
  interface Cand { track: Track; value: TrackValue; phase: 0 | 1 | 2; startT: number; order: number }
  const byTarget = new Map<string, Cand[]>();
  const entries = compileTracks(scene);
  entries.forEach((entry, order) => {
    const track = entry.track;
    if (entry.clipStart !== null && track.clipId) {
      // clip-bound track whose clip is missing/inactive window handled by lt below
    }
    if (onlyNodeIds) {
      const dot = track.target.indexOf(".");
      const nodeId = dot >= 0 ? track.target.slice(0, dot) : track.target;
      if (!onlyNodeIds.has(nodeId)) return;
    }
    const lt = entry.clipStart !== null ? t - entry.clipStart : t;
    if (track.clipId && entry.clipStart === null) return;
    const value = evaluateTrack(track, lt);
    if (value === undefined) return;
    let phase: 0 | 1 | 2 = lt < entry.startT ? 0 : lt > entry.endT ? 2 : 1;
    if (phase === 2 && (track.loop === "loop" || track.loop === "pingpong")) phase = 1;
    const arr = byTarget.get(track.target) ?? [];
    arr.push({ track, value, phase, startT: entry.startT, order });
    byTarget.set(track.target, arr);
  });
  const map: ChannelMap = new Map();
  for (const [target, cands] of byTarget) {
    const within = cands.filter((c) => c.phase === 1);
    let resolved: TrackValue | undefined;
    if (within.length) {
      for (const c of within) {
        const w = c.track.weight ?? 1;
        if (c.track.blend === "additive" && resolved !== undefined) {
          if (typeof c.value === "number" && typeof resolved === "number") { resolved = resolved + c.value * w; continue; }
          if (c.value && resolved && typeof c.value === "object" && typeof resolved === "object" && "x" in c.value && "x" in resolved) {
            const a = resolved as Vec2, b = c.value as Vec2; resolved = { x: a.x + b.x * w, y: a.y + b.y * w }; continue;
          }
          resolved = c.value; continue;
        }
        if (resolved !== undefined && w < 1 && typeof c.value === "number" && typeof resolved === "number") { resolved = resolved + (c.value - resolved) * w; continue; }
        resolved = c.value;
      }
    } else {
      const ended = cands.filter((c) => c.phase === 2);
      if (ended.length) {
        resolved = ended[ended.length - 1]!.value;
      } else {
        const upcoming = cands.filter((c) => c.phase === 0).sort((x, y) => x.startT - y.startT || x.order - y.order);
        resolved = upcoming[0]?.value;
      }
    }
    if (resolved !== undefined) map.set(target, resolved);
  }
  return map;
}
function chan(map: ChannelMap, nodeId: string, suffix: string): TrackValue | undefined { return map.get(`${nodeId}.${suffix}`); }
function numChan(map: ChannelMap, nodeId: string, suffix: string): number | undefined { const v = chan(map, nodeId, suffix); return typeof v === "number" ? v : undefined; }
function applyTransformChannels(base: Transform, map: ChannelMap, nodeId: string, prefix = ""): Transform {
  const out = { ...base };
  const keys: Array<keyof Transform> = ["x", "y", "rot", "scaleX", "scaleY", "skewX", "skewY", "pivotX", "pivotY"];
  for (const k of keys) { const v = numChan(map, nodeId, prefix + k); if (v !== undefined) out[k] = v; }
  return out;
}
function findPath(nodes: SceneNode[], id: string, trail: SceneNode[] = []): SceneNode[] | null {
  for (const n of nodes) {
    if (n.id === id) return [...trail, n];
    if (n.type === "group") { const f = findPath(n.children, id, [...trail, n]); if (f) return f; }
  }
  return null;
}
function fnv(s: string): string { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

interface SpringCacheEntry { main: SpringChainState; checkpoints: Array<{ t: number; state: SpringChainState }>; lengths: number[] }
const springCache = new Map<string, SpringCacheEntry>();
export function clearEvalCaches(): void { springCache.clear(); }

function evalBones(def: CharacterDef, rootMat: Mat3, map: ChannelMap, nodeId: string, overrides?: Map<string, { origin: Vec2; tip: Vec2; rot: number }>): Record<string, FrameBone> {
  const flip = { x: 1, y: 1 };
  void flip;
  const bones: Record<string, FrameBone> = {};
  const worldByName = new Map<string, Mat3>();
  const sorted = [...def.rig.bones];
  // parents first (stable topological passes)
  const done = new Set<string>();
  const order: typeof sorted = [];
  let progress = true;
  while (order.length < sorted.length && progress) {
    progress = false;
    for (const b of sorted) if (!done.has(b.name) && (!b.parent || done.has(b.parent))) { done.add(b.name); order.push(b); progress = true; }
  }
  for (const b of sorted) if (!done.has(b.name)) order.push(b);
  for (const bone of order) {
    const parentMat = bone.parent ? (worldByName.get(bone.parent) ?? rootMat) : rootMat;
    const ov = overrides?.get(bone.name);
    if (ov) {
      const m: Mat3 = [Math.cos(ov.rot), Math.sin(ov.rot), -Math.sin(ov.rot), Math.cos(ov.rot), ov.origin.x, ov.origin.y];
      worldByName.set(bone.name, m);
      bones[bone.name] = { name: bone.name, origin: ov.origin, tip: ov.tip, rotWorld: ov.rot, length: bone.length, parent: bone.parent };
      continue;
    }
    // The rest/root bone's channels ("<id>.root.x" etc.) are the character root
    // transform, applied to the node matrix — never a bone-local offset.
    const isRootBone = bone.name === "root";
    const rotOff = isRootBone ? 0 : (numChan(map, nodeId, `${bone.name}.rot`) ?? 0);
    const xOff = isRootBone ? 0 : (numChan(map, nodeId, `${bone.name}.x`) ?? 0);
    const yOff = isRootBone ? 0 : (numChan(map, nodeId, `${bone.name}.y`) ?? 0);
    const tr = normalizeTransform({ x: (bone.x ?? 0) + xOff, y: (bone.y ?? 0) + yOff, rot: (bone.rot ?? 0) + rotOff });
    const world = multiply(parentMat, transformToMat(tr));
    worldByName.set(bone.name, world);
    const origin = applyMat(world, { x: 0, y: 0 });
    const tip = applyMat(world, { x: bone.length ?? 0, y: 0 });
    const rotWorld = Math.atan2(world[1], world[0]);
    bones[bone.name] = { name: bone.name, origin, tip, rotWorld, length: bone.length ?? 0, parent: bone.parent ?? null };
  }
  return bones;
}
interface Projection25DContext { yaw: number; pitch: number; camX: number; camY: number; focal: number }
function findFirstCamera(nodes: SceneNode[]): Extract<SceneNode, { type: "camera" }> | null {
  for (const n of nodes) {
    if (n.type === "camera") return n;
    if (n.type === "group") { const f = findFirstCamera(n.children); if (f) return f; }
  }
  return null;
}
function nodeTreeHas25D(nodes: SceneNode[]): boolean {
  for (const n of nodes) {
    if (n.depth !== undefined) return true;
    if (n.type === "camera" && ((n.yaw ?? 0) !== 0 || (n.pitch ?? 0) !== 0 || n.yaw !== undefined || n.pitch !== undefined)) return true;
    if (n.type === "group" && nodeTreeHas25D(n.children)) return true;
  }
  return false;
}
function sceneHas25DPotential(scene: SceneDocument): boolean {
  const sty = scene.style as Record<string, unknown> | undefined;
  if (sty && (sty["depth25d"] === true || sty["projection"] === "perspective25d" || typeof sty["focalLength"] === "number")) return true;
  if (nodeTreeHas25D(scene.nodes)) return true;
  return scene.tracks.some((tr) => tr.target.endsWith(".depth") || tr.target.endsWith(".yaw") || tr.target.endsWith(".pitch"));
}
function readProjection25D(scene: SceneDocument, map: ChannelMap): Projection25DContext {
  let yaw = 0, pitch = 0, camX = scene.settings.width / 2, camY = scene.settings.height / 2;
  const cam = findFirstCamera(scene.nodes);
  if (cam) {
    yaw = numChan(map, cam.id, "yaw") ?? cam.yaw ?? 0;
    pitch = numChan(map, cam.id, "pitch") ?? cam.pitch ?? 0;
    const camPath = findPath(scene.nodes, cam.id);
    if (camPath) {
      let cm: Mat3 = [1, 0, 0, 1, 0, 0];
      for (const n of camPath) cm = multiply(cm, transformToMat(applyTransformChannels(normalizeTransform(n.transform), map, n.id)));
      const cd = decompose(cm);
      camX = cd.x; camY = cd.y;
    }
  }
  const focalRaw = (scene.style as Record<string, unknown> | undefined)?.["focalLength"];
  const focal = typeof focalRaw === "number" && focalRaw > 50 ? focalRaw : DEFAULT_FOCAL_LENGTH;
  return { yaw, pitch, camX, camY, focal };
}
function projectMatrixForDepth(raw: Mat3, depth: number, proj: Projection25DContext, foreshortenX?: boolean): Mat3 {
  if (depth === 0 && proj.yaw === 0 && proj.pitch === 0) return raw;
  return projectMatrix25D(raw, {
    depth, yaw: proj.yaw, pitch: proj.pitch, camX: proj.camX, camY: proj.camY, focal: proj.focal,
    ...(foreshortenX !== undefined ? { foreshortenX } : {}),
  });
}
function characterBonesAt(scene: SceneDocument, nodeId: string, t: number, withSprings: boolean): FrameCharacter | null {
  const path = findPath(scene.nodes, nodeId); if (!path) return null;
  const node = path[path.length - 1]!;
  if (node.type !== "character") return null;
  const needs25D = sceneHas25DPotential(scene);
  const map = sampleChannels(scene, t, needs25D ? undefined : new Set(path.map((n) => n.id)));
  let world: Mat3 = [1, 0, 0, 1, 0, 0];
  let inheritedDepth = 0;
  for (const n of path.slice(0, -1)) {
    world = multiply(world, transformToMat(applyTransformChannels(normalizeTransform(n.transform), map, n.id)));
    if (needs25D) {
      const d = numChan(map, n.id, "depth") ?? n.depth;
      if (d !== undefined) inheritedDepth = d;
    }
  }
  let local = normalizeTransform(node.transform);
  local = applyTransformChannels(local, map, nodeId);
  local = applyTransformChannels(local, map, nodeId, "root.");
  const rawRoot = multiply(world, transformToMat(local));
  let rootMat = rawRoot;
  if (needs25D) {
    const depth = numChan(map, nodeId, "depth") ?? node.depth ?? inheritedDepth;
    rootMat = projectMatrixForDepth(rawRoot, depth, readProjection25D(scene, map), false);
  }
  const overrides = withSprings ? springOverrides(scene, node as Extract<SceneNode, { type: "character" }>, map, t) : undefined;
  return buildFrameCharacter(node as Extract<SceneNode, { type: "character" }>, rootMat, map, overrides);
}
function buildFrameCharacter(node: Extract<SceneNode, { type: "character" }>, rootMat: Mat3, map: ChannelMap, overrides?: Map<string, { origin: Vec2; tip: Vec2; rot: number }>): FrameCharacter {
  const def = node.character;
  const bones = evalBones(def, rootMat, map, node.id, overrides);
  const headName = def.roles["head"] ?? "head";
  const headBone = bones[headName] ?? Object.values(bones)[0]!;
  const params = def.params as Record<string, number>;
  const headR = params["headR"] ?? Math.max(8, def.height * 0.085);
  const dir = { x: Math.cos(headBone.rotWorld), y: Math.sin(headBone.rotWorld) };
  const right = { x: -dir.y, y: dir.x };
  const center: Vec2 = { x: headBone.origin.x + dir.x * (headBone.length * 0.45 + headR * 0.25), y: headBone.origin.y + dir.y * (headBone.length * 0.45 + headR * 0.25) };
  const gaze: Vec2 = { x: numChan(map, node.id, "gazeX") ?? 0, y: numChan(map, node.id, "gazeY") ?? 0 };
  const eyeDx = headR * 0.38, eyeUp = headR * 0.18;
  const eyeOff = (side: number): Vec2 => ({ x: center.x + right.x * side * eyeDx + dir.x * eyeUp + right.x * gaze.x * headR * 0.18 + dir.x * gaze.y * headR * 0.14, y: center.y + right.y * side * eyeDx + dir.y * eyeUp + right.y * gaze.x * headR * 0.18 + dir.y * gaze.y * headR * 0.14 });
  const mouthCenter: Vec2 = { x: center.x - dir.x * headR * 0.42, y: center.y - dir.y * headR * 0.42 };
  const browOff = (side: number): Vec2 => { const b = (numChan(map, node.id, "brow") ?? 0.3); return { x: center.x + right.x * side * eyeDx + dir.x * (eyeUp + headR * (0.22 + b * 0.12)), y: center.y + right.y * side * eyeDx + dir.y * (eyeUp + headR * (0.22 + b * 0.12)) }; };
  const mouthV = chan(map, node.id, "mouth");
  const py = (def.params as Record<string, unknown>)["headYaw"];
  const pp = (def.params as Record<string, unknown>)["headPitch"];
  const headYaw = numChan(map, node.id, "headYaw") ?? (typeof py === "number" ? py : 0);
  const headPitch = numChan(map, node.id, "headPitch") ?? (typeof pp === "number" ? pp : 0);
  return {
    ...(headYaw !== 0 ? { headYaw } : {}), ...(headPitch !== 0 ? { headPitch } : {}),
    kind: def.kind, height: def.height, lineWeight: def.lineWeight, colors: def.colors, params: def.params,
    mouthSet: def.mouthSet, eyeStyle: def.eyeStyle, bones, roles: def.roles,
    head: { center, dir, right, radius: headR, mouthCenter, eyeL: eyeOff(-1), eyeR: eyeOff(1), browL: browOff(-1), browR: browOff(1) },
    mouth: {
      viseme: typeof mouthV === "string" ? mouthV : "rest",
      jaw: numChan(map, node.id, "jaw") ?? 0, lipWidth: numChan(map, node.id, "lipWidth") ?? 0.5,
      lipRound: numChan(map, node.id, "lipRound") ?? 0, teeth: numChan(map, node.id, "teeth") ?? 0,
    },
    blink: numChan(map, node.id, "blink") ?? 0, gaze, brow: numChan(map, node.id, "brow") ?? 0.3,
    flipX: !!node.flipX, root: applyMat(rootMat, { x: 0, y: 0 }),
    au: Object.fromEntries(AU_CHANNELS.map((name) => [name, numChan(map, node.id, name) ?? 0])),
  };
}
const sceneHashCache = new WeakMap<object, string>();
function sceneHash(scene: SceneDocument): string {
  let base = sceneHashCache.get(scene);
  if (!base) { base = fnv(JSON.stringify(scene)); sceneHashCache.set(scene, base); }
  // fingerprint cheap structural changes for in-place mutated scene objects
  let totalKeys = 0;
  for (const tr of scene.tracks) totalKeys += tr.keys.length;
  return `${base}:${scene.tracks.length}:${totalKeys}:${scene.dialogue.length}:${scene.nodes.length}`;
}
function springOverrides(scene: SceneDocument, node: Extract<SceneNode, { type: "character" }>, _map: ChannelMap, t: number): Map<string, { origin: Vec2; tip: Vec2; rot: number }> {
  void _map;
  const out = new Map<string, { origin: Vec2; tip: Vec2; rot: number }>();
  const def = node.character;
  if (!def.springs || def.springs.length === 0) return out;
  const sceneKey = sceneHash(scene);
  def.springs.forEach((spring, si) => {
    const key = `${sceneKey}:${node.id}:${si}`;
    const boneLen = new Map(def.rig.bones.map((b) => [b.name, b.length ?? 0]));
    const lengths = spring.bones.map((b) => boneLen.get(b) ?? 10);
    const targetsAt = (tau: number): Vec2[] => {
      const fc = characterBonesAt(scene, node.id, tau, false);
      if (!fc) return lengths.map(() => ({ x: 0, y: 0 }));
      const anchor = fc.bones[spring.anchor]?.tip ?? { x: 0, y: 0 };
      return [anchor, ...spring.bones.map((b) => fc.bones[b]?.tip ?? anchor)];
    };
    let entry = springCache.get(key);
    if (!entry) {
      const tg0 = targetsAt(0);
      entry = { main: initSpringChain(tg0[0]!, tg0.slice(1)), checkpoints: [], lengths };
      springCache.set(key, entry);
      if (springCache.size > 8) { const first = springCache.keys().next().value; if (first && first !== key) springCache.delete(first); }
    }
    const h = SPRING_SUBSTEP;
    const opts = { stiffness: spring.stiffness ?? 0.3, damping: spring.damping ?? 0.9, gravity: spring.gravity ?? 900, iterations: spring.iterations ?? 3 };
    // choose start state: nearest checkpoint <= t not ahead of main beyond t
    let state: SpringChainState;
    if (t >= entry.main.t) {
      state = entry.main;
      let stepsDone = Math.round(state.t / h);
      while (state.t < t - 1e-12) {
        const tau = state.t + h;
        state = stepSpringChain(state, targetsAt(tau), entry.lengths, opts, h);
        stepsDone++;
        // Checkpoint every simulated second (by step count, not float equality).
        if (stepsDone % 240 === 0) {
          const lastCp = entry.checkpoints[entry.checkpoints.length - 1];
          if (!lastCp || state.t > lastCp.t + 1e-9) entry.checkpoints.push({ t: state.t, state: cloneChain(state) });
        }
      }
      entry.main = state;
    } else {
      let best: { t: number; state: SpringChainState } | undefined;
      for (const c of entry.checkpoints) if (c.t <= t + 1e-9 && (!best || c.t > best.t)) best = c;
      state = best ? cloneChain(best.state) : initSpringChain(targetsAt(0)[0]!, targetsAt(0).slice(1));
      while (state.t < t - 1e-12) state = stepSpringChain(state, targetsAt(state.t + h), entry.lengths, opts, h);
    }
    const pts = state.points;
    spring.bones.forEach((boneName, i) => {
      const o = pts[i]!, tip = pts[i + 1] ?? o;
      out.set(boneName, { origin: o, tip, rot: Math.atan2(tip.y - o.y, tip.x - o.x) });
    });
  });
  return out;
}

interface ParticleState { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; colorIdx: number; phase: number; spin: number }
interface ParticleSimState { particles: ParticleState[]; t: number; step: number; rngState: number; acc: number; counter: number }
const particleSimCache = new Map<string, { main: ParticleSimState; checkpoints: Array<{ t: number; state: ParticleSimState }> }>();
function cloneParticleState(s: ParticleSimState): ParticleSimState {
  return { particles: s.particles.map((x) => ({ ...x })), t: s.t, step: s.step, rngState: s.rngState, acc: s.acc, counter: s.counter };
}
function particleStep(state: ParticleSimState, emitter: ParticlesEmitterDef, dt: number): void {
  const rng = new Mulberry32(1);
  rng.state = state.rngState;
  state.acc += (emitter.rate ?? 20) * dt;
  const gravity = emitter.gravity ?? 300;
  const drag = emitter.drag ?? 0.2;
  while (state.acc >= 1 && state.particles.length < 4000) {
    state.acc -= 1;
    let x = emitter.x, y = emitter.y;
    if (emitter.kind === "line") { const u = rng.next(); x = emitter.x + ((emitter.x2 ?? emitter.x) - emitter.x) * u; y = emitter.y + ((emitter.y2 ?? emitter.y) - emitter.y) * u; }
    else if (emitter.kind === "circle") { const a = rng.next() * Math.PI * 2; const r = Math.sqrt(rng.next()) * (emitter.radius ?? 20); x += Math.cos(a) * r; y += Math.sin(a) * r; }
    else if (emitter.kind === "rect") { x = emitter.x + ((emitter.x2 ?? emitter.x) - emitter.x) * rng.next(); y = emitter.y + ((emitter.y2 ?? emitter.y) - emitter.y) * rng.next(); }
    const baseDir = emitter.direction ?? -Math.PI / 2;
    const spread = emitter.spread ?? Math.PI * 2;
    const ang = baseDir + (rng.next() - 0.5) * spread;
    const spd = emitter.speed[0] + (emitter.speed[1] - emitter.speed[0]) * rng.next();
    const life = emitter.lifetime[0] + (emitter.lifetime[1] - emitter.lifetime[0]) * rng.next();
    state.particles.push({
      x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
      age: 0, life, size: emitter.size[0] + (emitter.size[1] - emitter.size[0]) * rng.next(),
      colorIdx: Math.floor(rng.next() * Math.max(1, emitter.colors.length)),
      phase: rng.next() * Math.PI * 2, spin: (rng.next() - 0.5) * 4,
    });
    state.counter++;
  }
  if (state.acc > 4) state.acc = 4;
  const dragK = Math.exp(-drag * dt);
  const turb = emitter.turbulence ?? 0;
  for (const pt of state.particles) {
    pt.age += dt;
    pt.vy += gravity * dt;
    pt.vx = pt.vx * dragK + (turb > 0 ? Math.sin(pt.phase + state.t * 3.1) * turb * dt * 60 : 0);
    pt.vy *= dragK;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (emitter.groundY !== undefined && pt.y > emitter.groundY) {
      pt.y = emitter.groundY;
      pt.vy = -pt.vy * (emitter.bounce ?? 0.35);
      if (Math.abs(pt.vy) < 8) pt.vy = 0;
      pt.vx *= 0.72;
    }
  }
  state.particles = state.particles.filter((pt) => pt.age <= pt.life);
  state.rngState = rng.state;
  state.t += dt;
  state.step++;
}
function particlesAt(scene: SceneDocument, nodeId: string, emitter: ParticlesEmitterDef, t: number): ParticleState[] {
  const key = `${sceneHash(scene)}:particles:${nodeId}`;
  let entry = particleSimCache.get(key);
  if (!entry) {
    entry = { main: { particles: [], t: 0, step: 0, rngState: new Mulberry32(emitter.seed).state, acc: 0, counter: 0 }, checkpoints: [] };
    particleSimCache.set(key, entry);
    if (particleSimCache.size > 8) { const first = particleSimCache.keys().next().value; if (first && first !== key) particleSimCache.delete(first); }
  }
  const h = 1 / 120;
  const advance = (state: ParticleSimState, target: number, record: boolean) => {
    while (state.t < target - 1e-12) {
      particleStep(state, emitter, h);
      if (record && state.step % 120 === 0) {
        const last = entry!.checkpoints[entry!.checkpoints.length - 1];
        if (!last || state.t > last.t + 1e-9) entry!.checkpoints.push({ t: state.t, state: cloneParticleState(state) });
      }
    }
    return state;
  };
  if (t >= entry.main.t) {
    entry.main = advance(entry.main, t, true);
    return entry.main.particles;
  }
  let best: { t: number; state: ParticleSimState } | null = null;
  for (const c of entry.checkpoints) if (c.t <= t && (!best || c.t > best.t)) best = c;
  const work = best ? cloneParticleState(best.state) : { particles: [] as ParticleState[], t: 0, step: 0, rngState: new Mulberry32(emitter.seed).state, acc: 0, counter: 0 };
  advance(work, t, false);
  return work.particles;
}
function shapeLocalPoints(shape: ShapeDef): Vec2[] {
  if (shape.kind === "ellipse") {
    const rx = shape.rx ?? 10, ry = shape.ry ?? 10; const pts: Vec2[] = [];
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry }); }
    return pts;
  }
  return shape.points.map(([x, y]) => ({ x: x!, y: y! }));
}
interface SkinContext { mats: Mat3[]; restSegments: Array<{ name: string; from: Vec2; to: Vec2 }>; boneNames: string[] }
function buildSkinContexts(scene: SceneDocument, t: number): Map<string, SkinContext> {
  const out = new Map<string, SkinContext>();
  const collect = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      if (n.type === "group") { collect(n.children); continue; }
      if (n.type !== "character") continue;
      const def = n.character;
      const fc = characterBonesAt(scene, n.id, t, true);
      if (!fc) continue;
      const rest = evalBones(def, [1, 0, 0, 1, 0, 0], new Map(), n.id);
      const mats: Mat3[] = [];
      const restSegments: SkinContext["restSegments"] = [];
      for (const bone of def.rig.bones) {
        const cur = fc.bones[bone.name];
        const rst = rest[bone.name];
        if (!cur || !rst) continue;
        const worldM: Mat3 = [Math.cos(cur.rotWorld), Math.sin(cur.rotWorld), -Math.sin(cur.rotWorld), Math.cos(cur.rotWorld), cur.origin.x, cur.origin.y];
        const restM: Mat3 = [Math.cos(rst.rotWorld), Math.sin(rst.rotWorld), -Math.sin(rst.rotWorld), Math.cos(rst.rotWorld), rst.origin.x, rst.origin.y];
        mats.push(multiply(worldM, invert(restM)));
        restSegments.push({ name: bone.name, from: rst.origin, to: rst.tip });
      }
      out.set(n.id, { mats, restSegments, boneNames: def.rig.bones.map((b) => b.name) });
    }
  };
  collect(scene.nodes);
  return out;
}
export function renderFrame(scene: SceneDocument, t: number): FrameState {
  const map = sampleChannels(scene, t);
  const width = scene.settings.width, height = scene.settings.height;
  const nodes: FrameNode[] = [];
  let cameraNode: Extract<SceneNode, { type: "camera" }> | null = null;
  let cameraWorld: Mat3 = [1, 0, 0, 1, width / 2, height / 2];
  let cameraZoom = 1;
  let overlay = { opacity: 0, wipe: 0, iris: 0, slideX: 0, slideY: 0, color: parseColor("#000000") };
  const lights: FrameLight[] = [];
  let lens: FrameLens = { vignette: 0, dof: 0, focusY: 0.5, focusRange: 0.25, bloom: 0, bloomRadius: 10 };
  // 2.5D multiplane projection context (single-source camera yaw/pitch + focal length).
  // Legacy projects have no depth/yaw/pitch => every projection call returns the raw matrix unchanged.
  const proj = readProjection25D(scene, map);
  const styleRec = (scene.style ?? {}) as Record<string, unknown>;
  const depthStyle = styleRec["depth25d"] === true || styleRec["projection"] === "perspective25d";
  const walk = (list: SceneNode[], parentRawMat: Mat3, parentOpacity: number, parentVisible: boolean, parentDepth = 0) => {
    const sorted = list.map((n, i) => ({ n, i })).sort((a, b) => ((a.n.z ?? 0) - (b.n.z ?? 0)) || (a.i - b.i));
    for (const { n } of sorted) {
      const localBase = normalizeTransform(n.transform);
      let local = applyTransformChannels(localBase, map, n.id);
      const myDepth = numChan(map, n.id, "depth") ?? n.depth ?? parentDepth;
      const rawMatrix = multiply(parentRawMat, transformToMat(local));
      const isScreenText = n.type === "text" && n.screenSpace === true;
      const useProj = (myDepth !== 0 || proj.yaw !== 0 || proj.pitch !== 0) && n.type !== "camera" && n.type !== "overlay" && !isScreenText;
      const matrix = useProj ? projectMatrixForDepth(rawMatrix, myDepth, proj, n.type !== "character") : rawMatrix;
      const visChan = chan(map, n.id, "visible");
      const visible = parentVisible && n.visible !== false && visChan !== false && visChan !== "false" && visChan !== 0;
      const opacity = parentOpacity * (numChan(map, n.id, "opacity") ?? n.opacity ?? 1);
      if (n.type === "camera") {
        cameraNode = n; cameraWorld = matrix;
        cameraZoom = numChan(map, n.id, "zoom") ?? n.zoom ?? 1;
        const l = n.lens;
        const cl = (key: string, def: number): number => numChan(map, n.id, `lens.${key}`) ?? def;
        lens = {
          vignette: Math.max(0, Math.min(1, cl("vignette", l?.vignette ?? 0))),
          dof: Math.max(0, Math.min(40, cl("dof", l?.dof ?? 0))),
          focusY: Math.max(0, Math.min(1, cl("focusY", l?.focusY ?? 0.5))),
          focusRange: Math.max(0, Math.min(1, cl("focusRange", l?.focusRange ?? 0.25))),
          bloom: Math.max(0, Math.min(1, cl("bloom", l?.bloom ?? 0))),
          bloomRadius: Math.max(0, Math.min(80, cl("bloomRadius", l?.bloomRadius ?? 10))),
        };
        continue;
      }
      if (n.type === "light") {
        if (!visible) continue;
        const center = applyMat(matrix, { x: 0, y: 0 });
        const intensity = Math.max(0, Math.min(2, (numChan(map, n.id, "intensity") ?? n.light.intensity) * opacity));
        lights.push({
          id: n.id, kind: n.light.kind,
          color: parseColor((chan(map, n.id, "color") as string) ?? n.light.color),
          intensity, radius: Math.max(1, numChan(map, n.id, "radius") ?? n.light.radius),
          spread: Math.max(0.01, numChan(map, n.id, "spread") ?? n.light.spread),
          direction: numChan(map, n.id, "direction") ?? n.light.direction,
          softness: n.light.softness, mode: n.light.mode, position: center,
        });
        continue;
      }
      if (n.type === "overlay") {
        overlay = {
          opacity: numChan(map, n.id, "opacity") ?? n.opacity ?? 0,
          wipe: numChan(map, n.id, "wipe") ?? 0,
          iris: numChan(map, n.id, "iris") ?? 0,
          slideX: numChan(map, n.id, "slideX") ?? 0, slideY: numChan(map, n.id, "slideY") ?? 0,
          color: parseColor((chan(map, n.id, "color") as string) ?? "#000000"),
        };
        continue;
      }
      if (n.type === "group") { walk(n.children, rawMatrix, opacity, visible, myDepth); continue; }
      const dec = decompose(matrix);
      const fn: FrameNode = {
        id: n.id, name: n.name ?? n.id, type: n.type, z: n.z ?? 0, ...(myDepth !== 0 || n.depth !== undefined ? { depth: myDepth } : {}), visible, opacity, matrix, decomposed: dec,
        bbox: rectFromPoints([applyMat(matrix, { x: 0, y: 0 })]),
        ...(n.blendMode && n.blendMode !== "normal" ? { blendMode: n.blendMode } : {}),
        ...(n.filter ? { filter: n.filter } : {}),
        ...(n.mask ? { mask: n.mask } : {}),
      };
      if (n.type === "shape" || n.type === "sprite") {
        const shape = (n as Extract<SceneNode, { type: "shape" }>).shape ?? (n as Extract<SceneNode, { type: "sprite" }>).shape;
        if (shape) {
          let localPts = shapeLocalPoints(shape);
          if (shape.ffd) localPts = deformFFD(localPts, shape.ffd);
          let pts: Vec2[];
          const skinCtx = shape.skin ? skinContexts.get(shape.skin.character) : undefined;
          if (shape.skin && skinCtx) {
            const mats: Mat3[] = [];
            const segs: SkinContext["restSegments"] = [];
            for (const bname of shape.skin.bones) {
              const bi = skinCtx.boneNames.indexOf(bname);
              if (bi >= 0 && skinCtx.mats[bi] && skinCtx.restSegments[bi]) { mats.push(skinCtx.mats[bi]!); segs.push(skinCtx.restSegments[bi]!); }
            }
            const weights = shape.skin.weights ?? autoWeights(localPts, segs);
            pts = deformLBS(localPts, (pt) => pt, mats, weights);
          } else {
            pts = localPts.map((pt) => applyMat(matrix, pt));
          }
          fn.shape = { ...shape, pointsWorld: pts };
          fn.bbox = rectFromPoints(pts);
        }
        if (n.type === "sprite") { fn.src = n.src; if (n.tint) fn.fill = parseColor(n.tint); }
      }
      if (n.type === "particles") {
        const simPts = particlesAt(scene, n.id, n.emitter, t);
        fn.particles = simPts.map((pt) => {
          const w = applyMat(matrix, { x: pt.x, y: pt.y });
          const fadeIn = Math.min(1, pt.age / 0.08);
          const fadeOut = Math.max(0, Math.min(1, (pt.life - pt.age) / Math.max(0.01, pt.life * 0.35)));
          return {
            x: w.x, y: w.y, size: pt.size, alpha: Math.min(fadeIn, fadeOut),
            color: n.emitter.colors[pt.colorIdx % Math.max(1, n.emitter.colors.length)] ?? "#ffffff",
            rot: Math.atan2(pt.vy, pt.vx) + pt.spin * pt.age,
            shape: n.emitter.shape,
          };
        });
        fn.bbox = fn.particles.length ? rectFromPoints(fn.particles) : { x: fn.decomposed.x, y: fn.decomposed.y, w: 0, h: 0 };
      }
      if (n.type === "text") {
        fn.text = (chan(map, n.id, "text") as string) ?? n.text;
        fn.fontSize = n.fontSize; fn.align = n.align; fn.screenSpace = n.screenSpace; fn.fontFamily = n.fontFamily; fn.weight = n.weight;
        if (n.path?.length) fn.textPath = n.path.map(([px, py]) => applyMat(matrix, { x: px!, y: py! }));
        fn.fill = parseColor((chan(map, n.id, "fill") as string) ?? n.fill ?? "#000000");
        const wEst = fn.text.length * (n.fontSize * 0.6) * Math.abs(dec.scaleX || 1);
        const bx = n.align === "center" ? dec.x - wEst / 2 : n.align === "right" ? dec.x - wEst : dec.x;
        fn.bbox = { x: bx, y: dec.y - n.fontSize, w: wEst, h: n.fontSize * 1.4 };
      }
      if (n.type === "character") {
        let charLocal = local;
        charLocal = applyTransformChannels(charLocal, map, n.id, "root.");
        const rawRoot = multiply(parentRawMat, transformToMat(charLocal));
        const rootMat = useProj ? projectMatrixForDepth(rawRoot, myDepth, proj, false) : rawRoot;
        const overrides = (n.character.springs?.length ?? 0) > 0 ? springOverrides(scene, n, map, t) : undefined;
        const fc = buildFrameCharacter(n, rootMat, map, overrides);
        fn.character = fc;
        fn.matrix = rootMat; fn.decomposed = decompose(rootMat);
        const pts = Object.values(fc.bones).flatMap((b) => [b.origin, b.tip]);
        pts.push(fc.head.center);
        const bb = rectFromPoints(pts);
        const pad = fc.head.radius;
        fn.bbox = { x: bb.x - pad, y: bb.y - pad, w: bb.w + pad * 2, h: bb.h + pad * 2 };
        void local;
      }
      nodes.push(fn);
    }
  };
  const needsSkin = (() => {
    let found = false;
    const scan = (nodes: SceneNode[]) => { for (const n of nodes) { if ((n.type === "shape" && n.shape.skin) || (n.type === "sprite" && n.shape?.skin)) found = true; if (n.type === "group") scan(n.children); } };
    scan(scene.nodes);
    return found;
  })();
  const skinContexts = needsSkin ? buildSkinContexts(scene, t) : new Map<string, SkinContext>();
  walk(scene.nodes, [1, 0, 0, 1, 0, 0], 1, true);
  if (depthStyle || nodes.some((nd) => nd.depth !== undefined)) {
    const ordered = nodes.map((nd, i) => ({ nd, i }));
    ordered.sort((a, b) => (((b.nd.depth ?? 0) - (a.nd.depth ?? 0)) || (a.nd.z - b.nd.z) || (a.i - b.i)));
    nodes.splice(0, nodes.length, ...ordered.map((o) => o.nd));
  }
  void cameraNode;
  const camDec = decompose(cameraWorld);
  const view: Mat3 = multiply(multiply(multiply([1, 0, 0, 1, width / 2, height / 2], [cameraZoom, 0, 0, cameraZoom, 0, 0]), [Math.cos(camDec.rot), -Math.sin(camDec.rot), Math.sin(camDec.rot), Math.cos(camDec.rot), 0, 0]), [1, 0, 0, 1, -camDec.x, -camDec.y]);
  // rotation matrix convention above intentionally uses transpose-free direct build; recompute cleanly:
  const cr = Math.cos(-camDec.rot), sr = Math.sin(-camDec.rot);
  const rotM: Mat3 = [cr, sr, -sr, cr, 0, 0];
  const view2: Mat3 = multiply(multiply(multiply([1, 0, 0, 1, width / 2, height / 2], [cameraZoom, 0, 0, cameraZoom, 0, 0]), rotM), [1, 0, 0, 1, -camDec.x, -camDec.y]);
  void view;
  return {
    t, width, height, fps: scene.settings.fps, view: view2,
    camera: { x: camDec.x, y: camDec.y, rot: camDec.rot, zoom: cameraZoom },
    background: {
      color: parseColor(scene.settings.background.color),
      ...(scene.settings.background.gradientTo ? { gradientTo: parseColor(scene.settings.background.gradientTo) } : {}),
      angle: scene.settings.background.gradientAngle ?? 90,
    },
    nodes, overlay, channels: Object.fromEntries(map),
    lights, lens,
    style: { ...scene.style },
  };
}
export function screenPoint(fs: FrameState, p: Vec2): Vec2 { return applyMat(fs.view, p); }
export function worldToScreenRect(fs: FrameState, r: Rect): Rect {
  const corners = [applyMat(fs.view, { x: r.x, y: r.y }), applyMat(fs.view, { x: r.x + r.w, y: r.y }), applyMat(fs.view, { x: r.x, y: r.y + r.h }), applyMat(fs.view, { x: r.x + r.w, y: r.y + r.h })];
  return rectFromPoints(corners);
}
