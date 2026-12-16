export interface Color { r: number; g: number; b: number; a?: number }
export type ColorLike = string | Color;
export function parseColor(c: ColorLike): Color {
  if (typeof c !== "string") return { r: c.r ?? 0, g: c.g ?? 0, b: c.b ?? 0, a: c.a ?? 1 };
  const s = c.trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) return { r: parseInt(hex[0]! + hex[0]!, 16) / 255, g: parseInt(hex[1]! + hex[1]!, 16) / 255, b: parseInt(hex[2]! + hex[2]!, 16) / 255, a: 1 };
    if (hex.length === 6 || hex.length === 8) return { r: parseInt(hex.slice(0, 2), 16) / 255, g: parseInt(hex.slice(2, 4), 16) / 255, b: parseInt(hex.slice(4, 6), 16) / 255, a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1 };
  }
  const named: Record<string, Color> = {
    black: { r: 0, g: 0, b: 0, a: 1 }, white: { r: 1, g: 1, b: 1, a: 1 }, red: { r: 1, g: 0, b: 0, a: 1 },
    green: { r: 0, g: 0.8, b: 0, a: 1 }, blue: { r: 0, g: 0, b: 1, a: 1 }, transparent: { r: 0, g: 0, b: 0, a: 0 },
    yellow: { r: 1, g: 1, b: 0, a: 1 }, orange: { r: 1, g: 0.65, b: 0, a: 1 }, pink: { r: 1, g: 0.75, b: 0.8, a: 1 },
  };
  const hit = named[s.toLowerCase()]; if (hit) return { ...hit };
  const m = s.match(/[\d.]+/g);
  if (m && m.length >= 3) { const [r, g, b, a] = m.map(Number); return { r: (r ?? 0) / 255, g: (g ?? 0) / 255, b: (b ?? 0) / 255, a: a !== undefined ? a : 1 }; }
  return { r: 0, g: 0, b: 0, a: 1 };
}
export function colorToCss(c: ColorLike, alpha = 1): string {
  const p = typeof c === "string" && (c.startsWith("#") || c.startsWith("rgb")) && alpha >= 1 ? c : null;
  if (p) return p;
  const col = parseColor(c); const a = Math.max(0, Math.min(1, (col.a ?? 1) * alpha));
  const to255 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgba(${to255(col.r)},${to255(col.g)},${to255(col.b)},${a.toFixed(4)})`;
}
export function lerpColor(a: ColorLike, b: ColorLike, t: number): Color {
  const x = parseColor(a), y = parseColor(b);
  return { r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: (x.a ?? 1) + ((y.a ?? 1) - (x.a ?? 1)) * t };
}
export function mixHex(a: string, b: string, t: number): string {
  const c = lerpColor(a, b, t); const h = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
