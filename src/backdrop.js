/** Layered sets. Each layer has a depth: 0 is fixed to the screen, 1 moves with the characters. */
import { n, path, ellipse } from "./draw.js";

export const SETS = ["plain", "park", "city", "night", "room"];
export const CUSTOM_SETS = new Map();
const rect = (x, y, w, h, fill, r = 0) => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${fill}"/>`;
const rnd = (i) => { let h = Math.imul(i + 11, 2654435761) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Items repeated well beyond the frame so camera moves never reveal an edge. */
const repeat = (W, gap, draw) => Array.from({ length: Math.ceil((W * 3) / gap) }, (_, i) => draw(-W + i * gap + rnd(i) * gap * 0.4, i)).join("");
const hills = (W, base, height, fill) => repeat(W, W * 0.32, (x) => ellipse(x, base, W * 0.26, height, fill));

export function backdrop(set, W, H, ground) {
  if (CUSTOM_SETS.has(set)) return CUSTOM_SETS.get(set)(W, H, ground);
  const floor = (fill) => rect(-W * 2, ground, W * 5, H * 3, fill);
  const sky = (top, bottom) => `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` + rect(-W, -H, W * 3, H * 3, "url(#sky)");
  const clouds = repeat(W, W * 0.45, (x, i) => { const y = H * (0.1 + rnd(i + 5) * 0.18); return ellipse(x, y, 80, 28, "#ffffff") + ellipse(x + 45, y - 16, 52, 30, "#ffffff") + ellipse(x - 40, y - 6, 45, 22, "#ffffff"); });
  const trees = repeat(W, W * 0.3, (x, i) => { const s = H * (0.09 + rnd(i) * 0.04); return rect(x - s * 0.12, ground - s * 1.3, s * 0.24, s * 1.35, "#8a5a44", 6) + ellipse(x, ground - s * 1.8, s * 0.8, s * 0.9, "#5fae6e") + ellipse(x - s * 0.2, ground - s * 2, s * 0.4, s * 0.45, "#79c382"); });
  const towers = (color, lit, base, scale) => repeat(W, W * 0.13, (x, i) => {
    const w = W * 0.1, h = H * (0.2 + rnd(i * 3) * 0.3) * scale;
    let windows = "";
    for (let wy = base - h + 18; wy < base - 30; wy += 34) for (let k = 0; k < 3; k++) if (rnd(i * 31 + k + Math.round(wy)) > 0.4) windows += rect(x + 14 + k * (w - 28) / 3, wy, (w - 28) / 3 - 10, 16, lit, 3);
    return rect(x, base - h, w, h + 4, color, 6) + windows;
  });
  if (set === "park") return [
    { depth: 0, svg: sky("#8fd0ff", "#e4f6ff") + ellipse(W * 0.84, H * 0.16, 52, 52, "#ffe27a") },
    { depth: 0.15, svg: clouds }, { depth: 0.35, svg: hills(W, ground, H * 0.22, "#b8e0a8") },
    { depth: 0.7, svg: trees }, { depth: 1, svg: floor("#9fd18b") + rect(-W * 2, ground, W * 5, 8, "#7fbd70") },
  ];
  if (set === "city") return [
    { depth: 0, svg: sky("#ffc59a", "#fff0dc") }, { depth: 0.25, svg: towers("#c99ab4", "#ffe9c9", ground, 1.2) },
    { depth: 0.55, svg: towers("#8d6f9a", "#ffdf9e", ground, 0.8) }, { depth: 1, svg: floor("#c9c2cf") + rect(-W * 2, ground + H * 0.09, W * 5, 10, "#ffffff") },
  ];
  if (set === "night") return [
    { depth: 0, svg: sky("#141a42", "#3d3a72") + Array.from({ length: 70 }, (_, i) => ellipse(rnd(i) * W, rnd(i + 200) * ground * 0.6, 1.8, 1.8, "#ffffff")).join("") + ellipse(W * 0.18, H * 0.18, 46, 46, "#fff3c4") },
    { depth: 0.3, svg: towers("#252a55", "#ffd978", ground, 1) }, { depth: 1, svg: floor("#2e3358") },
  ];
  if (set === "room") return [
    { depth: 0.6, svg: rect(-W * 2, -H, W * 5, H + ground, "#f6dfc8") + repeat(W, W * 0.6, (x) => rect(x, H * 0.16, W * 0.18, H * 0.3, "#ffffff", 10) + rect(x + 10, H * 0.16 + 10, W * 0.18 - 20, H * 0.3 - 20, "#a9dcff", 6) + path(`M ${n(x + W * 0.09)} ${n(H * 0.17)} V ${n(H * 0.45)}`, "none", "#ffffff", 8) + rect(x + W * 0.32, H * 0.22, W * 0.11, H * 0.15, "#c98f66", 6) + rect(x + W * 0.32 + 8, H * 0.22 + 8, W * 0.11 - 16, H * 0.15 - 16, "#ffd9a0", 3)) },
    { depth: 1, svg: floor("#c58c63") + rect(-W * 2, ground - 14, W * 5, 14, "#e9c6a5") },
  ];
  return null;
}
