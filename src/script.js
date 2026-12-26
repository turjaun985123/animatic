/** Turn dialogue into a timed scene: placement, turns, timing and camera are worked out here. */
import { createScene } from "./timeline.js";
import { resolveAudio, loadEnvelope } from "./audio.js";

export async function scriptToScene(script = {}, { audioDir } = {}) {
  const { cast = [], lines = [], set = "park", closeUps = true, width = 1280, height = 720, fps = 30, title } = script;
  if (!Array.isArray(cast) || cast.length < 1 || cast.length > 4) throw new Error("cast must list 1 to 4 characters");
  if (!Array.isArray(lines) || lines.length === 0) throw new Error("lines must be a non-empty list");
  const characters = cast.map((c, i) => {
    const x = Math.round((width * (i + 1)) / (cast.length + 1));
    return { id: c.id, spec: c.spec, x, size: c.size ?? Math.round(height * 0.1), yaw: Math.round(((width / 2 - x) / width) * 60), actions: [] };
  });
  const camera = [];
  let t = title ? 2 : 0.6;
  for (const [index, line] of lines.entries()) {
    const who = characters.find((c) => c.id === line.who);
    if (!who) throw new Error(`line ${index + 1}: "who" must be one of: ${characters.map((c) => c.id).join(", ")}`);
    if (typeof line.text !== "string" || !line.text) throw new Error(`line ${index + 1}: needs "text"`);
    let duration = line.duration;
    if (duration === undefined && line.audio) duration = (await loadEnvelope(await resolveAudio(line.audio, audioDir))).seconds;
    duration ??= Math.min(7, 0.9 + [...line.text].length * 0.07);
    who.actions.push({ type: "say", at: t, duration, text: line.text, ...(line.audio ? { audio: line.audio } : {}) });
    for (const kind of ["face", "pose"]) if (line[kind]) who.actions.push({ type: kind, at: t, duration, [kind]: line[kind] });
    if (closeUps && characters.length > 1) camera.push({ at: Math.max(0, t - 0.3), duration: 0.7, x: who.x, y: height * 0.64, zoom: 1.5 });
    t += duration + 0.5;
  }
  if (camera.length) {
    camera.push({ at: t - 0.3, duration: 0.8, x: width / 2, y: height / 2, zoom: 1 });
    t += 0.6;
  }
  const scene = { width, height, fps, set, camera, characters, duration: Math.round((t + 0.6) * 100) / 100 };
  createScene(scene); // report bad faces, poses or specs now
  return title ? { ...scene, title } : scene;
}
