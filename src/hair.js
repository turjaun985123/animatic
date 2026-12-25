/** Hair in two layers: behind the head and in front of it. */
import { n, INK, shade, light, path, ellipse } from "./draw.js";

export function hairBack(c, r, yaw, sway = 0) {
  const s = Math.sin(yaw), dx = -s * r * 0.2, fill = shade(c.hair, 0.15), lw = r * 0.04;
  const sw = sway * r * 0.12;
  const blob = (bottom, wide) => path(
    `M ${n(dx - r * 1.12)} ${n(-r * 0.2)} C ${n(dx - r * 1.2)} ${n(-r * 1.65)} ${n(dx + r * 1.2)} ${n(-r * 1.65)} ${n(dx + r * 1.12)} ${n(-r * 0.2)}` +
    ` C ${n(dx + r * wide)} ${n(r * 0.5)} ${n(dx + r * wide + sw)} ${n(bottom * r)} ${n(dx + r * 0.75 + sw)} ${n(bottom * r)}` +
    ` Q ${n(dx)} ${n((bottom - 0.3) * r)} ${n(dx - r * 0.75 + sw)} ${n(bottom * r)}` +
    ` C ${n(dx - r * wide + sw)} ${n(bottom * r)} ${n(dx - r * wide)} ${n(r * 0.5)} ${n(dx - r * 1.12)} ${n(-r * 0.2)} Z`, fill, INK, lw);
  if (c.hairStyle === "bob") return blob(1.08, 1.32);
  if (c.hairStyle === "long") return blob(2.15, 1.35);
  if (c.hairStyle === "ponytail") {
    const side = s > 0 ? -1 : 1, x = side * r * 0.85;
    return path(`M ${n(x)} ${n(-r * 0.7)} C ${n(x + side * r * 1.2)} ${n(-r * 0.6)} ${n(x + side * r * 0.9 + sw)} ${n(r * 0.7)} ${n(x + side * r * 0.45 + sw)} ${n(r * 1.35)} C ${n(x + side * r * 0.4)} ${n(r * 0.6)} ${n(x + side * r * 0.25)} ${n(r * 0.1)} ${n(x - side * r * 0.1)} ${n(-r * 0.2)} Z`, fill, INK, lw) +
      ellipse(x + side * r * 0.12, -r * 0.65, r * 0.17, r * 0.17, c.shirt, `stroke="${INK}" stroke-width="${n(lw)}"`);
  }
  if (c.hairStyle === "bun") return ellipse(dx, -r * 1.3, r * 0.46, r * 0.42, fill, `stroke="${INK}" stroke-width="${n(lw)}"`);
  return "";
}
export function hairFront(c, p, r, yaw) {
  const s = Math.sin(yaw), lw = r * 0.04;
  const part = p(-0.25, -0.8).x, x = (v) => n(v * r + s * r * 0.3 * (1 - Math.abs(v) * 0.7));
  const y = (v) => n(v * r);
  let d;
  if (c.hairStyle === "spiky") {
    d = `M ${n(-r * 1.04)} ${y(0)} L ${n(-r * 1.25)} ${y(-0.65)} L ${n(-r * 0.86)} ${y(-0.85)} L ${n(-r * 0.92)} ${y(-1.4)} L ${n(-r * 0.36)} ${y(-1.2)} L ${n(-r * 0.05)} ${y(-1.68)} L ${n(r * 0.32)} ${y(-1.22)} L ${n(r * 0.92)} ${y(-1.42)} L ${n(r * 0.87)} ${y(-0.86)} L ${n(r * 1.27)} ${y(-0.62)} L ${n(r * 1.04)} ${y(0)}` +
      ` L ${n(r * 0.82)} ${y(-0.5)} L ${x(0.45)} ${y(-0.34)} L ${x(0.34)} ${y(-0.68)} L ${x(-0.04)} ${y(-0.38)} L ${x(-0.12)} ${y(-0.7)} L ${x(-0.55)} ${y(-0.42)} L ${n(-r * 0.83)} ${y(-0.55)} Z`;
  } else {
    d = `M ${n(-r * 1.05)} ${y(0.12)} C ${n(-r * 1.3)} ${y(-1.65)} ${n(r * 1.3)} ${y(-1.65)} ${n(r * 1.05)} ${y(0.12)}` +
      ` Q ${n(r * 0.88)} ${y(-0.12)} ${n(r * 0.83)} ${y(-0.5)} Q ${x(0.55)} ${y(-0.36)} ${x(0.32)} ${y(-0.52)}` +
      ` Q ${x(0.1)} ${y(-0.3)} ${n(part)} ${y(-0.78)} Q ${x(-0.42)} ${y(-0.38)} ${n(-r * 0.83)} ${y(-0.42)} Q ${n(-r * 0.9)} ${y(-0.05)} ${n(-r * 1.05)} ${y(0.12)} Z`;
  }
  const shine = path(`M ${n(-r * 0.62 + s * r * 0.2)} ${y(-0.93)} Q ${n(s * r * 0.3 - r * 0.1)} ${y(-1.2)} ${n(r * 0.48 + s * r * 0.2)} ${y(-1.02)}`, "none", light(c.hair, 0.35), r * 0.1, 'opacity="0.75"');
  return path(d, c.hair, INK, lw) + shine;
}
