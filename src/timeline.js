/**
 * Scene timeline. An agent lists what each character does and when;
 * blinking, breathing, mouth movement and easing are added automatically.
 * Every frame is a pure function of (scene, t).
 */
import { characterGroup, svgDocument, createCharacter } from "./index.js";
import { expression, blend } from "./expression.js";
import { poseAngles } from "./body.js";
import { visemeAt } from "./visemes.js";
import { FONT_STACK } from "./raster.js";
import { backdrop, SETS } from "./backdrop.js";
import { proportions } from "./rig.js";
import { drawProp, PROPS, HOLDABLE, TOP, propPhysics, DEFAULT_PROP_PHYSICS } from "./props.js";
import { LIMITS, n, path, INK } from "./draw.js";
import { TRACK_CHANNELS, TRACK_EASINGS, sortKeys, sampleKeys, mixNumbers } from "./tracks.js";
import { secondaryMotionAt, validateMotionConfig } from "./motion.js";
import { planPath, pathDistance, samplePath, obstaclesAt } from "./pathfinding.js";

export const ACTIONS = ["walk", "navigate", "approach", "follow", "formation", "say", "face", "pose", "turn", "jump", "sit", "hold", "put", "throw", "catch", "team-carry", "reach", "react", "gesture", "interact", "crouch", "fall", "recover"];
export const GAIT_STYLES = ["walk", "run", "sneak"];
export const REACTION_KINDS = ["anticipate", "recoil", "nod", "shake", "settle"];
export const GESTURE_KINDS = ["open", "point", "fist", "pinch", "thumbs-up", "beckon", "stop"];
export const INTERACTION_KINDS = ["handshake", "high-five", "push", "pull", "bump", "kick"];
const GAITS = {
  walk: { stride: 1, cadence: 1, lift: 1 },
  run: { stride: 0.92, cadence: 1.3, lift: 1.65 },
  sneak: { stride: 1.12, cadence: 0.65, lift: 0.55 },
};
const FIELDS = { walk: ["to"], navigate: ["x", "y"], approach: ["target"], follow: ["target"], formation: ["target", "x", "y"], say: ["text"], face: ["face"], pose: ["pose"], turn: ["yaw"], jump: [], sit: ["on"], hold: ["prop"], put: [], throw: ["prop", "to"], catch: ["prop"], "team-carry": ["target", "prop", "to"], reach: ["hand", "x", "y"], react: ["kind"], gesture: ["hand", "gesture"], interact: ["target", "kind"], crouch: [], fall: [], recover: [] };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (u) => { const k = clamp(u); return k * k * (3 - 2 * k); };
const num = (v) => typeof v === "number" && Number.isFinite(v);

// Compiled scenes are immutable snapshots. Their sorted tracks are prepared once,
// rather than sorting action arrays during every frame evaluation.
const compiledScenes = new WeakSet();
const compiledActions = new WeakMap();
const compiledCamera = new WeakMap();
const compiledPropMoves = new WeakMap();
const compiledTracks = new WeakMap();
const voicedPrefixes = new WeakMap();
const actionsOf = (ch) => compiledActions.get(ch) ?? [...(ch.actions ?? [])].sort((a, b) => a.at - b.at);
const cameraMovesOf = (scene) => compiledCamera.get(scene) ?? [...(scene.camera ?? [])].sort((a, b) => a.at - b.at);
const propMovesOf = (prop) => compiledPropMoves.get(prop) ?? [...(prop.moves ?? [])].sort((a, b) => a.at - b.at);
const tracksOf = (ch) => compiledTracks.get(ch) ?? Object.fromEntries(TRACK_CHANNELS.map((name) => [name, sortKeys(ch.tracks?.[name] ?? [])]));
function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

/** Validate, snapshot and precompile a scene for repeated random-access rendering. */
export function compileScene(input = {}) {
  if (input && compiledScenes.has(input)) return input;
  const validated = createScene(input);
  const scene = structuredClone(validated);
  for (const ch of scene.characters) {
    compiledActions.set(ch, Object.freeze([...(ch.actions ?? [])].sort((a, b) => a.at - b.at)));
    compiledTracks.set(ch, Object.freeze(Object.fromEntries(TRACK_CHANNELS.map((name) => [name, sortKeys(ch.tracks?.[name] ?? [])]))));
  }
  compiledCamera.set(scene, Object.freeze([...scene.camera].sort((a, b) => a.at - b.at)));
  for (const prop of scene.props) compiledPropMoves.set(prop, Object.freeze([...(prop.moves ?? [])].sort((a, b) => a.at - b.at)));
  deepFreeze(scene);
  compiledScenes.add(scene);
  return scene;
}

/** Evaluate a compiled scene at an arbitrary timestamp. */
export function evaluateFrame(scene, time, voices) {
  if (!num(time) || time < 0) throw new Error("time must be a non-negative number");
  const compiled = compiledScenes.has(scene) ? scene : compileScene(scene);
  return statesAt(compiled, time, voices);
}

/** Render a single SVG frame from a compiled scene. */
export function renderFrame(scene, time, voices) {
  if (!num(time) || time < 0) throw new Error("time must be a non-negative number");
  const compiled = compiledScenes.has(scene) ? scene : compileScene(scene);
  return renderScene(compiled, time, voices);
}

function validateCharacterTracks(ch, id, errors) {
  if (ch.tracks === undefined) return;
  if (!ch.tracks || typeof ch.tracks !== "object" || Array.isArray(ch.tracks)) {
    errors.push(`${id}: tracks must be an object`);
    return;
  }
  for (const name of Object.keys(ch.tracks)) if (!TRACK_CHANNELS.includes(name)) errors.push(`${id}: unknown track channel "${name}"`);
  for (const name of TRACK_CHANNELS) {
    const keys = ch.tracks[name];
    if (keys === undefined) continue;
    if (!Array.isArray(keys) || keys.length === 0) { errors.push(`${id}: tracks.${name} must be a non-empty array`); continue; }
    const ordered = [...keys].sort((a, b) => (a?.at ?? 0) - (b?.at ?? 0));
    let last = -Infinity;
    for (const key of ordered) {
      const where = `${id} tracks.${name} key at ${key?.at}`;
      if (!key || typeof key !== "object" || !num(key.at) || key.at < 0) { errors.push(`${id}: tracks.${name} keys need at >= 0`); continue; }
      if (key.at <= last) errors.push(`${where}: key times must be unique`);
      last = key.at;
      if (key.ease !== undefined && !TRACK_EASINGS.includes(key.ease)) errors.push(`${where}: ease must be ${TRACK_EASINGS.join(", ")}`);
      if (name === "root") {
        const fields = ["x", "y", "yaw", "tilt"];
        if (!fields.some((field) => key[field] !== undefined)) errors.push(`${where}: needs x, y, yaw or tilt`);
        for (const field of fields) if (key[field] !== undefined && !num(key[field])) errors.push(`${where}: ${field} must be a number`);
      } else if (name === "pose") {
        if (typeof key.value !== "string") errors.push(`${where}: value must be a pose name`);
        else try { poseAngles(key.value); } catch (error) { errors.push(`${where}: ${error.message}`); }
      } else if (name === "face") {
        if (typeof key.value !== "string") errors.push(`${where}: value must be an expression name`);
        else try { expression(key.value); } catch (error) { errors.push(`${where}: ${error.message}`); }
      } else if (name === "look") {
        if (key.x === undefined && key.y === undefined) errors.push(`${where}: needs x or y`);
        for (const field of ["x", "y"]) if (key[field] !== undefined && (!num(key[field]) || key[field] < -1 || key[field] > 1)) errors.push(`${where}: ${field} must be between -1 and 1`);
      } else if (name === "head") {
        if (key.yaw === undefined && key.tilt === undefined) errors.push(`${where}: needs yaw or tilt`);
        if (key.yaw !== undefined && (!num(key.yaw) || key.yaw < -45 || key.yaw > 45)) errors.push(`${where}: yaw must be between -45 and 45 degrees`);
        if (key.tilt !== undefined && (!num(key.tilt) || key.tilt < -25 || key.tilt > 25)) errors.push(`${where}: tilt must be between -25 and 25 degrees`);
      }
    }
  }
}

export function createScene(input = {}) {
  const { width = 1280, height = 720, fps = 30, duration, background = "#cfe9ff", ground = "#9fd18b", set = "plain", camera = [], characters = [], props = [], obstacles = [] } = input;
  const errors = [];
  for (const [k, v] of Object.entries({ width, height, fps, duration })) if (!num(v) || v <= 0) errors.push(`${k} must be a positive number`);
  if (width % 2 || height % 2) errors.push("width and height must be even (needed for MP4)");
  if (duration > 600) errors.push("duration must be 600 seconds or less");
  for (const [k, v] of Object.entries({ background, ground })) if (!/^#[0-9a-f]{6}$/i.test(v)) errors.push(`${k} must be #rrggbb`);
  if (!Array.isArray(characters) || characters.length === 0) errors.push("characters must be a non-empty list");
  if (!SETS.includes(set)) errors.push(`set must be one of: ${SETS.join(", ")}`);
  if (!Array.isArray(camera)) errors.push("camera must be a list");
  let cameraBusy = 0;
  for (const m of Array.isArray(camera) ? [...camera].sort((p, q) => p.at - q.at) : []) {
    const where = `camera move at ${m.at}`;
    if (!num(m.at) || m.at < 0 || !num(m.duration) || m.duration <= 0) errors.push(`${where}: needs at >= 0 and duration > 0`);
    for (const k of ["x", "y"]) if (m[k] !== undefined && !num(m[k])) errors.push(`${where}: ${k} must be a number`);
    if (m.zoom !== undefined && !(num(m.zoom) && m.zoom >= 1 && m.zoom <= 4)) errors.push(`${where}: zoom must be 1 to 4`);
    if (m.at < cameraBusy - 1e-9) errors.push(`${where}: overlaps another camera move`);
    cameraBusy = m.at + m.duration;
  }
  const obstacleIds = new Set();
  if (!Array.isArray(obstacles)) errors.push("obstacles must be a list");
  for (const obstacle of Array.isArray(obstacles) ? obstacles : []) {
    const where = `obstacle ${obstacle?.id ?? "(unnamed)"}`;
    if (typeof obstacle.id !== "string" || !/^[\w-]+$/.test(obstacle.id) || obstacleIds.has(obstacle.id)) errors.push(`${where}: needs a unique id`);
    obstacleIds.add(obstacle.id);
    for (const field of ["x", "y", "width", "height"]) if (!num(obstacle[field])) errors.push(`${where}: ${field} must be a finite number`);
    if (num(obstacle.width) && obstacle.width <= 0) errors.push(`${where}: width must be positive`);
    if (num(obstacle.height) && obstacle.height <= 0) errors.push(`${where}: height must be positive`);
    if (obstacle.padding !== undefined && !(num(obstacle.padding) && obstacle.padding >= 0 && obstacle.padding <= 1000)) errors.push(`${where}: padding must be between 0 and 1000`);
    if (obstacle.visible !== undefined && typeof obstacle.visible !== "boolean") errors.push(`${where}: visible must be boolean`);
    if (obstacle.color !== undefined && !/^#[0-9a-f]{6}$/i.test(obstacle.color)) errors.push(`${where}: color must be #rrggbb`);
    if (obstacle.moves !== undefined && !Array.isArray(obstacle.moves)) errors.push(`${where}: moves must be a list`);
    let moveBusy = 0;
    for (const move of Array.isArray(obstacle.moves) ? [...obstacle.moves].sort((a, b) => (a?.at ?? 0) - (b?.at ?? 0)) : []) {
      if (!move || typeof move !== "object" || Array.isArray(move)) { errors.push(`${where}: each obstacle move must be an object`); continue; }
      if (!num(move.at) || move.at < 0 || !num(move.duration) || move.duration <= 0) errors.push(`${where}: obstacle moves need at >= 0 and duration > 0`);
      for (const field of ["x", "y"]) if (move[field] !== undefined && !num(move[field])) errors.push(`${where}: obstacle move ${field} must be finite`);
      if (move.x === undefined && move.y === undefined) errors.push(`${where}: obstacle move needs x and/or y`);
      if (move.at < moveBusy - 1e-9) errors.push(`${where}: obstacle moves overlap`);
      moveBusy = move.at + move.duration;
    }
  }
  const ids = new Set(), byId = new Map();
  if (!Array.isArray(props)) errors.push("props must be a list");
  for (const p of Array.isArray(props) ? props : []) {
    if (typeof p.id !== "string" || !/^[\w-]+$/.test(p.id) || byId.has(p.id)) errors.push("each prop needs a unique id");
    if (!PROPS.includes(p.type)) errors.push(`${p.id}: type must be one of ${PROPS.join(", ")}`);
    if (p.on === undefined && !num(p.x)) errors.push(`${p.id}: needs x, or "on" with a table or box id`);
    for (const k of ["x", "y", "size"]) if (p[k] !== undefined && !num(p[k])) errors.push(`${p.id}: ${k} must be a number`);
    if (p.mass !== undefined && !(num(p.mass) && p.mass > 0 && p.mass <= 20)) errors.push(`${p.id}: mass must be greater than 0 and at most 20`);
    if (p.friction !== undefined && !(num(p.friction) && p.friction >= 0 && p.friction <= 1)) errors.push(`${p.id}: friction must be between 0 and 1`);
    if (p.restitution !== undefined && !(num(p.restitution) && p.restitution >= 0 && p.restitution <= 1)) errors.push(`${p.id}: restitution must be between 0 and 1`);
    if (p.color !== undefined && !/^#[0-9a-f]{6}$/i.test(p.color)) errors.push(`${p.id}: color must be #rrggbb`);
    let busy = 0;
    for (const m of [...(p.moves ?? [])].sort((a, b) => a.at - b.at)) {
      if (!num(m.at) || m.at < 0 || !num(m.duration) || m.duration <= 0 || !num(m.x)) errors.push(`${p.id}: each move needs at, duration and x`);
      for (const k of ["y", "arc"]) if (m[k] !== undefined && !num(m[k])) errors.push(`${p.id}: move ${k} must be a number`);
      if (m.at < busy - 1e-9) errors.push(`${p.id}: moves overlap`);
      busy = m.at + m.duration;
    }
    byId.set(p.id, p);
  }
  for (const p of byId.values()) if (p.on !== undefined) {
    const base = byId.get(p.on);
    if (!base || !SURFACES().includes(base.type) || base.on !== undefined) errors.push(`${p.id}: "on" must name a table or box that stands on the floor`);
  }
  for (const ch of Array.isArray(characters) ? characters : []) {
    if (typeof ch.id !== "string" || !/^[\w-]+$/.test(ch.id) || ids.has(ch.id)) errors.push("each character needs a unique id (letters, digits, - or _)");
    ids.add(ch.id);
    if (!num(ch.x)) errors.push(`${ch.id}: x must be a number`);
    try { createCharacter(ch.spec ?? {}); } catch (e) { errors.push(`${ch.id}: ${e.message}`); }
    errors.push(...validateMotionConfig(ch.motion, ch.id));
    validateCharacterTracks(ch, ch.id, errors);
    const busy = {};
    for (const a of actionsOf(ch)) {
      const where = `${ch.id} ${a.type} at ${a.at}`;
      if (!ACTIONS.includes(a.type)) { errors.push(`${where}: type must be one of ${ACTIONS.join(", ")}`); continue; }
      if (!num(a.at) || a.at < 0 || !num(a.duration) || a.duration <= 0) errors.push(`${where}: needs at >= 0 and duration > 0`);
      for (const f of FIELDS[a.type]) if (a[f] === undefined) errors.push(`${where}: missing "${f}"`);
      if (a.type === "walk" && a.to !== undefined && !num(a.to)) errors.push(`${where}: "to" must be a number`);
      if (a.type === "walk" && a.cadence !== undefined && !(num(a.cadence) && a.cadence > 0 && a.cadence <= 8)) errors.push(`${where}: "cadence" must be greater than 0 and at most 8 cycles/second`);
      if (a.type === "walk" && a.stride !== undefined && !(num(a.stride) && a.stride > 0)) errors.push(`${where}: "stride" must be a positive number`);
      if (a.type === "walk" && a.style !== undefined && !GAIT_STYLES.includes(a.style)) errors.push(`${where}: "style" must be ${GAIT_STYLES.join(", ")}`);
      if (["navigate", "approach", "formation"].includes(a.type)) {
        if (a.style !== undefined && !GAIT_STYLES.includes(a.style)) errors.push(`${where}: "style" must be ${GAIT_STYLES.join(", ")}`);
        if (a.cadence !== undefined && !(num(a.cadence) && a.cadence > 0 && a.cadence <= 8)) errors.push(`${where}: "cadence" must be greater than 0 and at most 8 cycles/second`);
        if (a.stride !== undefined && !(num(a.stride) && a.stride > 0)) errors.push(`${where}: "stride" must be a positive number`);
      }
      if (a.type === "navigate" && (!num(a.x) || !num(a.y))) errors.push(`${where}: navigate needs numeric destination x and y`);
      if (a.type === "approach") {
        const targetCharacter = (characters ?? []).some((target) => target.id === a.target);
        if (!targetCharacter && !byId.has(a.target)) errors.push(`${where}: target must name a character or existing prop`);
        if (targetCharacter && a.target === ch.id) errors.push(`${where}: a character cannot approach itself`);
        if (a.distance !== undefined && !(num(a.distance) && a.distance > 0 && a.distance <= 1000)) errors.push(`${where}: distance must be greater than 0 and at most 1000`);
      }
      if (a.type === "follow") {
        const target = (characters ?? []).find((candidate) => candidate.id === a.target);
        if (!target || target.id === ch.id) errors.push(`${where}: target must name another character`);
        if (a.distance !== undefined && !(num(a.distance) && a.distance >= 20 && a.distance <= 1000)) errors.push(`${where}: distance must be between 20 and 1000`);
        if (a.side !== undefined && ![-1, 1].includes(a.side)) errors.push(`${where}: side must be -1 or 1`);
        if (a.style !== undefined && !GAIT_STYLES.includes(a.style)) errors.push(`${where}: style must be ${GAIT_STYLES.join(", ")}`);
      }
      if (a.type === "formation") {
        const target = (characters ?? []).find((candidate) => candidate.id === a.target);
        if (!target || target.id === ch.id) errors.push(`${where}: target must name another character`);
        if (!num(a.x) || !num(a.y)) errors.push(`${where}: formation needs numeric group destination x and y`);
        if (a.spacing !== undefined && !(num(a.spacing) && a.spacing >= 20 && a.spacing <= 600)) errors.push(`${where}: spacing must be between 20 and 600`);
      }
      if (a.type === "react" && !REACTION_KINDS.includes(a.kind)) errors.push(`${where}: "kind" must be ${REACTION_KINDS.join(", ")}`);
      if (a.type === "gesture") {
        if (!["left", "right", "both"].includes(a.hand)) errors.push(`${where}: hand must be left, right or both`);
        if (!GESTURE_KINDS.includes(a.gesture)) errors.push(`${where}: gesture must be ${GESTURE_KINDS.join(", ")}`);
      }
      if (a.type === "interact") {
        if (!INTERACTION_KINDS.includes(a.kind)) errors.push(`${where}: kind must be ${INTERACTION_KINDS.join(", ")}`);
        const characterTarget = (characters ?? []).some((target) => target.id === a.target);
        const propTarget = byId.has(a.target);
        if (!characterTarget && !propTarget) errors.push(`${where}: target must name another character or an existing prop`);
        if (characterTarget && propTarget) errors.push(`${where}: target id is ambiguous; character and prop ids must not collide`);
        if (characterTarget && a.target === ch.id) errors.push(`${where}: a character cannot interact with itself`);
        if (characterTarget && !["handshake", "high-five", "push", "pull", "bump"].includes(a.kind)) errors.push(`${where}: character targets support handshake, high-five, push, pull or bump`);
        if (propTarget && !["push", "pull", "kick"].includes(a.kind)) errors.push(`${where}: prop targets support push, pull or kick`);
        if (propTarget && a.kind === "kick" && byId.get(a.target)?.type !== "ball") errors.push(`${where}: kick requires a ball target`);
        if (propTarget && a.kind === "push" && !["ball", "box", "cup", "phone"].includes(byId.get(a.target)?.type)) errors.push(`${where}: push requires a movable prop (ball, box, cup or phone)`);
        if (propTarget && a.kind === "pull" && !["box", "cup", "phone"].includes(byId.get(a.target)?.type)) errors.push(`${where}: pull requires a grippable prop (box, cup or phone)`);
        if (a.hand !== undefined && !["left", "right"].includes(a.hand)) errors.push(`${where}: hand must be left or right`);
        if (a.strength !== undefined && !(num(a.strength) && a.strength >= 0 && a.strength <= 2.5)) errors.push(`${where}: strength must be between 0 and 2.5`);
        if (a.direction !== undefined && ![-1, 1].includes(a.direction)) errors.push(`${where}: direction must be -1 or 1`);
      }
      if (a.type === "crouch" && a.amount !== undefined && !(num(a.amount) && a.amount >= 0 && a.amount <= 1)) errors.push(`${where}: amount must be between 0 and 1`);
      if (a.type === "fall" && a.direction !== undefined && ![-1, 1].includes(a.direction)) errors.push(`${where}: direction must be -1 or 1`);
      if (a.type === "reach") {
        if (!["left", "right"].includes(a.hand)) errors.push(`${where}: hand must be left or right`);
        if (!num(a.x) || !num(a.y)) errors.push(`${where}: reach needs numeric world-space x and y`);
        if (a.bend !== undefined && ![-1, 1].includes(a.bend)) errors.push(`${where}: bend must be -1 or 1`);
      }
      if (a.view !== undefined && !["side", "front"].includes(a.view)) errors.push(`${where}: "view" must be side or front`);
      if (a.type === "turn" && a.yaw !== undefined && !num(a.yaw)) errors.push(`${where}: "yaw" must be a number`);
      if (a.type === "say" && a.text !== undefined && typeof a.text !== "string") errors.push(`${where}: "text" must be a string`);
      if (a.audio !== undefined && (a.type !== "say" || typeof a.audio !== "string")) errors.push(`${where}: "audio" is a file name, only for say`);
      try { if (a.type === "face" && a.face) expression(a.face); if (a.type === "pose" && a.pose) poseAngles(a.pose); } catch (e) { errors.push(`${where}: ${e.message}`); }
      if (a.type === "sit" && a.on !== undefined && byId.get(a.on)?.type !== "chair") errors.push(`${where}: "on" must name a chair`);
      if (a.type === "hold" && a.prop !== undefined && !HOLDABLE.includes(byId.get(a.prop)?.type)) errors.push(`${where}: "prop" must name a ${HOLDABLE.join(", ")}`);
      if (a.type === "put") {
        if (!(ch.actions ?? []).some((h) => ["hold", "catch"].includes(h.type) && h.at < a.at)) errors.push(`${where}: nothing is held yet`);
        if (a.x !== undefined && !num(a.x)) errors.push(`${where}: "x" must be a number`);
        if (a.on !== undefined && !SURFACES().includes(byId.get(a.on)?.type)) errors.push(`${where}: "on" must name a table or box`);
      }
      if (a.type === "throw") {
        if (!HOLDABLE.includes(byId.get(a.prop)?.type)) errors.push(`${where}: "prop" must name a holdable prop (${HOLDABLE.join(", ")})`);
        if (!num(a.to)) errors.push(`${where}: "to" must be a numeric world-space x coordinate`);
        if (a.height !== undefined && !(num(a.height) && a.height >= 0 && a.height <= 600)) errors.push(`${where}: height must be between 0 and 600`);
        if (a.flightTime !== undefined && !(num(a.flightTime) && a.flightTime >= 0.25 && a.flightTime <= 8)) errors.push(`${where}: flightTime must be between 0.25 and 8 seconds`);
        const heldBefore = (ch.actions ?? []).some((h) => ["hold", "catch"].includes(h.type) && h.prop === a.prop
          && (h.type === "catch" ? h.at : h.at + reachTime(h)) <= throwReleaseTime(a)
          && !(ch.actions ?? []).some((later) => ["put", "throw"].includes(later.type) && later.prop !== undefined && later.prop === a.prop && later.at > h.at && later.at < a.at));
        if (!heldBefore) errors.push(`${where}: the character must hold "${a.prop}" before throwing it`);
      }
      if (a.type === "catch") {
        if (!HOLDABLE.includes(byId.get(a.prop)?.type)) errors.push(`${where}: "prop" must name a holdable prop (${HOLDABLE.join(", ")})`);
      }
      if (a.type === "team-carry") {
        const target = (characters ?? []).find((candidate) => candidate.id === a.target);
        if (!target || target.id === ch.id) errors.push(`${where}: target must name another character`);
        if (byId.get(a.prop)?.type !== "box") errors.push(`${where}: team-carry requires a box prop`);
        if (!num(a.to)) errors.push(`${where}: "to" must be a numeric destination x coordinate`);
        if (a.target === ch.id) errors.push(`${where}: a character cannot team-carry with itself`);
      }
      const busyKeys = ["walk", "navigate", "approach", "follow", "formation"].includes(a.type) ? ["movement"]
        : a.type === "reach" ? [`reach:${a.hand}`]
          : a.type === "gesture" ? (a.hand === "both" ? ["gesture:left", "gesture:right"] : [`gesture:${a.hand}`])
            : a.type === "interact" ? ["interact"] : a.type === "team-carry" ? ["team-carry"] : [a.type];
      for (const busyKey of busyKeys) {
        if (a.at < (busy[busyKey] ?? 0) - 1e-9) errors.push(`${where}: overlaps another ${a.type}${a.type === "reach" || a.type === "gesture" ? ` on the ${a.hand} hand` : ""}`);
        busy[busyKey] = a.at + a.duration;
      }
    }
  }
  // a seated character has to be next to the chair: walk there first
  if (!errors.length) for (const ch of characters) for (const a of ch.actions ?? []) {
    if (a.type !== "sit") continue;
    const hasPlannedArrival = (ch.actions ?? []).some((move) => ["navigate", "approach"].includes(move.type) && move.at < a.at);
    if (!hasPlannedArrival && Math.abs(stateAt(ch, a.at).x - byId.get(a.on).x) > (ch.size ?? 60) * 1.5) errors.push(`${ch.id} sit at ${a.at}: too far from "${a.on}", walk to x=${byId.get(a.on).x} first`);
  }
  // Explicit character contacts need to be physically reachable at their authored time.
  if (!errors.length) for (const ch of characters) for (const a of ch.actions ?? []) {
    if (a.type !== "interact" || !["handshake", "high-five", "push", "pull", "bump"].includes(a.kind)) continue;
    const target = characters.find((candidate) => candidate.id === a.target);
    if (!target) continue;
    const hasPlannedApproach = (ch.actions ?? []).some((move) => move.type === "approach" && move.target === a.target && move.at + move.duration <= a.at);
    const distance = Math.abs(stateAt(ch, a.at).x - stateAt(target, a.at).x);
    const limit = ((ch.size ?? 60) + (target.size ?? 60)) * (["push", "pull", "bump"].includes(a.kind) ? 1.15 : 1.35);
    if (!hasPlannedApproach && distance > limit) errors.push(`${ch.id} ${a.kind} at ${a.at}: target "${a.target}" is too far away; move closer first`);
  }
  if (!errors.length) {
    const sceneRef = { width, height, characters, props };
    for (const ch of characters) for (const a of ch.actions ?? []) {
      if (a.type !== "interact" || !byId.has(a.target)) continue;
      const target = byId.get(a.target);
      const actorX = stateAt(ch, a.at).x, targetX = propAt(sceneRef, target, a.at).x;
      const limit = (ch.size ?? 60) * 1.35 + (target.size ?? 60) * 0.55;
      const hasPlannedApproach = (ch.actions ?? []).some((move) => move.type === "approach" && move.target === target.id && move.at + move.duration <= a.at);
      if (!hasPlannedApproach && Math.abs(actorX - targetX) > limit) errors.push(`${ch.id} ${a.kind} at ${a.at}: prop "${target.id}" is too far away; walk closer first`);
      for (const owner of characters) {
        let held = false;
        for (const ownerAction of actionsOf(owner)) {
          if (ownerAction.at > a.at) break;
          if ((ownerAction.type === "hold" || ownerAction.type === "catch") && ownerAction.prop === target.id) held = true;
          if (ownerAction.type === "put" && held && releaseTime(ownerAction) <= a.at) held = false;
          if (ownerAction.type === "throw" && ownerAction.prop === target.id && throwReleaseTime(ownerAction) <= a.at) held = false;
        }
        if (held) errors.push(`${ch.id} ${a.kind} at ${a.at}: prop "${target.id}" is currently held; put it down first`);
      }
    }
    // Validate deterministic throw/catch windows and coordinated two-person carries.
    for (const ch of characters) for (const action of ch.actions ?? []) {
      if (action.type === "catch") {
        const prop = byId.get(action.prop);
        const throws = characters.flatMap((owner) => (owner.actions ?? [])
          .filter((candidate) => candidate.type === "throw" && candidate.prop === action.prop && throwReleaseTime(candidate) < action.at)
          .map((candidate) => ({ owner, action: candidate })));
        throws.sort((a, b) => throwReleaseTime(b.action) - throwReleaseTime(a.action));
        const thrown = throws[0];
        if (!thrown) { errors.push(`${ch.id} catch at ${action.at}: prop "${action.prop}" has no earlier throw`); continue; }
        const flight = thrown.action.flightTime ?? Math.max(0.6, Math.min(1.5, thrown.action.duration * 1.1));
        const release = throwReleaseTime(thrown.action);
        if (action.at > release + flight + 0.12) errors.push(`${ch.id} catch at ${action.at}: prop "${action.prop}" has already landed`);
        if (prop) {
          const from = stateAt(thrown.owner, release).x;
          const dir = Math.sign(thrown.action.to - from) || 1;
          const startX = from + dir * (thrown.owner.size ?? 60) * 0.55;
          const u = clamp((action.at - release) / flight);
          const catchX = startX + (thrown.action.to - startX) * u;
          if (Math.abs(stateAt(ch, action.at).x - catchX) > (ch.size ?? 60) * 1.85) errors.push(`${ch.id} catch at ${action.at}: prop "${action.prop}" is outside catching reach`);
        }
        const otherCatch = characters.some((owner) => (owner.actions ?? []).some((candidate) => candidate !== action && candidate.type === "catch" && candidate.prop === action.prop && candidate.at > thrown.action.at && candidate.at < release + flight));
        if (otherCatch) errors.push(`${ch.id} catch at ${action.at}: prop "${action.prop}" has another catch action in the same flight`);
      }
      if (action.type === "throw") {
        for (const owner of characters) for (const candidate of owner.actions ?? []) {
          if (["hold", "catch"].includes(candidate.type) && candidate.prop === action.prop && candidate.at < action.at && owner.id !== ch.id
            && !owner.actions.some((release) => ["put", "throw"].includes(release.type) && release.prop === action.prop && release.at > candidate.at && release.at <= action.at)) {
            errors.push(`${ch.id} throw at ${action.at}: prop "${action.prop}" is held by ${owner.id}`);
          }
        }
        if (byId.get(action.prop)?.moves?.some((move) => move.at >= throwReleaseTime(action))) errors.push(`${ch.id} throw at ${action.at}: prop "${action.prop}" has conflicting authored moves`);
      }
      if (action.type === "team-carry") {
        const partner = characters.find((candidate) => candidate.id === action.target);
        const prop = byId.get(action.prop);
        if (!partner || !prop) continue;
        const actorX = stateAt(ch, action.at).x, partnerX = stateAt(partner, action.at).x;
        const gap = Math.abs(actorX - partnerX);
        if (gap > ((ch.size ?? 60) + (partner.size ?? 60)) * 2.1) errors.push(`${ch.id} team-carry at ${action.at}: partner "${partner.id}" is too far away`);
        const propX = action.at > 0.001
          ? propAt(sceneRef, prop, action.at - 0.001).x
          : prop.x ?? (prop.on ? propAt(sceneRef, byId.get(prop.on), 0).x : NaN);
        if (Math.abs((actorX + partnerX) / 2 - propX) > ((ch.size ?? 60) + (partner.size ?? 60)) * 0.95) errors.push(`${ch.id} team-carry at ${action.at}: box "${prop.id}" is out of shared reach`);
        if (propPhysics(prop).mass > 12) errors.push(`${ch.id} team-carry at ${action.at}: box mass exceeds the two-person carry limit`);
        for (const owner of characters) for (const candidate of owner.actions ?? []) {
          if (candidate.type === "team-carry" && candidate !== action && candidate.prop === action.prop && candidate.at < action.at + action.duration && action.at < candidate.at + candidate.duration) errors.push(`${ch.id} team-carry at ${action.at}: box "${action.prop}" has overlapping team-carry actions`);
          if ((candidate.type === "hold" || candidate.type === "catch") && candidate.prop === action.prop && candidate.at <= action.at) errors.push(`${ch.id} team-carry at ${action.at}: box "${action.prop}" is already held`);
        }
      }
    }
  }
  if (errors.length) throw new Error(`Invalid scene: ${errors.join("; ")}`);

  if (errors.length) throw new Error(`Invalid scene: ${errors.join("; ")}`);

  // Normalize navigation into immutable, timestamp-addressable routes. A single
  // formation command produces synchronized routes for both participants.
  const normalizedCharacters = characters.map((ch) => ({ ...ch, actions: actionsOf(ch).map((action) => ({ ...action })) }));
  const baseY = (ch) => ch.y ?? height * 0.82 + (ch.size ?? 60) * 0.4;
  const normalizedById = new Map(normalizedCharacters.map((ch) => [ch.id, ch]));
  // Following is evaluated from target timestamps. Reject cyclic dependency
  // graphs so random-access evaluation cannot depend on character iteration order.
  const followEdges = new Map(normalizedCharacters.map((actor) => [actor.id,
    (actor.actions ?? []).filter((action) => action.type === "follow").map((action) => action.target)]));
  const visitingFollow = new Set(), visitedFollow = new Set();
  const visitFollow = (id) => {
    if (visitingFollow.has(id)) { errors.push(`cyclic follow dependency involving "${id}"`); return; }
    if (visitedFollow.has(id)) return;
    visitingFollow.add(id);
    for (const targetId of followEdges.get(id) ?? []) if (followEdges.has(targetId)) visitFollow(targetId);
    visitingFollow.delete(id);
    visitedFollow.add(id);
  };
  for (const id of followEdges.keys()) visitFollow(id);
  for (const actor of normalizedCharacters) for (const action of actor.actions ?? []) if (action.type === "follow") {
    const target = normalizedById.get(action.target);
    if (!target) continue;
    const follows = (actor.actions ?? []).filter((candidate) => candidate.type === "follow");
    if (follows.length > 1) errors.push(`${actor.id}: only one follow action per character is supported in V3.9`);
    const startState = stateAt(actor, action.at), targetState = stateAt(target, action.at);
    const side = action.side ?? (startState.x <= targetState.x ? -1 : 1);
    action._followFrom = { x: startState.x, y: baseY(actor) + startState.yOffset };
    action._followSide = side;
    action._followDistance = action.distance ?? ((actor.size ?? 60) + (target.size ?? 60)) * 0.7;
    action._followBaseY = baseY(actor);
  }
  for (const actor of characters) for (const action of actor.actions ?? []) if (action.type === "formation") {
    const partner = normalizedById.get(action.target);
    if (!partner) continue;
    const movementConflict = (partner.actions ?? []).some((candidate) =>
      ["walk", "navigate", "approach", "formation", "team-carry"].includes(candidate.type)
      && candidate.at < action.at + action.duration && action.at < candidate.at + candidate.duration);
    if (movementConflict) errors.push(`${actor.id} formation at ${action.at}: partner "${action.target}" has a conflicting movement action`);
  }
  const tasks = normalizedCharacters.flatMap((ch) => ch.actions
    .filter((action) => ["navigate", "approach", "formation"].includes(action.type))
    .map((action) => ({ actor: ch, action })))
    .sort((a, b) => a.action.at - b.action.at || a.actor.id.localeCompare(b.actor.id));
  const routeFor = (actor, action, destination) => {
    const startState = stateAt(actor, action.at);
    const start = { x: startState.x, y: baseY(actor) + startState.yOffset };
    const route = planPath(start, destination, obstaclesAt(obstacles, action.at), { clearance: (actor.size ?? 60) * 0.28 });
    action._route = route.points;
    action._routeDistance = route.distance;
    action._baseY = baseY(actor);
    action._from = start;
    action._destination = { ...destination };
    return route;
  };
  for (const { actor, action } of tasks) {
    if (action.type === "navigate") {
      try { routeFor(actor, action, { x: action.x, y: action.y }); }
      catch (error) { errors.push(`${actor.id} navigate at ${action.at}: ${error.message}`); }
    } else if (action.type === "approach") {
      try {
        let target;
        const targetCharacter = normalizedById.get(action.target);
        if (targetCharacter) {
          const state = stateAt(targetCharacter, action.at);
          target = { x: state.x, y: baseY(targetCharacter) + state.yOffset };
        } else {
          const prop = byId.get(action.target), at = propAt({ width, height, characters: normalizedCharacters, props }, prop, action.at);
          target = { x: at.x, y: at.y };
        }
        const state = stateAt(actor, action.at), start = { x: state.x, y: baseY(actor) + state.yOffset };
        let dx = start.x - target.x, dy = start.y - target.y, length = Math.hypot(dx, dy);
        if (length < 1e-6) { dx = -1; dy = 0; length = 1; }
        const targetSize = normalizedById.get(action.target)?.size ?? byId.get(action.target)?.size ?? 30;
        const stop = action.distance ?? ((actor.size ?? 60) * 0.75 + targetSize * 0.45 + 8);
        const destination = { x: target.x + dx / length * stop, y: target.y + dy / length * stop };
        const route = routeFor(actor, action, destination);
        action._targetPoint = target;
      } catch (error) { errors.push(`${actor.id} approach at ${action.at}: ${error.message}`); }
    } else if (action.type === "formation") {
      const partner = normalizedById.get(action.target);
      if (!partner) continue;
      const aState = stateAt(actor, action.at), bState = stateAt(partner, action.at);
      const aStart = { x: aState.x, y: baseY(actor) + aState.yOffset };
      const bStart = { x: bState.x, y: baseY(partner) + bState.yOffset };
      let ax = bStart.x - aStart.x, ay = bStart.y - aStart.y, axisLength = Math.hypot(ax, ay);
      if (axisLength < 1e-6) { ax = 0; ay = 1; axisLength = 1; }
      ax /= axisLength; ay /= axisLength;
      const spacing = action.spacing ?? Math.max(80, ((actor.size ?? 60) + (partner.size ?? 60)) * 0.9);
      const aGoal = { x: action.x - ax * spacing / 2, y: action.y - ay * spacing / 2 };
      const bGoal = { x: action.x + ax * spacing / 2, y: action.y + ay * spacing / 2 };
      const aRouteAction = { type: "navigate", at: action.at, duration: action.duration, x: aGoal.x, y: aGoal.y,
        style: action.style ?? "walk", cadence: action.cadence, stride: action.stride, _formation: action.target };
      const bRouteAction = { ...aRouteAction, x: bGoal.x, y: bGoal.y, _formation: actor.id };
      try {
        routeFor(actor, aRouteAction, aGoal);
        routeFor(partner, bRouteAction, bGoal);
        actor.actions.push(aRouteAction);
        partner.actions.push(bRouteAction);
        actor.actions.sort((a, b) => a.at - b.at);
        partner.actions.sort((a, b) => a.at - b.at);
      } catch (error) { errors.push(`${actor.id} formation at ${action.at}: ${error.message}`); }
    }
  }
  if (!errors.length) {
    // Resolve follower endpoints from target to follower, so chained follows
    // have a stable frozen endpoint after each authored follow window.
    const followOrder = [], seenFollow = new Set();
    const orderFollow = (id) => {
      if (seenFollow.has(id)) return;
      seenFollow.add(id);
      for (const targetId of followEdges.get(id) ?? []) if (followEdges.has(targetId)) orderFollow(targetId);
      followOrder.push(id);
    };
    for (const id of followEdges.keys()) orderFollow(id);
    for (const id of followOrder) {
      const actor = normalizedById.get(id);
      for (const action of actor?.actions ?? []) if (action.type === "follow") {
        const target = normalizedById.get(action.target);
        if (!target) continue;
        const targetState = stateAt(target, action.at + action.duration);
        action._followTo = { x: targetState.x + (action._followSide ?? -1) * (action._followDistance ?? 0),
          y: baseY(target) + targetState.yOffset };
      }
    }
  }
  if (!errors.length) {
    const routedScene = { width, height, characters: normalizedCharacters, props };
    for (const ch of normalizedCharacters) for (const action of ch.actions ?? []) {
      if (action.type === "sit") {
        const chair = byId.get(action.on);
        if (chair && Math.abs(stateAt(ch, action.at).x - chair.x) > (ch.size ?? 60) * 1.5) errors.push(`${ch.id} sit at ${action.at}: still too far from "${action.on}" after navigation`);
      }
      if (action.type === "interact" && ["handshake", "high-five", "push", "pull", "bump"].includes(action.kind)) {
        const target = normalizedById.get(action.target);
        if (target) {
          const distance = Math.abs(stateAt(ch, action.at).x - stateAt(target, action.at).x);
          const limit = ((ch.size ?? 60) + (target.size ?? 60)) * (["push", "pull", "bump"].includes(action.kind) ? 1.15 : 1.35);
          if (distance > limit) errors.push(`${ch.id} ${action.kind} at ${action.at}: target "${target.id}" is still too far after navigation`);
        } else if (byId.has(action.target)) {
          const targetProp = byId.get(action.target), point = propAt(routedScene, targetProp, action.at);
          if (Math.abs(stateAt(ch, action.at).x - point.x) > (ch.size ?? 60) * 1.35 + (targetProp.size ?? 60) * 0.55) errors.push(`${ch.id} ${action.kind} at ${action.at}: prop "${targetProp.id}" is still too far after navigation`);
        }
      }
      if (action.type === "team-carry") {
        const partner = normalizedById.get(action.target), prop = byId.get(action.prop);
        if (partner && prop) {
          const a = stateAt(ch, action.at), b = stateAt(partner, action.at);
          if (Math.abs(a.x - b.x) > ((ch.size ?? 60) + (partner.size ?? 60)) * 2.1) errors.push(`${ch.id} team-carry at ${action.at}: partner "${partner.id}" is still too far after navigation`);
        }
      }
    }
  }
  if (errors.length) throw new Error(`Invalid scene: ${errors.join("; ")}`);
  return { width, height, fps, duration, background, ground, set, camera, characters: normalizedCharacters, props, obstacles };
}

const footHeight = (spec, size) => proportions(createCharacter(spec ?? {}), size).foot;
const SURFACES = () => Object.keys(TOP).filter((type) => type !== "chair");
/** An item is grabbed, or set down, this long into its action. */
const reachTime = (a) => Math.min(0.3, a.duration / 3);
const releaseTime = (a) => a.at + a.duration / 2;
const throwReleaseTime = (a) => a.at + Math.min(0.24, a.duration * 0.25);
/** How far the hand has stretched toward an item, 0..1, around the moment it is grabbed or released. */
const stretch = (t, moment, span) => smooth(1 - Math.abs(t - moment) / span);
/** Progress through the voiced part of a recording, so mouth shapes wait during pauses. */
export function voicedProgress(voice, index) {
  if (!voice?.length) return 1;
  let prefix = voicedPrefixes.get(voice);
  if (!prefix) {
    prefix = new Uint32Array(voice.length + 1);
    for (let i = 0; i < voice.length; i++) prefix[i + 1] = prefix[i] + (voice[i] > 0.04 ? 1 : 0);
    voicedPrefixes.set(voice, prefix);
  }
  const total = prefix[voice.length];
  if (!total) return 1;
  const end = Math.max(0, Math.min(voice.length, Math.floor(index)));
  return prefix[end] / total;
}

/** How strongly a held action applies: eases in and out. */
const weight = (a, t) => { const e = Math.min(0.25, a.duration / 3); return smooth((t - a.at) / e) * smooth((a.at + a.duration - t) / e); };
function seedOf(id) { let h = 7; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
function blinkAt(t, seed) {
  const period = 3, i = Math.floor(t / period), r = ((seed + i * 2654435761) >>> 0) / 4294967296;
  const u = (t - i * period - r * 2.6) / 0.18;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
}
function sampleRootTrack(ch, t) {
  const initial = { x: ch.x, y: 0, yaw: ch.yaw ?? 0, tilt: 0 };
  return sampleKeys(tracksOf(ch).root, t, initial,
    (key, previous) => ({ ...previous, ...Object.fromEntries(["x", "y", "yaw", "tilt"].filter((field) => key[field] !== undefined).map((field) => [field, key[field]])) }),
    mixNumbers);
}
function samplePoseTrack(ch, t, initial) {
  return sampleKeys(tracksOf(ch).pose, t, initial,
    (key) => poseAngles(key.value),
    (a, b, k) => Object.fromEntries(["armL", "armR"].map((side) => [side, a[side].map((v, i) => v + (b[side][i] - v) * k)])));
}
function sampleFaceTrack(ch, t, initial) {
  return sampleKeys(tracksOf(ch).face, t, initial,
    (key) => expression(key.value),
    (a, b, k) => blend(a, b, k));
}
function sampleLookTrack(ch, t, initial) {
  return sampleKeys(tracksOf(ch).look, t, initial,
    (key, previous) => ({ x: key.x ?? previous.x, y: key.y ?? previous.y }),
    mixNumbers);
}
function sampleHeadTrack(ch, t, initial) {
  return sampleKeys(tracksOf(ch).head, t, initial,
    (key, previous) => ({ yaw: key.yaw ?? previous.yaw, tilt: key.tilt ?? previous.tilt }),
    mixNumbers);
}

/** Build a phase-to-time/root map for every declarative walk segment. */
function walkSegmentsFor(ch, actions) {
  let x = ch.x, phase = 0;
  const segments = [];
  for (const action of actions) {
    if (action.type !== "walk" && !(["navigate", "approach"].includes(action.type) && action._route?.length)) continue;
    const from = action._route?.[0]?.x ?? x;
    const to = action._route?.at(-1)?.x ?? action.to;
    const dir = Math.sign(to - from) || 1;
    const gait = GAITS[action.style ?? "walk"];
    const stride = Math.max(1, (action.stride ?? (ch.size ?? 60) * 0.55) * gait.stride);
    const distance = action._routeDistance ?? Math.abs(to - from);
    const cycles = Math.max(0.25, action.cadence ? action.cadence * action.duration : distance / stride * gait.cadence);
    const totalPhase = cycles * Math.PI * 2;
    segments.push({ action, from, to, phaseStart: phase, phaseEnd: phase + totalPhase, totalPhase, distance });
    phase += totalPhase;
    x = to;
  }
  return segments;
}
function segmentAtGaitPhase(segments, phase) {
  let previous = null;
  for (const segment of segments) {
    if (phase < segment.phaseStart) return previous;
    if (phase <= segment.phaseEnd) return segment;
    previous = segment;
  }
  return previous;
}
function rootXAtGaitPhase(ch, segments, phase) {
  const segment = segmentAtGaitPhase(segments, phase);
  if (!segment) return ch.x;
  const u = clamp((phase - segment.phaseStart) / segment.totalPhase);
  return segment.from + (segment.to - segment.from) * smooth(u);
}
function timeAtGaitPhase(segments, phase) {
  const segment = segmentAtGaitPhase(segments, phase);
  if (!segment) return segments[0]?.action.at ?? 0;
  return segment.action.at + clamp((phase - segment.phaseStart) / segment.totalPhase) * segment.action.duration;
}
/** Deterministic planted-foot offsets in character-forward space. */
function plantedFeet(motion, currentX, side, segments, rootTrackAt = null) {
  const { action, from, to, phase, phaseBase, totalPhase, cycleDistance, dir } = motion;
  const front = cycleDistance * 0.12;
  const offsets = {}, contacts = {};
  for (const [name, phaseOffset] of [["left", 0], ["right", Math.PI]]) {
    const p = phase + phaseOffset;
    const cycle = Math.floor(p / (Math.PI * 2));
    const local = p - cycle * Math.PI * 2;
    const contactPhase = cycle * Math.PI * 2 - phaseOffset;
    const contactSegment = segmentAtGaitPhase(segments, contactPhase);
    const contactFront = contactSegment
      ? (Math.abs(contactSegment.to - contactSegment.from) / (contactSegment.totalPhase / (Math.PI * 2))) * 0.12
      : front;
    const contactX = rootTrackAt
      ? rootTrackAt(timeAtGaitPhase(segments, contactPhase))
      : rootXAtGaitPhase({ x: 0 }, segments, contactPhase);
    contacts[name] = local <= Math.PI;
    if (contacts[name]) {
      // Keep the contact's original stride offset when gait style changes mid-stance.
      offsets[name] = (contactFront + (contactX - currentX) * dir) * (side ? 1 : dir);
    } else {
      // During swing, recover smoothly from the rear of the stride to the next contact.
      const releasePhase = contactPhase + Math.PI;
      const releaseSegment = segmentAtGaitPhase(segments, releasePhase);
      const releaseFront = releaseSegment
        ? (Math.abs(releaseSegment.to - releaseSegment.from) / (releaseSegment.totalPhase / (Math.PI * 2))) * 0.12
        : front;
      const releaseX = rootTrackAt
        ? rootTrackAt(timeAtGaitPhase(segments, releasePhase))
        : rootXAtGaitPhase({ x: 0 }, segments, releasePhase);
      const rear = releaseFront + (releaseX - currentX) * dir;
      const swing = smooth((local - Math.PI) / Math.PI);
      offsets[name] = (rear + (front - rear) * swing) * (side ? 1 : dir);
    }
  }
  return { offsets, contacts };
}

/** voices maps a say action to the envelope of its audio file. */
export function stateAt(ch, t, voices, environment) {
  const actions = actionsOf(ch);
  const walkSegments = walkSegmentsFor(ch, actions);
  const seed = seedOf(ch.id);
  let side = 0, sit = 0, chair = null, holding = null, carry = null, crouch = 0, air = 0, x = ch.x, yaw = ch.yaw ?? 0, lift = 0, step = null, speech = null, mouth = 0, lips = null, squash = 1, bodyTilt = 0;
  let reachLeft = null, reachRight = null, yOffset = 0, footPlant = null, footContact = null, gaitBounce = 0, walkMotion = null, walkPhaseBase = 0, headMotion = 0, reactionYaw = 0;
  const handGestures = { left: null, right: null };
  let face = sampleFaceTrack(ch, t, expression(ch.face ?? "neutral"));
  const base = samplePoseTrack(ch, t, poseAngles(ch.pose ?? "stand"));
  const look = sampleLookTrack(ch, t, { x: face.lookX, y: face.lookY });
  const head = sampleHeadTrack(ch, t, { yaw: 0, tilt: 0 });
  face = { ...face, lookX: look.x, lookY: look.y };
  let arms = { armL: [...base.armL], armR: [...base.armR] };
  for (const a of actions) {
    if (t < a.at) continue;
    const u = (t - a.at) / a.duration, active = u <= 1;
    if (a.type === "walk") {
      const from = x;
      x = from + (a.to - from) * smooth(u);
      if (a.to !== from) {
        const dir = Math.sign(a.to - from), gaitStyle = a.style ?? "walk", gait = GAITS[gaitStyle];
        const stride = Math.max(1, (a.stride ?? (ch.size ?? 60) * 0.55) * gait.stride);
        const cycles = Math.max(0.25, a.cadence ? a.cadence * a.duration : Math.abs(a.to - from) / stride * gait.cadence);
        const totalPhase = cycles * Math.PI * 2;
        if (active) {
          const w = weight(a, t), phase = walkPhaseBase + u * totalPhase;
          // Gait phase carries across consecutive walk actions, including walk-to-run changes.
          if (a.view !== "front" && w > 0.6) side = dir;
          if (a.view !== "front" && a.duration > 0.6) squash = 1 - 0.35 * Math.max(0, 1 - Math.abs(w - 0.6) / 0.35);
          yaw += (dir * LIMITS.yaw - yaw) * w;
          step = phase % (Math.PI * 2);
          walkMotion = { action: a, from, to: a.to, u, phase, phaseBase: walkPhaseBase, totalPhase, cycles, cycleDistance: Math.abs(a.to - from) / cycles, dir, gaitStyle, gait };
          gaitBounce = Math.abs(Math.cos(step)) * (ch.size ?? 60) * 0.07 * gait.lift * w;
          lift += gaitBounce;
          arms.armL[0] += Math.sin(step) * 16 * w;
          arms.armR[0] -= Math.sin(step) * 16 * w;
          if (u >= 1) walkPhaseBase += totalPhase;
        } else {
          walkPhaseBase += totalPhase;
        }
      }
    } else if (a.type === "navigate" || a.type === "approach") {
      if (!a._route?.length) continue;
      let route = a._route;
      if (environment?.obstacles?.some((obstacle) => obstacle.moves?.length) && a._from && a._destination) {
        try {
          route = planPath(a._from, a._destination, obstaclesAt(environment.obstacles, Math.max(0, t)), { clearance: (ch.size ?? 60) * 0.28 }).points;
        } catch {
          // A temporary blockage preserves the last valid compiled route rather than producing NaN.
          route = a._route;
        }
      }
      const from = route[0], to = route.at(-1), previousX = x;
      const position = samplePath(route, smooth(u));
      x = position.x;
      yOffset = position.y - (a._baseY ?? (ch.y ?? 0));
      const distance = a._routeDistance ?? pathDistance(route);
      const dir = Math.sign(to.x - from.x) || 1, gaitStyle = a.style ?? "walk", gait = GAITS[gaitStyle];
      const stride = Math.max(1, (a.stride ?? (ch.size ?? 60) * 0.55) * gait.stride);
      const cycles = Math.max(0.25, a.cadence ? a.cadence * a.duration : distance / stride * gait.cadence);
      const totalPhase = cycles * Math.PI * 2;
      if (active && distance > 0.5) {
        const w = weight(a, t), phase = walkPhaseBase + u * totalPhase;
        side = a.view === "front" ? 0 : dir;
        if (a.view !== "front" && a.duration > 0.6) squash = 1 - 0.35 * Math.max(0, 1 - Math.abs(w - 0.6) / 0.35);
        yaw += (dir * LIMITS.yaw - yaw) * w;
        step = phase % (Math.PI * 2);
        walkMotion = { action: a, from: from.x, to: to.x, u, phase, phaseBase: walkPhaseBase, totalPhase, cycles, cycleDistance: distance / cycles, dir, gaitStyle, gait };
        gaitBounce = Math.abs(Math.cos(step)) * (ch.size ?? 60) * 0.07 * gait.lift * w;
        lift += gaitBounce;
        arms.armL[0] += Math.sin(step) * 16 * w;
        arms.armR[0] -= Math.sin(step) * 16 * w;
        if (u >= 1) walkPhaseBase += totalPhase;
      } else if (!active) {
        walkPhaseBase += totalPhase;
      }
      if (Math.abs(x - previousX) > 0.5 && a.view !== "front") side = dir;
    } else if (a.type === "follow") {
      // Once a follow window ends, keep its final target-relative position as
      // the character's base state. During the window statesAt applies live tracking.
      if (t >= a.at + a.duration && a._followTo) {
        x = a._followTo.x;
        yOffset = a._followTo.y - (a._followBaseY ?? (ch.y ?? 0));
      }
    } else if (a.type === "reach") {
      const w = weight(a, t);
      if (w > 0) {
        const value = { x: a.x, y: a.y, weight: w, bend: a.bend ?? 1 };
        if (a.hand === "left") reachLeft = value; else reachRight = value;
      }
    } else if (a.type === "react") {
      if (!active) continue;
      const v = clamp(u), envelope = smooth(v / 0.12) * smooth((1 - v) / 0.3);
      const damped = Math.exp(-v * 5.5) * Math.sin(v * Math.PI * 6);
      if (a.kind === "anticipate") {
        const pulse = Math.sin(Math.PI * clamp(v / 0.42)) * smooth((1 - v) / 0.58);
        crouch = Math.max(crouch, 0.22 * pulse);
        yOffset -= (ch.size ?? 60) * 0.035 * pulse;
        headMotion -= 6 * pulse;
        arms.armL[0] += 9 * pulse; arms.armR[0] += 9 * pulse;
      } else if (a.kind === "recoil") {
        headMotion -= 10 * damped;
        reactionYaw += 5 * damped;
        arms.armL[0] -= 13 * envelope; arms.armR[0] -= 13 * envelope;
        squash = Math.min(squash, 1 - 0.055 * Math.exp(-v * 8));
        air += (ch.size ?? 60) * 0.035 * Math.max(0, damped);
      } else if (a.kind === "nod") {
        headMotion += 8 * Math.sin(v * Math.PI * 4) * envelope;
      } else if (a.kind === "shake") {
        reactionYaw += 11 * Math.sin(v * Math.PI * 6) * envelope;
      } else if (a.kind === "settle") {
        headMotion += 5 * damped;
        yOffset += (ch.size ?? 60) * 0.018 * damped;
        arms.armL[0] += 2.5 * damped; arms.armR[0] -= 2.5 * damped;
      }
    } else if (a.type === "gesture") {
      if (active) {
        const gesture = { kind: a.gesture, weight: weight(a, t) };
        if (a.hand === "left" || a.hand === "both") handGestures.left = gesture;
        if (a.hand === "right" || a.hand === "both") handGestures.right = gesture;
      }
    } else if (a.type === "interact") {
      if (!active) continue;
      const v = clamp(u), envelope = smooth(v / 0.18) * smooth((1 - v) / 0.34);
      if (a.kind === "push" && (a.target !== undefined)) {
        // A forward lean and open palms make prop-pushing legible before contact.
        bodyTilt -= 5.5 * envelope;
        arms.armL[0] += 8 * envelope; arms.armR[0] += 8 * envelope;
      } else if (a.kind === "kick") {
        bodyTilt += 8 * envelope;
        arms.armL[0] -= 4 * envelope; arms.armR[0] -= 4 * envelope;
        crouch = Math.max(crouch, 0.12 * envelope);
      }
    } else if (a.type === "crouch") {
      if (active) crouch = Math.max(crouch, clamp(a.amount ?? 0.82) * weight(a, t));
    } else if (a.type === "fall") {
      const progress = smooth(clamp(u)), direction = a.direction ?? 1;
      bodyTilt = direction * 76 * progress;
      if (active) {
        const impact = Math.sin(Math.PI * clamp(u));
        air += (ch.size ?? 60) * 0.055 * impact;
        crouch = Math.max(crouch, 0.16 * (1 - progress));
        handGestures.left = { kind: "open", weight: impact };
        handGestures.right = { kind: "open", weight: impact };
        arms.armL[0] += 12 * impact; arms.armR[0] += 12 * impact;
      }
    } else if (a.type === "recover") {
      const progress = smooth(clamp(u));
      bodyTilt *= 1 - progress;
      if (active) {
        crouch = Math.max(crouch, 0.2 * Math.sin(Math.PI * progress));
        arms.armL[0] += 7 * (1 - progress); arms.armR[0] += 7 * (1 - progress);
      }
    } else if (a.type === "hold") {
      // once picked up, an item stays in the hand until it is put down
      carry = a;
      if (t >= a.at + reachTime(a)) holding = a.prop;
    } else if (a.type === "throw") {
      if (t < throwReleaseTime(a)) {
        if (carry?.prop === a.prop) holding = a.prop;
      } else {
        holding = null;
        carry = null;
      }
    } else if (a.type === "catch") {
      if (t >= a.at) {
        holding = a.prop;
        carry = a;
      }
    } else if (a.type === "put") {
      if (t >= releaseTime(a)) { holding = null; carry = null; }
    } else if (a.type === "turn") {
      yaw += (a.yaw - yaw) * smooth(u); // a turn stays until the next one
    } else if (!active) {
      continue;
    } else if (a.type === "face") {
      face = blend(face, expression(a.face), weight(a, t));
    } else if (a.type === "pose") {
      const to = poseAngles(a.pose), w = weight(a, t);
      for (const side of ["armL", "armR"]) arms[side] = arms[side].map((v, i) => v + (to[side][i] - v) * w);
      if (a.pose === "wave") arms.armR[1] += Math.sin((t - a.at) * Math.PI * 4) * 22 * w;
      if (a.pose === "clap") for (const side of ["armL", "armR"]) arms[side][1] -= Math.abs(Math.sin((t - a.at) * Math.PI * 3)) * 28 * w;
    } else if (a.type === "jump") {
      // crouch, fly, land
      const k = clamp((u - 0.18) / 0.64), rise = Math.sin(k * Math.PI) * (ch.size ?? 60) * 0.9;
      lift += rise; air += rise;
      crouch = u < 0.18 ? Math.sin(clamp(u / 0.18) * Math.PI) : u > 0.82 ? Math.sin(clamp((u - 0.82) / 0.18) * Math.PI) : 0;
    } else if (a.type === "sit") {
      sit = weight(a, t);
      chair = a.on;
    } else if (a.type === "say") {
      const voice = voices?.get(a);
      // a recording sets how loud the mouth is; the words set its shape
      const shape = visemeAt(a.text, (t - a.at) / a.duration);
      mouth = shape.open;
      lips = shape.wide;
      if (voice) {
        const i = Math.floor((t - a.at) * 100), timed = visemeAt(a.text, voicedProgress(voice, i));
        mouth = (voice[i] ?? 0) * (0.5 + timed.open * 0.7);
        lips = timed.wide;
      }
      speech = a.text;
    }
  }
  if (carry) {
    const w = smooth((t - carry.at) / 0.25);
    const put = actions.find((a) => a.type === "put" && a.at >= carry.at);
    const k = w * (put ? 1 - smooth((t - releaseTime(put)) / 0.25) : 1);
    // with the right hand busy, gestures such as wave or point move to the left arm
    const moved = (key) => Math.max(...arms[key].map((v, i) => Math.abs(v - base[key][i])));
    if (moved("armR") > 20 && moved("armL") < 18) arms.armL = arms.armL.map((v, i) => v + (arms.armR[i] - v) * k);
    arms.armR = arms.armR.map((v, i) => v + ([35, 75][i] - v) * k);
  }
  // Props are carried in the right hand; authored gestures automatically use the free hand.
  if (carry && handGestures.right) {
    if (!handGestures.left) handGestures.left = handGestures.right;
    handGestures.right = null;
  }
  yaw += reactionYaw;
  // Declarative root tracks are an absolute transform layer over action-driven motion.
  const rootKeys = tracksOf(ch).root;
  const root = rootKeys.length ? sampleRootTrack(ch, t) : { x, y: 0, yaw, tilt: 0 };
  if (rootKeys.some((key) => key.x !== undefined)) x = root.x;
  if (rootKeys.some((key) => key.y !== undefined)) yOffset = root.y;
  if (rootKeys.some((key) => key.yaw !== undefined)) yaw = root.yaw;
  if (walkMotion) {
    const rootTrackDrivesX = rootKeys.some((key) => key.x !== undefined);
    const rootAt = rootTrackDrivesX ? (time) => sampleRootTrack(ch, time).x : null;
    const plants = plantedFeet(walkMotion, x, side, walkSegments, rootAt);
    footPlant = plants.offsets;
    footContact = plants.contacts;
  }
  const lids = blinkAt(t, seed);
  face = { ...face, wide: lips === null ? face.wide : face.wide * lips, open: face.open * (1 - lids), mouth: Math.max(speech === null ? face.mouth : face.mouth * 0.15, mouth) };
  const breath = Math.sin(t * Math.PI * 0.6 + (seed % 7));
  // Secondary motion follows travel velocity/acceleration instead of being a static loop.
  let velocity = 0, acceleration = 0, hairLag = 0, headLag = 0;
  if (walkMotion) {
    const { action, from, to, u, gait } = walkMotion, size = ch.size ?? 60;
    velocity = (to - from) * 6 * u * (1 - u) / action.duration;
    acceleration = (to - from) * 6 * (1 - 2 * u) / (action.duration * action.duration);
    const v = clamp(velocity / (size * 2), -1, 1), acc = clamp(acceleration / (size * 5), -1, 1);
    hairLag = v * 0.38 - acc * 0.2;
    headLag = -v * 2.8 - acc * 1.1;
    for (const [key, sign] of [["armL", 1], ["armR", -1]]) arms[key][1] += acc * sign * 3.5;
  }
  // Small idle motion so nobody stands frozen.
  if (step === null) for (const [key, sign] of [["armL", 1], ["armR", -1]]) arms[key][0] += breath * sign * 1.5;
  const secondary = secondaryMotionAt(ch, t, walkMotion?.phase ?? null, actions);
  arms.armL[1] += secondary.arms;
  arms.armR[1] -= secondary.arms;
  const sway = Math.sin(t * 2.2 + (seed % 5)) * (step === null ? 0.25 : 0.72) + hairLag + secondary.hair;
  return { crouch, air, squash, side, sit, chair, holding, x, yOffset, yaw, headYaw: head.yaw, headTilt: head.tilt + secondary.head, bodyTilt: bodyTilt + secondary.body, handGestures, lift, step, footPlant, footContact, gaitBounce, gaitStyle: walkMotion?.gaitStyle ?? null, gaitPhase: walkMotion?.phase ?? null, gaitCycles: walkMotion?.cycles ?? null, arms, face, speech, reachLeft, reachRight, tilt: root.tilt + breath * 0.8 + headLag + headMotion, breath, sway, clothSway: secondary.cloth, secondary };
}

const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function wrap(text, max = 28) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last && (last + " " + word).length > max) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}
function bubble(text, x, bottom, width, height, placed) {
  const k = Math.min(width, height) / 720, lines = wrap(text);
  const w = Math.min(width - 20 * k, Math.max(...lines.map((l) => [...l].length)) * 16 * k + 44 * k), h = (lines.length * 38 + 24) * k;
  const cx = clamp(x, w / 2 + 10 * k, width - w / 2 - 10 * k);
  let top = Math.max(10 * k, bottom - h);
  // two people talking at once: stack the later bubble above, or below if there is no room
  for (const box of placed) {
    if (Math.abs(cx - box.cx) < (w + box.w) / 2 && top < box.top + box.h && top + h > box.top) {
      const above = box.top - h - 12 * k;
      top = above >= 10 * k ? above : box.top + box.h + 12 * k;
    }
  }
  placed.push({ cx, w, h, top });
  return path(`M ${n(cx - 14 * k)} ${n(top + h - 2)} L ${n(x)} ${n(top + h + 22 * k)} L ${n(cx + 14 * k)} ${n(top + h - 2)} Z`, "#ffffff", INK, 3 * k) +
    `<rect x="${n(cx - w / 2)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" rx="${n(20 * k)}" fill="#ffffff" stroke="${INK}" stroke-width="${n(3 * k)}"/>` +
    lines.map((l, i) => `<text x="${n(cx)}" y="${n(top + (40 + i * 38) * k)}" font-family="${FONT_STACK}" font-size="${n(28 * k)}" text-anchor="middle" fill="${INK}">${escape(l)}</text>`).join("");
}
/** Camera centre and zoom at time t. Each move starts where the last one ended. */
export function cameraAt(scene, t) {
  let cam = { x: scene.width / 2, y: scene.height / 2, zoom: 1 };
  for (const m of cameraMovesOf(scene)) {
    if (t < m.at) break;
    const u = smooth((t - m.at) / m.duration);
    cam = Object.fromEntries(Object.entries(cam).map(([k, v]) => [k, v + ((m[k] ?? v) - v) * u]));
  }
  return cam;
}
/** Analytic ballistic trajectory: the same timestamp always produces the same pose. */
function thrownPropAt(scene, prop, owner, action, time) {
  const release = throwReleaseTime(action), size = prop.size ?? 60;
  const actorX = stateAt(owner, release).x;
  const direction = Math.sign(action.to - actorX) || 1;
  const startX = actorX + direction * (owner.size ?? 60) * 0.55;
  const floor = scene.height * 0.82 + size * 0.4;
  const startY = floor - size * 1.15;
  const flight = action.flightTime ?? Math.max(0.6, Math.min(1.5, action.duration * 1.1));
  const elapsed = Math.max(0, time - release), u = clamp(elapsed / flight);
  const height = action.height ?? size * 0.9;
  const x = startX + (action.to - startX) * u;
  const y = startY + (floor - startY) * u - 4 * height * u * (1 - u);
  if (elapsed <= flight) return { x, y };
  if (prop.type !== "ball") return { x: action.to, y: floor };
  const physics = propPhysics(prop), after = elapsed - flight;
  const tau = 0.22 + (1 - physics.friction) * 1.15;
  const speed = ((action.to - startX) / flight) * physics.restitution;
  const bounceDuration = 0.42;
  const bounce = after < bounceDuration
    ? size * 0.2 * physics.restitution * Math.sin(Math.PI * after / bounceDuration) * Math.exp(-after / 0.32)
    : 0;
  return { x: action.to + speed * tau * (1 - Math.exp(-after / tau)), y: floor - bounce };
}
/** Where a prop stands at time t. */
export function propAt(scene, prop, t) {
  const floor = scene.height * 0.82 + (prop.size ?? 60) * 0.4;
  const base = prop.on === undefined ? null : scene.props.find((p) => p.id === prop.on);
  let x = prop.x ?? base.x, y = prop.y ?? (base ? propAt(scene, base, t).y - TOP[base.type] * (base.size ?? 60) : floor);
  const puts = [];
  for (const ch of scene.characters ?? []) {
    let item = null;
    for (const a of actionsOf(ch)) {
      if (a.type === "hold" || a.type === "catch") item = a.prop;
      else if (a.type === "throw" && item === prop.id && throwReleaseTime(a) <= t) item = null;
      else if (a.type === "put" && item === prop.id) { puts.push({ a, ch }); item = null; }
      else if (a.type === "put") item = null;
    }
  }
  const events = [...propMovesOf(prop).map((m) => ({ at: m.at, m })), ...puts.map(({ a, ch }) => ({ at: releaseTime(a), a, ch }))].sort((p, q) => p.at - q.at);
  for (const { at, m, a, ch } of events) {
    if (t < at) break;
    if (a) {
      const target = a.on === undefined ? null : scene.props.find((p) => p.id === a.on);
      if (target) {
        const to = propAt(scene, target, at);
        x = a.x ?? to.x; y = to.y - TOP[target.type] * (target.size ?? 60);
      } else {
        x = a.x ?? stateAt(ch, at).x + (ch.size ?? 60);
        y = floor;
      }
      continue;
    }
    const u = clamp((t - m.at) / m.duration);
    x += (m.x - x) * u;
    y += ((m.y ?? y) - y) * u - (u < 1 ? Math.sin(u * Math.PI) * (m.arc ?? 0) : 0);
  }
  // Shared carrying is a deterministic two-person constraint. Both characters
  // advance by the same root displacement so their spacing remains coherent.
  for (const owner of scene.characters ?? []) for (const action of actionsOf(owner)) {
    if (action.type !== "team-carry" || action.prop !== prop.id || t < action.at) continue;
    const partner = scene.characters.find((character) => character.id === action.target);
    if (!partner) continue;
    const actorStart = stateAt(owner, action.at).x, partnerStart = stateAt(partner, action.at).x;
    const progress = smooth(clamp((t - action.at) / action.duration));
    const shift = (action.to - actorStart) * progress;
    const inHands = t <= action.at + action.duration;
    return { x: (actorStart + partnerStart) / 2 + shift, y: inHands ? floor - (prop.size ?? 60) * 0.82 : floor };
  }
  // A thrown prop follows an analytic arc; a catch freezes it at the receiver.
  const throws = (scene.characters ?? []).flatMap((owner) => actionsOf(owner)
    .filter((action) => action.type === "throw" && action.prop === prop.id && throwReleaseTime(action) <= t)
    .map((action) => ({ owner, action, release: throwReleaseTime(action) })))
    .sort((a, b) => a.release - b.release);
  const latestThrow = throws.at(-1);
  if (latestThrow) {
    const nextEarlierThrow = throws.at(-2);
    const catches = (scene.characters ?? []).flatMap((receiver) => actionsOf(receiver)
      .filter((action) => action.type === "catch" && action.prop === prop.id && action.at >= latestThrow.release && action.at <= t)
      .map((action) => ({ receiver, action })))
      .filter(({ action }) => !nextEarlierThrow || action.at > nextEarlierThrow.release)
      .sort((a, b) => a.action.at - b.action.at);
    if (catches.length) {
      const caughtAt = catches[0].action.at;
      const laterPut = puts.filter(({ a }) => releaseTime(a) >= caughtAt && releaseTime(a) <= t).sort((a, b) => releaseTime(a.a) - releaseTime(b.a)).at(-1);
      if (laterPut) {
        const target = laterPut.a.on === undefined ? null : scene.props.find((item) => item.id === laterPut.a.on);
        if (target) {
          const at = propAt(scene, target, releaseTime(laterPut.a));
          return { x: laterPut.a.x ?? at.x, y: at.y - TOP[target.type] * (target.size ?? 60) };
        }
        return { x: laterPut.a.x ?? stateAt(laterPut.ch, releaseTime(laterPut.a)).x + (laterPut.ch.size ?? 60), y: floor };
      }
      return thrownPropAt(scene, prop, latestThrow.owner, latestThrow.action, caughtAt);
    }
    return thrownPropAt(scene, prop, latestThrow.owner, latestThrow.action, t);
  }
  // Contact impulses are evaluated analytically so prop trajectories are seek-safe.
  for (const ch of scene.characters ?? []) for (const action of actionsOf(ch)) {
    if (action.type !== "interact" || action.target !== prop.id || !["push", "pull", "kick"].includes(action.kind)) continue;
    const impactAt = action.at + action.duration * 0.22;
    if (t < impactAt) continue;
    const elapsed = t - impactAt;
    if (elapsed > 3.5) continue;
    const actorX = stateAt(ch, impactAt).x;
    const direction = (action.direction ?? (Math.sign((prop.x ?? x) - actorX) || 1)) * (action.kind === "pull" ? -1 : 1);
    const impulse = action.strength ?? (action.kind === "kick" ? 1.25 : 0.65);
    const physics = propPhysics(prop), defaults = DEFAULT_PROP_PHYSICS[prop.type] ?? DEFAULT_PROP_PHYSICS.box;
    const tauBase = action.kind === "kick" ? 0.62 : 0.82;
    const tau = tauBase * (1 + (physics.friction - defaults.friction) * 0.6);
    const z = elapsed / tau;
    const massScale = Math.sqrt(defaults.mass / physics.mass);
    const distance = (prop.size ?? 60) * (action.kind === "kick" ? 2.8 : 1.15) * impulse * massScale;
    x += direction * distance * (1 - Math.exp(-z));
    if (prop.type === "ball" && action.kind === "kick" && elapsed < 1.25) {
      y -= (prop.size ?? 60) * 0.72 * Math.sin(Math.PI * clamp(elapsed / 1.25)) * impulse;
    }
  }
  return { x, y };
}
/** A smooth contact envelope with a short anticipation and release. */
function contactWeight(action, time) {
  const u = (time - action.at) / action.duration;
  return smooth(clamp(u / 0.22)) * smooth(clamp((1 - u) / 0.28));
}

/** Deterministic soft-body separation for characters sharing the same depth lane. */
function resolveCharacterContacts(scene, states) {
  const contacts = states.map(() => []);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < states.length; i++) for (let j = i + 1; j < states.length; j++) {
      const a = states[i], b = states[j], ca = scene.characters[i], cb = scene.characters[j];
      if (a.teamCarry?.prop && a.teamCarry.prop === b.teamCarry?.prop) continue;
      const sizeA = ca.size ?? 60, sizeB = cb.size ?? 60;
      const depthA = ca.y ?? scene.height * 0.82 + sizeA * 0.4;
      const depthB = cb.y ?? scene.height * 0.82 + sizeB * 0.4;
      if (Math.abs(depthA - depthB) > (sizeA + sizeB) * 0.48 || a.air > sizeA * 0.25 || b.air > sizeB * 0.25) continue;
      const minimum = (sizeA + sizeB) * 1.0;
      const delta = b.x - a.x, distance = Math.abs(delta);
      if (distance >= minimum) continue;
      const direction = delta === 0 ? (i < j ? 1 : -1) : Math.sign(delta);
      const overlap = minimum - distance;
      const correction = overlap * 0.5;
      a.x -= direction * correction;
      b.x += direction * correction;
      contacts[i].push({ other: cb.id, direction, amount: overlap / Math.max(1, sizeA) });
      contacts[j].push({ other: ca.id, direction: -direction, amount: overlap / Math.max(1, sizeB) });
    }
  }
  states.forEach((state, index) => {
    if (!contacts[index].length) return;
    const strongest = contacts[index].reduce((best, item) => item.amount > best.amount ? item : best, contacts[index][0]);
    const amount = clamp(strongest.amount, 0, 0.5);
    state.contact = { other: strongest.other, amount, direction: strongest.direction };
    state.bodyTilt += -strongest.direction * amount * 5;
    state.squash = Math.min(state.squash, 1 - amount * 0.035);
  });
}

/** Apply declarative character/prop interactions after individual character evaluation. */
function resolveInteractions(scene, states, time) {
  const indexOf = new Map(scene.characters.map((ch, i) => [ch.id, i]));
  scene.characters.forEach((ch, i) => {
    for (const action of actionsOf(ch)) {
      if (action.type !== "interact" || time < action.at || time > action.at + action.duration) continue;
      const w = contactWeight(action, time);
      if (w <= 0) continue;
      const actor = states[i], targetIndex = indexOf.get(action.target);
      if (targetIndex !== undefined) {
        const target = states[targetIndex], targetChar = scene.characters[targetIndex];
        const direction = Math.sign(target.x - actor.x) || 1;
        if (action.kind === "handshake" || action.kind === "high-five") {
          const actorHand = action.hand ?? (direction > 0 ? "right" : "left");
          const targetHand = direction > 0 ? "left" : "right";
          const heightFactor = action.kind === "high-five" ? 3.05 : 2.25;
          const midpointX = (actor.x + target.x) / 2;
          const floorY = ((scene.characters[i].y ?? scene.height * 0.82 + (ch.size ?? 60) * 0.4) + (targetChar.y ?? scene.height * 0.82 + (targetChar.size ?? 60) * 0.4)) / 2;
          const midpointY = floorY - ((ch.size ?? 60) + (targetChar.size ?? 60)) * heightFactor / 2;
          const targetPoint = { x: midpointX, y: midpointY, weight: w, bend: 1 };
          actor[actorHand === "left" ? "reachLeft" : "reachRight"] = targetPoint;
          target[targetHand === "left" ? "reachLeft" : "reachRight"] = targetPoint;
          const gesture = { kind: action.kind === "high-five" ? "open" : "fist", weight: w };
          actor.handGestures[actorHand] = gesture;
          target.handGestures[targetHand] = gesture;
          actor.interaction = { kind: action.kind, target: targetChar.id, weight: w };
          target.interaction = { kind: action.kind, target: ch.id, weight: w };
        } else if (["push", "pull", "bump"].includes(action.kind)) {
          const strength = action.strength ?? (action.kind === "bump" ? 0.45 : 0.8);
          const impulse = (targetChar.size ?? 60) * strength * 0.22 * w;
          const responseDirection = action.kind === "pull" ? -direction : direction;
          target.x += responseDirection * impulse;
          actor.x -= responseDirection * impulse * 0.16;
          target.bodyTilt += -responseDirection * strength * 12 * w;
          target.squash = Math.min(target.squash, 1 - 0.08 * w * strength);
          target.handGestures.left = { kind: "open", weight: w };
          target.handGestures.right = { kind: "open", weight: w };
          for (const state of [actor, target]) {
            state.grounded = true;
            state.footContact = { left: true, right: true };
            state.footPlant ??= { left: -(state.size ?? 60) * 0.16, right: (state.size ?? 60) * 0.16 };
          }
          target.interaction = { kind: action.kind, target: ch.id, weight: w, impulse };
          actor.interaction = { kind: action.kind, target: targetChar.id, weight: w };
        }
      } else {
        const prop = scene.props.find((item) => item.id === action.target);
        if (!prop) continue;
        const propState = propAt(scene, prop, time);
        const direction = action.direction ?? (Math.sign(propState.x - actor.x) || 1);
        const size = ch.size ?? 60;
        if (action.kind === "push" || action.kind === "pull") {
          const hand = action.hand ?? (direction > 0 ? "right" : "left");
          const point = { x: propState.x, y: propState.y - (prop.size ?? size) * 0.45, weight: w, bend: 1 };
          actor[hand === "left" ? "reachLeft" : "reachRight"] = point;
          actor.handGestures[hand] = { kind: action.kind === "pull" ? "fist" : "open", weight: w };
          actor.bodyTilt += (action.kind === "pull" ? -1 : 1) * direction * 4.5 * w;
          actor.grounded = true;
          actor.footContact = { left: true, right: true };
          actor.footPlant ??= { left: -size * 0.16, right: size * 0.16 };
        } else if (action.kind === "kick") {
          actor.bodyTilt += direction * 7 * w;
          actor.crouch = Math.max(actor.crouch, 0.13 * w);
        }
        actor.interaction = { kind: action.kind, target: prop.id, weight: w };
      }
    }
  });
}

/** Resolve one authored team-carry action onto both participants. */
function resolveTeamCarries(scene, states, time) {
  const indexOf = new Map(scene.characters.map((ch, i) => [ch.id, i]));
  scene.characters.forEach((ch, i) => {
    for (const action of actionsOf(ch)) {
      if (action.type !== "team-carry" || time < action.at) continue;
      const partnerIndex = indexOf.get(action.target);
      const prop = scene.props.find((item) => item.id === action.prop);
      if (partnerIndex === undefined || !prop) continue;
      const partner = scene.characters[partnerIndex], leaderStart = stateAt(ch, action.at).x;
      const partnerStart = stateAt(partner, action.at).x;
      const progress = smooth(clamp((time - action.at) / action.duration));
      const shift = (action.to - leaderStart) * progress;
      const leftOfProp = states[i].x <= states[partnerIndex].x;
      const leaderHand = leftOfProp ? "right" : "left", partnerHand = leftOfProp ? "left" : "right";
      const propState = propAt(scene, prop, time), active = time <= action.at + action.duration;
      for (const [stateIndex, hand, other] of [[i, leaderHand, partner], [partnerIndex, partnerHand, ch]]) {
        const state = states[stateIndex], size = scene.characters[stateIndex].size ?? 60;
        const ownStart = stateIndex === i ? leaderStart : partnerStart;
        state.x = ownStart + shift;
        state.teamCarry = { prop: prop.id, partner: other.id, weight: active ? 1 : 0, progress };
        if (active) {
          state[hand === "left" ? "reachLeft" : "reachRight"] = {
            x: propState.x, y: propState.y - (prop.size ?? size) * 0.15, weight: 1, bend: 1,
          };
          state.handGestures[hand] = { kind: "fist", weight: 1 };
          state.bodyTilt -= Math.sign(action.to - leaderStart) * 2.5;
          state.grounded = true;
          state.footContact = { left: true, right: true };
          state.footPlant ??= { left: -size * 0.16, right: size * 0.16 };
        }
      }
    }
  });
}

/** Estimate support margin from stance, body lean and carried load. */
function resolveBalance(scene, states) {
  states.forEach((state, index) => {
    const ch = scene.characters[index], size = ch.size ?? 60;
    const heldProp = scene.props.find((prop) => prop.id === state.holding);
    const heldMass = heldProp ? propPhysics(heldProp).mass : 0;
    const sharedMass = state.teamCarry?.weight ? propPhysics(scene.props.find((prop) => prop.id === state.teamCarry.prop)).mass / 2 : 0;
    const load = heldMass + sharedMass;
    const stance = state.sit > 0.5 ? 0.7 : state.crouch > 0.16 ? 0.64 : state.grounded || state.step !== null ? 0.55 : 0.43;
    const supportHalf = size * stance;
    const leanOffset = Math.sin((state.bodyTilt ?? 0) * Math.PI / 180) * size * 0.58;
    const loadOffset = size * 0.24 * (load / (load + 1.8));
    const centerOffset = leanOffset + loadOffset;
    const margin = supportHalf - Math.abs(centerOffset);
    const stable = margin >= -size * 0.04;
    const over = Math.max(0, -margin / size);
    if (!stable && state.sit < 0.5) {
      state.bodyTilt += -Math.sign(centerOffset) * Math.min(9, over * 18);
      state.squash = Math.min(state.squash, 1 - Math.min(0.08, over * 0.12));
    }
    state.balance = {
      centerOfMass: { x: state.x + centerOffset, y: scene.height * 0.82 - size * 2.1 },
      support: { left: state.x - supportHalf, right: state.x + supportHalf },
      margin,
      stable,
      load,
      recovery: clamp(1 - over * 2),
    };
  });
}

/** Every character's state, with what depends on the others: ownership, contact and interactions. */
export function statesAt(scene, t, voices) {
  const baseYFor = (ch) => ch.y ?? scene.height * 0.82 + (ch.size ?? 60) * 0.4;
  // Resolve target follow chains recursively. Every target is evaluated at the
  // requested timestamp (clamped to its follow window), not at playback time.
  const followStateAt = (index, time, visiting = new Set()) => {
    const ch = scene.characters[index];
    const state = stateAt(ch, time, voices, scene);
    const follow = actionsOf(ch).filter((action) => action.type === "follow" && time >= action.at).at(-1);
    if (!follow || visiting.has(index)) return state;
    const targetIndex = scene.characters.findIndex((candidate) => candidate.id === follow.target);
    if (targetIndex < 0) return state;
    const nextVisiting = new Set(visiting);
    nextVisiting.add(index);
    const targetTime = Math.min(time, follow.at + follow.duration);
    const targetState = followStateAt(targetIndex, targetTime, nextVisiting);
    const target = scene.characters[targetIndex];
    const fromState = follow._followFrom ?? stateAt(ch, follow.at, voices);
    const start = follow._followFrom ?? { x: fromState.x, y: baseYFor(ch) + fromState.yOffset };
    const side = follow._followSide ?? (start.x <= targetState.x ? -1 : 1);
    const gap = follow._followDistance ?? ((ch.size ?? 60) + (target.size ?? 60)) * 0.7;
    const destination = { x: targetState.x + side * gap, y: baseYFor(target) + targetState.yOffset };
    const progress = smooth(clamp((time - follow.at) / follow.duration));
    let position;
    try {
      const route = planPath(start, destination, obstaclesAt(scene.obstacles ?? [], time), { clearance: (ch.size ?? 60) * 0.28 });
      position = samplePath(route.points, progress);
    } catch {
      position = { x: start.x + (destination.x - start.x) * progress, y: start.y + (destination.y - start.y) * progress };
    }
    state.x = position.x;
    state.yOffset = position.y - baseYFor(ch);
    const previousProgress = Math.max(0, progress - 0.02);
    const previousX = start.x + (destination.x - start.x) * previousProgress;
    const dir = Math.sign(position.x - previousX) || side;
    if (time <= follow.at + follow.duration && progress > 0.01) {
      const style = follow.style ?? "walk", cadence = style === "run" ? 1.3 : style === "sneak" ? 0.65 : 1;
      const phase = (time - follow.at) * (follow.cadence ?? 1.15) * cadence * Math.PI * 2;
      state.step = phase % (Math.PI * 2);
      state.gaitPhase = phase;
      state.gaitStyle = style;
      state.side = dir;
      state.lift += Math.abs(Math.cos(phase)) * (ch.size ?? 60) * (style === "run" ? 0.1 : 0.055);
    }
    return state;
  };
  const states = scene.characters.map((_, index) => followStateAt(index, t));
  // an item taken by someone else leaves the first person's hand
  const grabbed = (i) => Math.max(...(scene.characters[i].actions ?? []).filter((a) => ["hold", "catch"].includes(a.type) && a.prop === states[i].holding && a.at <= t).map((a) => a.at));
  states.forEach((s, i) => {
    if (s.holding && states.some((o, j) => j !== i && o.holding === s.holding && (grabbed(j) > grabbed(i) || (grabbed(j) === grabbed(i) && j > i)))) s.holding = null;
  });
  resolveInteractions(scene, states, t);
  resolveTeamCarries(scene, states, t);
  resolveCharacterContacts(scene, states);
  resolveBalance(scene, states);
  // listeners turn their eyes and head toward whoever is speaking
  let speaker = null, started = -Infinity, ends = 0;
  scene.characters.forEach((ch) => {
    for (const a of actionsOf(ch)) if (a.type === "say" && t >= a.at && t <= a.at + a.duration && a.at > started) { speaker = ch; started = a.at; ends = a.at + a.duration; }
  });
  if (speaker) {
    const from = states[scene.characters.indexOf(speaker)].x, k = smooth((t - started) / 0.3) * smooth((ends - t) / 0.3);
    scene.characters.forEach((ch, i) => {
      const s = states[i], turns = (ch.actions ?? []).some((a) => a.type === "turn" && a.at <= t) || tracksOf(ch).root.some((key) => key.yaw !== undefined && key.at <= t);
      if (ch === speaker || s.speech !== null || s.step !== null || s.face.lookX !== 0) return;
      const dir = Math.sign(from - s.x);
      s.face = { ...s.face, lookX: dir * 0.8 * k };
      if (!turns) s.yaw += (dir * 18 - s.yaw) * k * 0.6;
    });
  }
  return states;
}
export function renderScene(scene, t, voices) {
  const groundY = scene.height * 0.82;
  const { width: W, height: H } = scene, cam = cameraAt(scene, t);
  // nearer layers move and scale more than far ones, which gives the depth
  const view = (depth) => {
    const zoom = 1 + (cam.zoom - 1) * depth;
    const cx = W / 2 + (cam.x - W / 2) * depth, cy = H / 2 + (cam.y - H / 2) * depth;
    return { zoom, tx: W / 2 - cx * zoom, ty: H / 2 - cy * zoom };
  };
  const layer = (depth, svg) => { const v = view(depth); return `<g transform="translate(${n(v.tx)} ${n(v.ty)}) scale(${n(v.zoom * 1000) / 1000})">${svg}</g>`; };
  const layers = backdrop(scene.set, W, H, groundY) ?? [{ depth: 1, svg: `<rect x="${-W}" y="${n(groundY)}" width="${W * 3}" height="${H * 2}" fill="${scene.ground}"/>` }];
  let out = layers.map((l) => layer(l.depth, l.svg)).join(""), cast = "", bubbles = "";
  const main = view(1);
  const props = scene.props ?? [], states = statesAt(scene, t, voices);
  const held = new Set(states.map((s) => s.holding));
  const isFront = (p) => p.front ?? (p.type === "table" || props.find((b) => b.id === p.on)?.type === "table");
  const propLayer = (front) => props.filter((p) => !held.has(p.id) && Boolean(isFront(p)) === front)
    .map((p) => { const at = propAt(scene, p, t); return `<g transform="translate(${n(at.x)} ${n(at.y)})">${drawProp(p.type, p.size ?? 60, p.color)}</g>`; }).join("");
  const obstacleSvg = obstaclesAt(scene.obstacles ?? [], t).filter((obstacle) => obstacle.visible).map((obstacle) =>
    `<g data-nav-obstacle="${escape(obstacle.id)}"><rect x="${n(obstacle.x)}" y="${n(obstacle.y)}" width="${n(obstacle.width)}" height="${n(obstacle.height)}" rx="${n(Math.min(12, obstacle.width * 0.08, obstacle.height * 0.08))}" fill="${obstacle.color ?? "#718096"}" stroke="#344054" stroke-width="3" opacity="0.86"/></g>`).join("");
  cast = obstacleSvg + propLayer(false);
  // Sort by evaluated floor depth so 2D navigation can cross depth lanes.
  const floorOf = (ch, index) => (ch.y ?? groundY + (ch.size ?? 60) * 0.4) + (states[index]?.yOffset ?? 0);
  const order = [...scene.characters.entries()].sort((a, b) => floorOf(a[1], a[0]) - floorOf(b[1], b[0]));
  const placed = [];
  for (const [index, ch] of order) {
    const s = states[index], size = ch.size ?? 60, y = floorOf(ch);
    const seatX = s.chair ? props.find((p) => p.id === s.chair).x : s.x;
    const x = s.x + (seatX - s.x) * s.sit;
    const item = props.find((p) => p.id === s.holding);
    const inHand = item ? (hx, hy) => `<g transform="translate(${n(hx + (item.size ?? size) * 0.12)} ${n(hy + (item.size ?? size) * 0.04)})">${drawProp(item.type, item.size ?? size, item.color)}</g>` : null;
    // the hand stretches to where an item is picked up or set down
    const reach = {
      left: s.reachLeft ? { ...s.reachLeft, x: s.reachLeft.x - x, y: s.reachLeft.y - (y + s.yOffset - s.lift) + footHeight(ch.spec, size) } : null,
      right: s.reachRight ? { ...s.reachRight, x: s.reachRight.x - x, y: s.reachRight.y - (y + s.yOffset - s.lift) + footHeight(ch.spec, size) } : null,
    };
    for (const a of actionsOf(ch)) {
      if (!["hold", "put", "throw", "catch"].includes(a.type)) continue;
      const moment = a.type === "hold" ? a.at + reachTime(a)
        : a.type === "throw" ? throwReleaseTime(a)
          : a.type === "catch" ? a.at : releaseTime(a);
      const span = a.type === "hold" ? reachTime(a) : 0.3;
      const w = stretch(t, moment, span);
      if (!(w > 0)) continue;
      const carried = a.type === "put"
        ? actionsOf(ch).filter((h) => ["hold", "catch"].includes(h.type) && h.at < a.at).at(-1)?.prop
        : a.prop;
      const target = props.find((p) => p.id === carried);
      if (!target) continue;
      const at = propAt(scene, target, a.type === "hold" ? a.at : moment);
      reach.right = { x: at.x - x, y: at.y - (target.size ?? size) * 0.25 - (y + s.yOffset - s.lift) + footHeight(ch.spec, size), weight: w };
    }
    cast += characterGroup(ch.spec ?? {}, { reach, footPlant: s.footPlant, footContact: s.footContact, footPlantLift: s.gaitBounce, crouch: s.crouch, air: s.air, squash: s.squash, side: s.side, sit: s.sit, held: inHand, handGestures: s.handGestures, x, y: y + s.yOffset - s.lift, size, yaw: s.yaw, headYaw: s.headYaw, headTilt: s.headTilt, bodyTilt: s.bodyTilt, tilt: s.tilt, pose: s.arms, face: s.face, step: s.step, sway: s.sway, clothSway: s.clothSway, id: ch.id });
    const tall = (ch.spec?.build === "tall" ? 5.6 : 4.3) * size;
    // bubbles stay in screen space so their text is always readable
    if (s.speech !== null) bubbles += bubble(s.speech, x * main.zoom + main.tx, (y + s.yOffset - s.lift - tall - size * 0.6) * main.zoom + main.ty, W, H, placed);
  }
  cast += propLayer(true);
  return svgDocument(W, H, out + layer(1, cast) + bubbles, scene.background);
}
