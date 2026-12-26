/** One picture per beat, so a film can be checked in seconds before rendering video. */
import { createFilm, renderShot } from "./film.js";
import { svgDocument } from "./index.js";

export function storyboard(input, { columns = 3, cell = 420 } = {}) {
  const film = createFilm(input);
  const high = Math.round((cell * film.height) / film.width);
  const frames = film.shots.flatMap((shot, index) => (input.shots[index].beats ?? [shot.scene.duration / 2]).map((t) => ({ index, t })));
  const cells = frames.map((f, i) => {
    const inner = renderShot(film, f.index, f.t).replace(/id="([^"]+)"/g, `id="f${i}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#f${i}-$1)`);
    return `<svg x="${(i % columns) * cell}" y="${Math.floor(i / columns) * high}" width="${cell - 4}" height="${high - 4}" viewBox="0 0 ${film.width} ${film.height}">${inner}</svg>`;
  }).join("");
  return svgDocument(columns * cell, Math.ceil(frames.length / columns) * high, cells, "#222222");
}
