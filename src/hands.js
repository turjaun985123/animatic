/** Procedural hand silhouettes used by declarative gesture actions. */
import { n, INK, path, ellipse } from "./draw.js";

/** Draw a palm plus a compact gesture overlay. direction mirrors outward-facing gestures. */
export function drawHand(x, y, size, skin, gesture = "relaxed", weight = 0, direction = 1) {
  const r = size, dir = direction < 0 ? -1 : 1, lw = r * 0.04;
  // Keep the V3.3 default hand silhouette byte-identical when no gesture is authored.
  const palm = ellipse(x, y, r * 0.15, r * 0.15, skin, `stroke="${INK}" stroke-width="${n(lw)}"`);
  if (!gesture || gesture === "relaxed" || !(weight > 0)) return palm;
  let detail = "";
  if (gesture === "open" || gesture === "stop") {
    detail = [
      path(`M ${n(x - r * 0.10)} ${n(y - r * 0.07)} l ${n(-dir * r * 0.055)} ${n(-r * 0.27)}`, "none", skin, r * 0.085),
      path(`M ${n(x - r * 0.025)} ${n(y - r * 0.10)} l ${n(-dir * r * 0.015)} ${n(-r * 0.33)}`, "none", skin, r * 0.085),
      path(`M ${n(x + r * 0.045)} ${n(y - r * 0.10)} l ${n(dir * r * 0.025)} ${n(-r * 0.30)}`, "none", skin, r * 0.08),
      path(`M ${n(x + r * 0.105)} ${n(y - r * 0.045)} l ${n(dir * r * 0.07)} ${n(-r * 0.22)}`, "none", skin, r * 0.075),
      path(`M ${n(x - dir * r * 0.11)} ${n(y + r * 0.015)} q ${n(-dir * r * 0.23)} ${n(-r * 0.08)} ${n(-dir * r * 0.18)} ${n(r * 0.10)}`, "none", skin, r * 0.09),
    ].join("");
  } else if (gesture === "point") {
    detail = path(`M ${n(x + dir * r * 0.03)} ${n(y - r * 0.045)} L ${n(x + dir * r * 0.39)} ${n(y - r * 0.12)} M ${n(x - dir * r * 0.05)} ${n(y - r * 0.06)} q ${n(-dir * r * 0.16)} ${n(-r * 0.13)} ${n(-dir * r * 0.20)} ${n(r * 0.015)} M ${n(x - dir * r * 0.08)} ${n(y + r * 0.03)} q ${n(-dir * r * 0.13)} ${n(r * 0.10)} ${n(-dir * r * 0.19)} 0`, "none", skin, r * 0.075);
  } else if (gesture === "fist") {
    detail = path(`M ${n(x - r * 0.10)} ${n(y - r * 0.05)} q ${n(r * 0.10)} ${n(-r * 0.10)} ${n(r * 0.20)} 0 M ${n(x - r * 0.06)} ${n(y + r * 0.015)} q ${n(r * 0.08)} ${n(r * 0.06)} ${n(r * 0.16)} 0`, "none", "#7a4b3b", lw);
  } else if (gesture === "pinch") {
    detail = path(`M ${n(x + dir * r * 0.04)} ${n(y - r * 0.07)} q ${n(dir * r * 0.17)} ${n(-r * 0.22)} ${n(dir * r * 0.24)} ${n(-r * 0.08)} M ${n(x + dir * r * 0.02)} ${n(y - r * 0.03)} q ${n(dir * r * 0.15)} ${n(r * 0.12)} ${n(dir * r * 0.23)} ${n(r * 0.02)}`, "none", skin, r * 0.075);
  } else if (gesture === "thumbs-up") {
    detail = path(`M ${n(x - dir * r * 0.08)} ${n(y - r * 0.04)} q ${n(-dir * r * 0.03)} ${n(-r * 0.12)} ${n(dir * r * 0.07)} ${n(-r * 0.15)} l ${n(dir * r * 0.025)} ${n(-r * 0.16)} q ${n(r * 0.02)} ${n(-r * 0.07)} ${n(r * 0.09)} 0 l ${n(-dir * r * 0.015)} ${n(r * 0.29)}`, "none", skin, r * 0.105);
  } else if (gesture === "beckon") {
    detail = [0, 1, 2].map((i) => path(`M ${n(x + dir * r * (0.04 + i * 0.045))} ${n(y - r * 0.06)} q ${n(dir * r * (0.10 + i * 0.025))} ${n(-r * 0.18)} ${n(dir * r * (0.16 + i * 0.025))} ${n(-r * 0.03)}`, "none", skin, r * 0.065)).join("");
  } else {
    throw new Error(`Unknown hand gesture "${gesture}"`);
  }
  return palm + `<g opacity="${n(Math.min(1, Math.max(0, weight)))}">${detail}</g>`;
}
