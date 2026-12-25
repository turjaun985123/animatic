/**
 * 2.5D head. Features live on a sphere: yaw/pitch move them in 3D and the
 * cosine of the surface angle foreshortens them, so one design turns smoothly.
 * Coordinates are relative to the head centre.
 */
import { n, INK, mix, shade, light, path, ellipse } from "./draw.js";

export function projector(yaw, pitch, r) {
  return (lon, lat, lift = 1) => {
    const a = lon + yaw, b = lat + pitch;
    return { x: Math.sin(a) * Math.cos(b) * r * lift * (1 - Math.abs(Math.sin(yaw)) * 0.2), y: Math.sin(b) * r * lift, z: Math.cos(a) * Math.cos(b), sx: Math.max(0.2, Math.cos(a)) };
  };
}
function faceShape(yaw, r) {
  const s = Math.sin(yaw), chin = s * r * 0.42;
  return `M ${n(-r)} ${n(-r * 0.1)} C ${n(-r)} ${n(-r * 1.38)} ${n(r)} ${n(-r * 1.38)} ${n(r)} ${n(-r * 0.1)}` +
    ` C ${n(r * (1 + s * 0.04))} ${n(r * 0.55)} ${n(chin + r * 0.45)} ${n(r * 1.02)} ${n(chin)} ${n(r * 1.04)}` +
    ` C ${n(chin - r * 0.45)} ${n(r * 1.02)} ${n(-r * (1 - s * 0.04))} ${n(r * 0.55)} ${n(-r)} ${n(-r * 0.1)} Z`;
}
function ears(c, p, r) {
  return [-1, 1].map((side) => {
    const e = p(side * 1.62, 0.12);
    if (Math.abs(e.x) < r * 0.55) e.x = Math.sign(e.x || side) * r * 0.55;
    return ellipse(e.x, e.y, r * 0.17, r * 0.23, c.skin, `stroke="${INK}" stroke-width="${n(r * 0.035)}"`) +
      path(`M ${n(e.x - side * r * 0.04)} ${n(e.y - r * 0.09)} q ${n(side * r * 0.12)} ${n(r * 0.07)} 0 ${n(r * 0.17)}`, "none", shade(c.skin, 0.3), r * 0.03);
  }).join("");
}
function eye(c, ex, p, r, side, id) {
  const at = p(side * 0.44, 0.13);
  if (at.z <= 0.05) return "";
  const w = r * 0.21 * at.sx, h = r * 0.27 * Math.min(1.2, ex.open);
  const closed = ex.happyEyes > 0.5 || (ex.wink > 0.5 && side === 1);
  const lw = r * 0.065;
  if (closed) return path(`M ${n(at.x - w)} ${n(at.y + r * 0.04)} Q ${n(at.x)} ${n(at.y - r * 0.17)} ${n(at.x + w)} ${n(at.y + r * 0.04)}`, "none", INK, lw);
  if (ex.open < 0.15) return path(`M ${n(at.x - w)} ${n(at.y)} Q ${n(at.x)} ${n(at.y + r * 0.1)} ${n(at.x + w)} ${n(at.y)}`, "none", INK, lw);
  const clip = `${id}-eye${side > 0 ? "r" : "l"}`;
  const ix = at.x + ex.lookX * w * 0.28, iy = at.y + ex.lookY * h * 0.2;
  const irisR = Math.min(w * 0.82, h * 0.82);
  const outline = ellipse(at.x, at.y, w, h, "#fffdfb");
  return `<clipPath id="${clip}">${ellipse(at.x, at.y, w, h, "#000")}</clipPath>${outline}<g clip-path="url(#${clip})">` +
    ellipse(ix, iy, irisR, irisR * 1.15, mix(c.eyes, "#000000", 0.25)) +
    ellipse(ix, iy + irisR * 0.3, irisR * 0.78, irisR * 0.72, light(c.eyes, 0.22)) +
    ellipse(ix, iy - irisR * 0.05, irisR * 0.45, irisR * 0.55, "#1d1118") +
    ellipse(ix - irisR * 0.35, iy - irisR * 0.45, irisR * 0.32, irisR * 0.36, "#ffffff") +
    ellipse(ix + irisR * 0.4, iy + irisR * 0.45, irisR * 0.15, irisR * 0.15, "#ffffff") +
    ellipse(at.x, at.y - h, w * 1.3, h * 0.28, "#3a2430", 'opacity="0.18"') + `</g>` +
    // upper lid carries the expression, with a small outer lash
    path(`M ${n(at.x - w * 1.08)} ${n(at.y - h * 0.38)} Q ${n(at.x)} ${n(at.y - h * 1.38)} ${n(at.x + w * 1.08)} ${n(at.y - h * 0.38)}`, "none", INK, lw * 1.25) +
    path(`M ${n(at.x + side * w * 1.02)} ${n(at.y - h * 0.48)} l ${n(side * w * 0.3)} ${n(-h * 0.14)}`, "none", INK, lw * 0.8);
}
function brow(c, ex, p, r, side) {
  const at = p(side * 0.44, -0.24);
  if (at.z <= 0.05) return "";
  const w = r * 0.18 * at.sx, y = at.y - ex.brow * r * 0.09;
  const inner = { x: at.x - side * w, y: y - ex.browTilt * r * 0.1 };
  const outer = { x: at.x + side * w, y: y + ex.browTilt * r * 0.06 };
  return path(`M ${n(inner.x)} ${n(inner.y)} Q ${n(at.x)} ${n((inner.y + outer.y) / 2 - r * 0.05)} ${n(outer.x)} ${n(outer.y)}`, "none", mix(c.hair, INK, 0.35), r * 0.06);
}
function mouth(ex, p, r, id) {
  const m = p(0, 0.59), w = r * 0.24 * ex.wide * m.sx, s = ex.smile;
  const corner = m.y - s * r * 0.07;
  if (ex.mouth < 0.08) return path(`M ${n(m.x - w)} ${n(corner)} Q ${n(m.x)} ${n(m.y + s * r * 0.13)} ${n(m.x + w)} ${n(corner)}`, "none", INK, r * 0.05);
  const bottom = m.y + ex.mouth * r * 0.34, top = m.y + Math.max(0, s) * r * 0.02 - ex.mouth * r * 0.05;
  const d = `M ${n(m.x - w)} ${n(corner)} Q ${n(m.x)} ${n(top)} ${n(m.x + w)} ${n(corner)} C ${n(m.x + w * 0.85)} ${n(bottom)} ${n(m.x - w * 0.85)} ${n(bottom)} ${n(m.x - w)} ${n(corner)} Z`;
  return `<clipPath id="${id}-mouth"><path d="${d}"/></clipPath>${path(d, "#7c2943", "none", 0)}<g clip-path="url(#${id}-mouth)">` +
    ellipse(m.x, bottom - ex.mouth * r * 0.04, w * 0.7, ex.mouth * r * 0.14, "#f27d8b") +
    (s > 0.5 ? ellipse(m.x, top - r * 0.005, w * 0.9, r * 0.055, "#ffffff") : "") + `</g>` + path(d, "none", INK, r * 0.045);
}
export function drawFace(c, ex, p, r, id, yaw) {
  let out = ears(c, p, r);
  out += path(faceShape(yaw, r), c.skin, INK, r * 0.04);
  out += `<clipPath id="${id}-face"><path d="${faceShape(yaw, r)}"/></clipPath><g clip-path="url(#${id}-face)">` +
    ellipse(-Math.sin(yaw) * r * 0.5 + r * 0.25, -r * 0.8, r * 1.3, r * 0.45, shade(c.skin), 'opacity="0.3"') + `</g>`;
  for (const side of [-1, 1]) {
    const b = p(side * 0.7, 0.4);
    if (b.z > 0.05) out += ellipse(b.x, b.y, r * 0.17 * b.sx, r * 0.09, "#f0607a", `opacity="${n(ex.blush * 0.4)}"`);
    out += eye(c, ex, p, r, side, id) + brow(c, ex, p, r, side);
  }
  const nose = p(0, 0.36, 1.06);
  out += path(`M ${n(nose.x - r * 0.01)} ${n(nose.y - r * 0.04)} q ${n(r * 0.035 + Math.sin(yaw) * r * 0.08)} ${n(r * 0.045)} ${n(-r * 0.025)} ${n(r * 0.065)}`, "none", shade(c.skin, 0.4), r * 0.035);
  out += mouth(ex, p, r, id);
  if (ex.tear > 0.5) {
    const t = p(-0.58, 0.36);
    out += path(`M ${n(t.x)} ${n(t.y - r * 0.08)} q ${n(r * 0.1)} ${n(r * 0.15)} 0 ${n(r * 0.17)} q ${n(-r * 0.1)} ${n(-r * 0.02)} 0 ${n(-r * 0.17)} Z`, "#9fd8ff", "#4f8fc4", r * 0.02);
  }
  if (c.glasses) {
    const l = p(-0.44, 0.13), rt = p(0.44, 0.13);
    for (const g of [l, rt]) out += ellipse(g.x, g.y, r * 0.3 * g.sx, r * 0.32, "#ffffff", `fill-opacity="0.08" stroke="#4a3b52" stroke-width="${n(r * 0.045)}"`);
    out += path(`M ${n(l.x + r * 0.3 * l.sx)} ${n(l.y)} Q ${n((l.x + rt.x) / 2)} ${n(l.y - r * 0.08)} ${n(rt.x - r * 0.3 * rt.sx)} ${n(rt.y)}`, "none", "#4a3b52", r * 0.045);
  }
  return out;
}
