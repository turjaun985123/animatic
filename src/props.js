/** Props are drawn with their base centre at (0, 0). `size` matches a character's size. */
import { n, INK, path, ellipse, shade, light } from "./draw.js";

export const PROPS = ["chair", "table", "ball", "phone", "box", "cup"];
export const HOLDABLE = ["ball", "phone", "box", "cup"];
/** Lightweight default physical profiles; scene props may override any value. */
export const DEFAULT_PROP_PHYSICS = {
  chair: { mass: 4, friction: 0.82, restitution: 0.02 },
  table: { mass: 8, friction: 0.9, restitution: 0.01 },
  ball: { mass: 0.35, friction: 0.4, restitution: 0.72 },
  phone: { mass: 0.45, friction: 0.4, restitution: 0.12 },
  box: { mass: 1.8, friction: 0.4, restitution: 0.04 },
  cup: { mass: 0.3, friction: 0.4, restitution: 0.08 },
};
export function propPhysics(prop) {
  const defaults = DEFAULT_PROP_PHYSICS[prop.type] ?? DEFAULT_PROP_PHYSICS.box;
  return {
    mass: prop.mass ?? defaults.mass,
    friction: prop.friction ?? defaults.friction,
    restitution: prop.restitution ?? defaults.restitution,
  };
}
const COLORS = { chair: "#c9784a", table: "#b98259", ball: "#ef5d60", phone: "#3d4466", box: "#d8a25e", cup: "#4c8fd6" };
export const CUSTOM_PROPS = new Map();
/** Height of the top surface, in units of size. */
export const TOP = { chair: 0.55, table: 1.15, box: 0.8 };

export function drawProp(type, size, color = COLORS[type]) {
  const custom = CUSTOM_PROPS.get(type);
  if (custom) return custom.draw(size, color ?? custom.color);
  const s = size, lw = s * 0.045;
  const box = (x, y, w, h, fill, r = 0.08) => `<rect x="${n(x * s)}" y="${n(y * s)}" width="${n(w * s)}" height="${n(h * s)}" rx="${n(r * s)}" fill="${fill}" stroke="${INK}" stroke-width="${n(lw)}"/>`;
  if (type === "chair") return box(-0.75, -1.65, 1.5, 0.9, color, 0.2) + box(-0.62, -0.8, 0.14, 0.3, shade(color)) + box(0.48, -0.8, 0.14, 0.3, shade(color)) +
    box(-0.7, -0.45, 0.14, 0.45, shade(color)) + box(0.56, -0.45, 0.14, 0.45, shade(color)) + box(-0.82, -0.55, 1.64, 0.2, light(color, 0.15));
  if (type === "table") return box(-1.15, -1.0, 0.16, 1.0, shade(color)) + box(0.99, -1.0, 0.16, 1.0, shade(color)) + box(-1.35, -1.15, 2.7, 0.2, color);
  if (type === "ball") return ellipse(0, -0.36 * s, 0.36 * s, 0.36 * s, color, `stroke="${INK}" stroke-width="${n(lw)}"`) + ellipse(-0.12 * s, -0.48 * s, 0.1 * s, 0.07 * s, "#ffffff", 'opacity="0.8"');
  if (type === "phone") return box(-0.17, -0.6, 0.34, 0.6, color) + box(-0.11, -0.52, 0.22, 0.4, "#a9dcff", 0.03);
  if (type === "box") return box(-0.45, -0.8, 0.9, 0.8, color) + box(-0.08, -0.8, 0.16, 0.8, light(color, 0.3), 0);
  return path(`M ${n(0.18 * s)} ${n(-0.34 * s)} q ${n(0.22 * s)} 0 ${n(0.02 * s)} ${n(0.2 * s)}`, "none", INK, lw * 1.8) + box(-0.2, -0.45, 0.4, 0.45, color);
}
