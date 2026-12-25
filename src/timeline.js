/**
 * Scene timeline. An agent lists what each character does and when;
 * blinking, breathing, mouth movement and easing are added automatically.
 * Every frame is a pure function of (scene, t).
 */
import { characterGroup, svgDocument, createCharacter } from "./index.js";
import { expression, blend } from "./expression.js";
import { poseAngles } from "./body.js";
import { backdrop, SETS } from "./backdrop.js";
import { LIMITS, n, path, INK } from "./draw.js";

export const ACTIONS = ["walk", "say", "face", "pose", "turn", "jump"];
const FIELDS = { walk: ["to"], say: ["text"], face: ["face"], pose: ["pose"], turn: ["yaw"], jump: [] };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (u) => { const k = clamp(u); return k * k * (3 - 2 * k); };
const num = (v) => typeof v === "number" && Number.isFinite(v);

export function createScene(input = {}) {
  const { width = 1280, height = 720, fps = 30, duration, background = "#cfe9ff", ground = "#9fd18b", set = "plain", camera = [], characters = [] } = input;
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
  const ids = new Set();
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
      if (a.type === "turn" && a.yaw !== undefined && !num(a.yaw)) errors.push(`${where}: "yaw" must be a number`);
      if (a.type === "say" && a.text !== undefined && typeof a.text !== "string") errors.push(`${where}: "text" must be a string`);
      try { if (a.type === "face" && a.face) expression(a.face); if (a.type === "pose" && a.pose) poseAngles(a.pose); } catch (e) { errors.push(`${where}: ${e.message}`); }
      if (a.at < (busy[a.type] ?? 0) - 1e-9) errors.push(`${where}: overlaps another ${a.type}`);
      busy[a.type] = a.at + a.duration;
    }
  }
  if (errors.length) throw new Error(`Invalid scene: ${errors.join("; ")}`);
  return { width, height, fps, duration, background, ground, set, camera, characters };
}

/** How strongly a held action applies: eases in and out. */
const weight = (a, t) => { const e = Math.min(0.25, a.duration / 3); return smooth((t - a.at) / e) * smooth((a.at + a.duration - t) / e); };
function seedOf(id) { let h = 7; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
function blinkAt(t, seed) {
  const period = 3, i = Math.floor(t / period), r = ((seed + i * 2654435761) >>> 0) / 4294967296;
  const u = (t - i * period - r * 2.6) / 0.18;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
}
/** Mouth openness from the text: opens on each letter, closes on spaces and punctuation. */
function talk(a, t) {
  const chars = [...a.text], pos = ((t - a.at) / a.duration) * chars.length, i = Math.floor(pos);
  if (i < 0 || i >= chars.length || !/[\p{L}\p{N}\p{M}]/u.test(chars[i])) return 0;
  const vowel = /[aeiouঅ-ঔা-ৌ]/iu.test(chars[i]);
  return (vowel ? 0.6 : 0.25) * (0.6 + 0.4 * Math.abs(Math.sin(pos * Math.PI)));
}

export function stateAt(ch, t) {
  const actions = [...(ch.actions ?? [])].sort((a, b) => a.at - b.at);
  const seed = seedOf(ch.id);
  let x = ch.x, yaw = ch.yaw ?? 0, lift = 0, step = null, speech = null, mouth = 0;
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
    } else if (a.type === "jump") {
      lift += Math.sin(clamp(u) * Math.PI) * (ch.size ?? 60) * 0.9;
    } else if (a.type === "say") {
      mouth = talk(a, t);
      speech = a.text;
    }
  }
  const lids = blinkAt(t, seed);
  face = { ...face, open: face.open * (1 - lids), mouth: Math.max(speech === null ? face.mouth : face.mouth * 0.15, mouth) };
  const breath = Math.sin(t * Math.PI * 0.6 + (seed % 7));
  return { x, yaw, lift, step, arms, face, speech, tilt: breath * 0.8, breath, sway: Math.sin(t * 2.2 + (seed % 5)) * (step === null ? 0.25 : 1) };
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
  const lines = wrap(text), w = Math.min(width - 20, Math.max(...lines.map((l) => [...l].length)) * 14 + 44), h = lines.length * 32 + 24;
  const cx = clamp(x, w / 2 + 10, width - w / 2 - 10), top = Math.max(10, bottom - h);
  return path(`M ${n(cx - 14)} ${n(top + h - 2)} L ${n(x)} ${n(top + h + 22)} L ${n(cx + 14)} ${n(top + h - 2)} Z`, "#ffffff", INK, 3) +
    `<rect x="${n(cx - w / 2)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" rx="20" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
    lines.map((l, i) => `<text x="${n(cx)}" y="${n(top + 36 + i * 32)}" font-family="sans-serif" font-size="24" text-anchor="middle" fill="${INK}">${escape(l)}</text>`).join("");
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
export function renderScene(scene, t) {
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
  for (const ch of scene.characters) {
    const s = stateAt(ch, t), size = ch.size ?? 60, y = ch.y ?? groundY + size * 0.4;
    cast += characterGroup(ch.spec ?? {}, { x: s.x, y: y - s.lift, size, yaw: s.yaw, tilt: s.tilt, pose: s.arms, face: s.face, step: s.step, sway: s.sway, id: ch.id });
    const tall = (ch.spec?.build === "tall" ? 5.6 : 4.3) * size;
    // bubbles stay in screen space so their text is always readable
    if (s.speech !== null) bubbles += bubble(s.speech, s.x * main.zoom + main.tx, (y - tall - size * 0.6) * main.zoom + main.ty, W);
  }
  return svgDocument(W, H, out + layer(1, cast) + bubbles, scene.background);
}
