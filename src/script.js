/** Turn a script into a timed scene: placement, timing, turns and camera are worked out here. */
import { createScene, stateAt } from "./timeline.js";
import { resolveAudio, loadEnvelope } from "./audio.js";
import { speak } from "./tts.js";

/** Reading time by visible characters. Bangla clusters carry more sound than Latin letters. */
export function lineSeconds(text) {
  const clusters = [...new Intl.Segmenter("bn", { granularity: "grapheme" }).segment(text)].length;
  const each = /[\u0980-\u09ff]/.test(text) ? 0.11 : 0.07;
  return Math.min(8, 0.9 + clusters * each);
}
/** Zoom toward the speaker while every listed x stays inside the frame. */
export function frameShot(speakerX, xs, size, width, height) {
  const lo = Math.min(...xs) - size * 1.8, hi = Math.max(...xs) + size * 1.8;
  const zoom = Math.min(1.5, Math.max(1, width / (hi - lo)));
  const half = width / zoom / 2;
  const x = zoom === 1 ? width / 2 : Math.min(lo + half, Math.max(hi - half, speakerX));
  // keep the floor at the same place on screen at any zoom
  return { x: Math.round(x), y: Math.round(height * 0.82 - (height * 0.32) / zoom), zoom: Math.round(zoom * 100) / 100 };
}

export async function scriptToScene(script = {}, { audioDir, tts } = {}) {
  const { cast = [], lines = [], props = [], obstacles = [], set = "park", closeUps = true, width = 1280, height = 720, fps = 30, title } = script;
  if (!Array.isArray(cast) || cast.length < 1 || cast.length > 4) throw new Error("cast must list 1 to 4 characters");
  if (!Array.isArray(lines) || lines.length === 0) throw new Error("lines must be a non-empty list");
  // narrow frames get smaller characters, so neighbours do not overlap
  const fit = Math.min(Math.round(height * 0.1), Math.floor(width / ((cast.length + 1) * 2.8)));
  const size = (c) => c.size ?? fit;
  const characters = cast.map((c, i) => {
    const slot = Math.round((width * (i + 1)) / (cast.length + 1));
    const x = c.enter === "left" ? -size(c) * 2 : c.enter === "right" ? width + size(c) * 2 : c.x ?? slot;
    return { id: c.id, spec: c.spec, motion: c.motion, x, size: size(c), yaw: c.enter ? 0 : Math.round(((width / 2 - x) / width) * 60), actions: [] };
  });
  const places = { left: width * 0.2, center: width * 0.5, right: width * 0.8 };
  const camera = [], subtitles = [], beats = [], sitting = new Map();
  let t = title ? 2 : 0.6;
  const wide = () => ({ x: width / 2, y: height / 2, zoom: 1 });
  const move = (to, at) => camera.push({ at, duration: 0.6, ...to });
  const stand = (who, at) => { const sit = sitting.get(who); if (sit) sit.duration = at - sit.at; sitting.delete(who); };
  let zoomed = false, free = 0;
  const lookAt = (framing) => { const at = Math.max(free, t - 0.3); move(framing, at); free = at + 0.6; zoomed = framing.zoom > 1; };

  for (const [index, line] of lines.entries()) {
    const where = `line ${index + 1}`;
    if (line.wait !== undefined && line.who === undefined) { t += line.wait; continue; }
    const who = characters.find((c) => c.id === line.who);
    if (!who) throw new Error(`${where}: "who" must be one of: ${characters.map((c) => c.id).join(", ")}`);
    if (!["text", "walk", "navigate", "approach", "formation", "sit", "stand", "hold", "put", "face", "pose", "interact", "throw", "catch", "teamCarry"].some((k) => line[k] !== undefined)) throw new Error(`${where}: needs text, movement, dialogue, object handling or an interaction`);
    if (line.walk !== undefined || line.sit !== undefined) {
      const to = line.sit !== undefined ? props.find((p) => p.id === line.sit)?.x : places[line.walk] ?? line.walk;
      if (typeof to !== "number") throw new Error(`${where}: ${line.sit !== undefined ? '"sit" must name a chair that has x' : '"walk" must be left, center, right or a number'}`);
      stand(who, t);
      if (zoomed) lookAt(wide()); // show the whole stage while someone moves
      const from = stateAt(who, t).x, seconds = Math.max(1, Math.abs(to - from) / (who.size * 3.5));
      if (Math.abs(to - from) > 1) { who.actions.push({ type: "walk", at: t, duration: seconds, to }); beats.push(t + seconds / 2); t += seconds + 0.2; }
      if (line.sit !== undefined) { const sit = { type: "sit", at: t, duration: 1, on: line.sit }; who.actions.push(sit); sitting.set(who, sit); t += 0.6; }
    }
    if (line.navigate !== undefined) {
      const goal = line.navigate;
      if (!goal || !Number.isFinite(goal.x) || !Number.isFinite(goal.y)) throw new Error(`${where}: "navigate" needs {x, y}`);
      stand(who, t);
      const from = stateAt(who, t), fromY = (who.y ?? height * 0.82 + size(who) * 0.4) + from.yOffset;
      const seconds = line.duration ?? Math.max(0.8, Math.hypot(goal.x - from.x, goal.y - fromY) / (size(who) * 3.5));
      who.actions.push({ type: "navigate", at: t, duration: seconds, x: goal.x, y: goal.y, ...(goal.style ? { style: goal.style } : {}) });
      if (zoomed) lookAt(wide());
      beats.push(t + seconds / 2); t += seconds + 0.2;
    }
    if (line.approach !== undefined) {
      if (typeof line.approach !== "string" || !line.approach) throw new Error(`${where}: "approach" must name a character or prop`);
      stand(who, t);
      const seconds = line.duration ?? 1.6;
      who.actions.push({ type: "approach", target: line.approach, at: t, duration: seconds,
        ...(line.approachDistance !== undefined ? { distance: line.approachDistance } : {}) });
      beats.push(t + seconds / 2); t += seconds + 0.2;
    }
    if (line.formation !== undefined) {
      const formation = line.formation;
      if (!formation || typeof formation.target !== "string" || !Number.isFinite(formation.x) || !Number.isFinite(formation.y)) throw new Error(`${where}: "formation" needs {target, x, y}`);
      stand(who, t);
      const seconds = line.duration ?? 1.8;
      who.actions.push({ type: "formation", ...formation, at: t, duration: seconds });
      beats.push(t + seconds / 2); t += seconds + 0.2;
    }
    if (line.stand) stand(who, t);
    // walk up to an item that is out of arm's reach
    const item = line.hold !== undefined ? props.find((p) => p.id === line.hold) : null;
    const itemX = item ? item.x ?? props.find((p) => p.id === item.on)?.x : undefined;
    const moved = item && who.actions.some((a) => a.type === "put");
    if (typeof itemX === "number" && !moved && !sitting.has(who)) {
      const from = stateAt(who, t).x, gap = who.size * 1.3;
      if (Math.abs(itemX - from) > gap * 1.5) {
        const to = Math.round(itemX - Math.sign(itemX - from) * gap), seconds = Math.max(1, Math.abs(to - from) / (who.size * 3.5));
        if (zoomed) lookAt(wide());
        who.actions.push({ type: "walk", at: t, duration: seconds, to });
        t += seconds + 0.2;
      }
    }
    if (line.interaction !== undefined && line.interact === undefined) throw new Error(`${where}: "interaction" needs an "interact" target`);
    if (line.interact !== undefined) {
      if (typeof line.interact !== "string" || !line.interact) throw new Error(`${where}: "interact" must name a character or prop`);
      const kind = line.interaction ?? "handshake";
      const interactionDuration = line.duration ?? 0.9;
      who.actions.push({ type: "interact", at: t, duration: interactionDuration, target: line.interact, kind });
    }
    if (line.throw !== undefined) {
      if (!line.throw || typeof line.throw.prop !== "string" || !Number.isFinite(line.throw.to)) throw new Error(`${where}: "throw" needs {prop, to}`);
      who.actions.push({ type: "throw", at: t, duration: line.duration ?? 0.9, ...line.throw });
    }
    if (line.catch !== undefined) {
      if (typeof line.catch !== "string" || !line.catch) throw new Error(`${where}: "catch" must name a prop`);
      who.actions.push({ type: "catch", at: t, duration: line.duration ?? 0.7, prop: line.catch });
    }
    if (line.teamCarry !== undefined) {
      const carry = line.teamCarry;
      if (!carry || typeof carry.target !== "string" || typeof carry.prop !== "string" || !Number.isFinite(carry.to)) throw new Error(`${where}: "teamCarry" needs {target, prop, to}`);
      who.actions.push({ type: "team-carry", at: t, duration: line.duration ?? 1.5, ...carry });
    }
    if (line.put !== undefined) {
      if (!who.actions.some((a) => ["hold", "catch"].includes(a.type))) throw new Error(`${where}: "put" needs an item picked up first`);
      const target = typeof line.put === "string" ? { on: line.put } : typeof line.put === "number" ? { x: line.put } : {};
      who.actions.push({ type: "put", at: t, duration: 0.8, ...target });
      if (line.text === undefined) { beats.push(t + 0.6); t += 1; continue; }
    }
    if (line.text === undefined && !["face", "pose", "hold", "interact", "throw", "catch", "teamCarry"].some((k) => line[k] !== undefined)) continue;
    let duration = line.duration;
    if (line.text !== undefined) {
      if (typeof line.text !== "string" || !line.text) throw new Error(`${where}: "text" must be words`);
      const audio = line.audio ?? (tts ? await speak(tts, { text: line.text, voice: cast.find((c) => c.id === who.id).voice }, audioDir) : undefined);
      if (duration === undefined && audio) duration = (await loadEnvelope(await resolveAudio(audio, audioDir))).seconds;
      duration ??= lineSeconds(line.text);
      who.actions.push({ type: "say", at: t, duration, text: line.text, ...(audio ? { audio } : {}) });
      subtitles.push({ from: t, to: t + duration, text: line.text });
      if (closeUps && characters.length > 1) {
        const x = stateAt(who, t).x, xs = characters.map((c) => stateAt(c, t).x).filter((v) => v > 0 && v < width);
        lookAt(frameShot(x, [...xs, x], who.size, width, height));
      }
    }
    duration ??= 1.5;
    for (const [kind, key] of [["face", "face"], ["pose", "pose"], ["hold", "prop"]]) if (line[kind] !== undefined) who.actions.push({ type: kind, at: t, duration, [key]: line[kind] });
    beats.push(t + duration / 2);
    t += duration + 0.5;
  }
  if (zoomed) lookAt(wide());
  const duration = Math.round((t + 1) * 100) / 100;
  for (const who of characters) stand(who, duration);
  const scene = { width, height, fps, set, camera, characters, props, obstacles, duration };
  createScene(scene); // report bad faces, poses, props or specs now
  return { ...scene, ...(title ? { title } : {}), subtitles, beats };
}

const stamp = (s) => { const ms = Math.round(s * 1000), p = (v, w = 2) => String(v).padStart(w, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
/** SRT text for a film made of scripted shots, using each shot's start time. */
export function toSrt(shots) {
  let start = 0, index = 1, out = "";
  for (const shot of shots) {
    for (const s of shot.subtitles ?? []) out += `${index++}\n${stamp(start + s.from)} --> ${stamp(start + s.to)}\n${s.text}\n\n`;
    start += Math.round(shot.duration * (shot.fps ?? 30)) / (shot.fps ?? 30);
  }
  return out;
}
