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
import { drawProp, PROPS, HOLDABLE, TOP } from "./props.js";
import { LIMITS, n, path, INK } from "./draw.js";

export const ACTIONS = ["walk", "say", "face", "pose", "turn", "jump", "sit", "hold"];
const FIELDS = { walk: ["to"], say: ["text"], face: ["face"], pose: ["pose"], turn: ["yaw"], jump: [], sit: ["on"], hold: ["prop"] };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (u) => { const k = clamp(u); return k * k * (3 - 2 * k); };
const num = (v) => typeof v === "number" && Number.isFinite(v);

export function createScene(input = {}) {
  const { width = 1280, height = 720, fps = 30, duration, background = "#cfe9ff", ground = "#9fd18b", set = "plain", camera = [], characters = [], props = [] } = input;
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
  const ids = new Set(), byId = new Map();
  if (!Array.isArray(props)) errors.push("props must be a list");
  for (const p of Array.isArray(props) ? props : []) {
    if (typeof p.id !== "string" || !/^[\w-]+$/.test(p.id) || byId.has(p.id)) errors.push("each prop needs a unique id");
    if (!PROPS.includes(p.type)) errors.push(`${p.id}: type must be one of ${PROPS.join(", ")}`);
    if (p.on === undefined && !num(p.x)) errors.push(`${p.id}: needs x, or "on" with a table or box id`);
    for (const k of ["x", "y", "size"]) if (p[k] !== undefined && !num(p[k])) errors.push(`${p.id}: ${k} must be a number`);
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
    if (!base || !["table", "box"].includes(base.type) || base.on !== undefined) errors.push(`${p.id}: "on" must name a table or box that stands on the floor`);
  }
  for (const ch of Array.isArray(characters) ? characters : []) {
    if (typeof ch.id !== "string" || !/^[\w-]+$/.test(ch.id) || ids.has(ch.id)) errors.push("each character needs a unique id (letters, digits, - or _)");
    ids.add(ch.id);
    if (!num(ch.x)) errors.push(`${ch.id}: x must be a number`);
    try { createCharacter(ch.spec ?? {}); } catch (e) { errors.push(`${ch.id}: ${e.message}`); }
    const busy = {};
    for (const a of [...(ch.actions ?? [])].sort((p, q) => p.at - q.at)) {
      const where = `${ch.id} ${a.type} at ${a.at}`;
      if (!ACTIONS.includes(a.type)) { errors.push(`${where}: type must be one of ${ACTIONS.join(", ")}`); continue; }
      if (!num(a.at) || a.at < 0 || !num(a.duration) || a.duration <= 0) errors.push(`${where}: needs at >= 0 and duration > 0`);
      for (const f of FIELDS[a.type]) if (a[f] === undefined) errors.push(`${where}: missing "${f}"`);
      if (a.type === "walk" && a.to !== undefined && !num(a.to)) errors.push(`${where}: "to" must be a number`);
      if (a.view !== undefined && !["side", "front"].includes(a.view)) errors.push(`${where}: "view" must be side or front`);
      if (a.type === "turn" && a.yaw !== undefined && !num(a.yaw)) errors.push(`${where}: "yaw" must be a number`);
      if (a.type === "say" && a.text !== undefined && typeof a.text !== "string") errors.push(`${where}: "text" must be a string`);
      if (a.audio !== undefined && (a.type !== "say" || typeof a.audio !== "string")) errors.push(`${where}: "audio" is a file name, only for say`);
      try { if (a.type === "face" && a.face) expression(a.face); if (a.type === "pose" && a.pose) poseAngles(a.pose); } catch (e) { errors.push(`${where}: ${e.message}`); }
      if (a.type === "sit" && a.on !== undefined && byId.get(a.on)?.type !== "chair") errors.push(`${where}: "on" must name a chair`);
      if (a.type === "hold" && a.prop !== undefined && !HOLDABLE.includes(byId.get(a.prop)?.type)) errors.push(`${where}: "prop" must name a ${HOLDABLE.join(", ")}`);
      if (a.at < (busy[a.type] ?? 0) - 1e-9) errors.push(`${where}: overlaps another ${a.type}`);
      busy[a.type] = a.at + a.duration;
    }
  }
  // a seated character has to be next to the chair: walk there first
  if (!errors.length) for (const ch of characters) for (const a of ch.actions ?? []) {
    if (a.type === "sit" && Math.abs(stateAt(ch, a.at).x - byId.get(a.on).x) > (ch.size ?? 60) * 1.5) errors.push(`${ch.id} sit at ${a.at}: too far from "${a.on}", walk to x=${byId.get(a.on).x} first`);
  }
  if (errors.length) throw new Error(`Invalid scene: ${errors.join("; ")}`);
  return { width, height, fps, duration, background, ground, set, camera, characters, props };
}

/** How strongly a held action applies: eases in and out. */
const weight = (a, t) => { const e = Math.min(0.25, a.duration / 3); return smooth((t - a.at) / e) * smooth((a.at + a.duration - t) / e); };
function seedOf(id) { let h = 7; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
function blinkAt(t, seed) {
  const period = 3, i = Math.floor(t / period), r = ((seed + i * 2654435761) >>> 0) / 4294967296;
  const u = (t - i * period - r * 2.6) / 0.18;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
}
/** voices maps a say action to the envelope of its audio file. */
export function stateAt(ch, t, voices) {
  const actions = [...(ch.actions ?? [])].sort((a, b) => a.at - b.at);
  const seed = seedOf(ch.id);
  let side = 0, sit = 0, chair = null, holding = null, x = ch.x, yaw = ch.yaw ?? 0, lift = 0, step = null, speech = null, mouth = 0, lips = null, squash = 1;
  let face = expression(ch.face ?? "neutral");
  const base = poseAngles(ch.pose ?? "stand");
  let arms = { armL: [...base.armL], armR: [...base.armR] };
  for (const a of actions) {
    if (t < a.at) continue;
    const u = (t - a.at) / a.duration, active = u <= 1;
    if (a.type === "walk") {
      const from = x;
      x = from + (a.to - from) * smooth(u);
      if (active && a.to !== from) {
        const w = weight(a, t);
        // the head turns first, then the body swaps to profile, and back again at the end
        if (a.view !== "front" && w > 0.6) side = Math.sign(a.to - from);
        // narrow for a moment around the swap so it reads as a turn, not a jump cut
        if (a.view !== "front" && a.duration > 0.6) squash = 1 - 0.35 * Math.max(0, 1 - Math.abs(w - 0.6) / 0.35);
        yaw += (Math.sign(a.to - from) * LIMITS.yaw - yaw) * w;
        step = Math.abs(x - from) / ((ch.size ?? 60) * 0.55) * Math.PI;
        arms.armL[0] += Math.sin(step) * 16 * w;
        arms.armR[0] -= Math.sin(step) * 16 * w;
        lift += Math.abs(Math.cos(step)) * (ch.size ?? 60) * 0.07 * w;
      }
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
      lift += Math.sin(clamp(u) * Math.PI) * (ch.size ?? 60) * 0.9;
    } else if (a.type === "sit") {
      sit = weight(a, t);
      chair = a.on;
    } else if (a.type === "hold") {
      holding = a.prop;
      const w = weight({ ...a, duration: Math.max(a.duration, 0.01) }, t);
      arms.armR = arms.armR.map((v, i) => v + ([35, 75][i] - v) * w);
    } else if (a.type === "say") {
      const voice = voices?.get(a);
      // a recording sets how loud the mouth is; the words set its shape
      const shape = visemeAt(a.text, (t - a.at) / a.duration);
      mouth = voice ? (voice[Math.floor((t - a.at) * 100)] ?? 0) * (0.5 + shape.open * 0.7) : shape.open;
      lips = shape.wide;
      speech = a.text;
    }
  }
  const lids = blinkAt(t, seed);
  face = { ...face, wide: lips === null ? face.wide : face.wide * lips, open: face.open * (1 - lids), mouth: Math.max(speech === null ? face.mouth : face.mouth * 0.15, mouth) };
  const breath = Math.sin(t * Math.PI * 0.6 + (seed % 7));
  return { squash, side, sit, chair, holding, x, yaw, lift, step, arms, face, speech, tilt: breath * 0.8, breath, sway: Math.sin(t * 2.2 + (seed % 5)) * (step === null ? 0.25 : 1) };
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
function bubble(text, x, bottom, width) {
  const lines = wrap(text), w = Math.min(width - 20, Math.max(...lines.map((l) => [...l].length)) * 16 + 44), h = lines.length * 38 + 24;
  const cx = clamp(x, w / 2 + 10, width - w / 2 - 10), top = Math.max(10, bottom - h);
  return path(`M ${n(cx - 14)} ${n(top + h - 2)} L ${n(x)} ${n(top + h + 22)} L ${n(cx + 14)} ${n(top + h - 2)} Z`, "#ffffff", INK, 3) +
    `<rect x="${n(cx - w / 2)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" rx="20" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
    lines.map((l, i) => `<text x="${n(cx)}" y="${n(top + 40 + i * 38)}" font-family="${FONT_STACK}" font-size="28" text-anchor="middle" fill="${INK}">${escape(l)}</text>`).join("");
}
/** Camera centre and zoom at time t. Each move starts where the last one ended. */
export function cameraAt(scene, t) {
  let cam = { x: scene.width / 2, y: scene.height / 2, zoom: 1 };
  for (const m of [...(scene.camera ?? [])].sort((a, b) => a.at - b.at)) {
    if (t < m.at) break;
    const u = smooth((t - m.at) / m.duration);
    cam = Object.fromEntries(Object.entries(cam).map(([k, v]) => [k, v + ((m[k] ?? v) - v) * u]));
  }
  return cam;
}
/** Where a prop stands at time t. */
export function propAt(scene, prop, t) {
  const floor = scene.height * 0.82 + (prop.size ?? 60) * 0.4;
  const base = prop.on === undefined ? null : scene.props.find((p) => p.id === prop.on);
  let x = prop.x ?? base.x, y = prop.y ?? (base ? propAt(scene, base, t).y - TOP[base.type] * (base.size ?? 60) : floor);
  for (const m of [...(prop.moves ?? [])].sort((a, b) => a.at - b.at)) {
    if (t < m.at) break;
    const u = clamp((t - m.at) / m.duration);
    x += (m.x - x) * u;
    y += ((m.y ?? y) - y) * u - (u < 1 ? Math.sin(u * Math.PI) * (m.arc ?? 0) : 0);
  }
  return { x, y };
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
  const props = scene.props ?? [], states = scene.characters.map((ch) => stateAt(ch, t, voices));
  const held = new Set(states.map((s) => s.holding));
  const isFront = (p) => p.front ?? (p.type === "table" || props.find((b) => b.id === p.on)?.type === "table");
  const propLayer = (front) => props.filter((p) => !held.has(p.id) && Boolean(isFront(p)) === front)
    .map((p) => { const at = propAt(scene, p, t); return `<g transform="translate(${n(at.x)} ${n(at.y)})">${drawProp(p.type, p.size ?? 60, p.color)}</g>`; }).join("");
  cast = propLayer(false);
  for (const [index, ch] of scene.characters.entries()) {
    const s = states[index], size = ch.size ?? 60, y = ch.y ?? groundY + size * 0.4;
    const seatX = s.chair ? props.find((p) => p.id === s.chair).x : s.x;
    const x = s.x + (seatX - s.x) * s.sit;
    const item = props.find((p) => p.id === s.holding);
    const inHand = item ? (hx, hy) => `<g transform="translate(${n(hx + (item.size ?? size) * 0.12)} ${n(hy + (item.size ?? size) * 0.04)})">${drawProp(item.type, item.size ?? size, item.color)}</g>` : null;
    cast += characterGroup(ch.spec ?? {}, { squash: s.squash, side: s.side, sit: s.sit, held: inHand, x, y: y - s.lift, size, yaw: s.yaw, tilt: s.tilt, pose: s.arms, face: s.face, step: s.step, sway: s.sway, id: ch.id });
    const tall = (ch.spec?.build === "tall" ? 5.6 : 4.3) * size;
    // bubbles stay in screen space so their text is always readable
    if (s.speech !== null) bubbles += bubble(s.speech, x * main.zoom + main.tx, (y - tall - size * 0.6) * main.zoom + main.ty, W);
  }
  cast += propLayer(true);
  return svgDocument(W, H, out + layer(1, cast) + bubbles, scene.background);
}
