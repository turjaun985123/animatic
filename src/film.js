/** A film is a list of shots (scenes) joined with fades, optional titles and music. */
import { compileScene, renderScene } from "./timeline.js";
import { n, INK } from "./draw.js";
import { FONT_STACK } from "./raster.js";

export function createFilm(input = {}) {
  const { shots, fade = 0.4, music } = input;
  if (!Array.isArray(shots) || shots.length === 0) throw new Error("shots must be a non-empty list");
  if (!(typeof fade === "number" && fade >= 0 && fade <= 2)) throw new Error("fade must be 0 to 2 seconds");
  if (music !== undefined && typeof music.file !== "string") throw new Error('music needs a "file"');
  const volume = music?.volume ?? 0.25;
  if (!(typeof volume === "number" && volume >= 0 && volume <= 1)) throw new Error("music volume must be 0 to 1");
  let start = 0;
  const list = shots.map((shot, i) => {
    const { title, subtitles, beats, ...rest } = shot;
    let scene;
    try { scene = compileScene(rest); } catch (e) { throw new Error(`shot ${i + 1}: ${e.message}`); }
    const entry = { scene, title, start, frames: Math.round(scene.duration * scene.fps) };
    start += entry.frames / scene.fps;
    return entry;
  });
  const first = list[0].scene;
  if (list.some(({ scene: s }) => s.width !== first.width || s.height !== first.height || s.fps !== first.fps)) throw new Error("all shots need the same width, height and fps");
  return { shots: list, fade, music: music && { file: music.file, volume }, width: first.width, height: first.height, fps: first.fps, duration: start };
}
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderShot(film, index, t, voices) {
  const { scene, title } = film.shots[index];
  let over = "";
  if (title && t < 2) {
    const alpha = Math.min(1, (2 - t) / 0.4);
    over += `<g opacity="${n(alpha)}"><rect width="${film.width}" height="${film.height}" fill="${INK}" opacity="0.55"/><text x="${film.width / 2}" y="${film.height / 2}" font-family="${FONT_STACK}" font-weight="bold" font-size="${n(Math.min(film.width, film.height) * 0.09)}" text-anchor="middle" fill="#ffffff">${escape(title)}</text></g>`;
  }
  // fade through black at the start and end of each shot
  const dark = film.fade ? Math.max(0, 1 - t / film.fade, 1 - (scene.duration - t) / film.fade) : 0;
  if (dark > 0) over += `<rect width="${film.width}" height="${film.height}" fill="#000000" opacity="${n(Math.min(1, dark))}"/>`;
  return renderScene(scene, t, voices).replace(/<\/svg>$/, `${over}</svg>`);
}
