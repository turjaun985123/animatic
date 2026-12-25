export const n = (v) => Math.round(v * 100) / 100;
export const INK = "#3a2430";
/** Mix a hex color toward another (cel shades and highlights). */
export function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
export const shade = (c, t = 0.2) => mix(c, "#5a2450", t);
export const light = (c, t = 0.3) => mix(c, "#ffffff", t);
export const path = (d, fill = "none", stroke = INK, width = 3, extra = "") =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
export const ellipse = (cx, cy, rx, ry, fill, extra = "") =>
  `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(Math.max(0, rx))}" ry="${n(Math.max(0, ry))}" fill="${fill}" ${extra}/>`;
export const LIMITS = { yaw: 28, pitch: 12, tilt: 25 };
