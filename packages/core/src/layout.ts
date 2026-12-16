import type { Vec2 } from "./vec.js";

/** Layout helpers (pure): grid/stack/align/distribute position calculators. */
export function gridPositions(count: number, opts: { cols?: number; cellW?: number; cellH?: number; origin?: Vec2; gapX?: number; gapY?: number } = {}): Vec2[] {
  const cols = opts.cols ?? Math.ceil(Math.sqrt(Math.max(1, count)));
  const cellW = opts.cellW ?? 100, cellH = opts.cellH ?? 100;
  const gapX = opts.gapX ?? 12, gapY = opts.gapY ?? 12;
  const origin = opts.origin ?? { x: 0, y: 0 };
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    out.push({ x: origin.x + col * (cellW + gapX), y: origin.y + row * (cellH + gapY) });
  }
  return out;
}
export function stackPositions(sizes: Array<{ w: number; h: number }>, opts: { origin?: Vec2; gap?: number; axis?: "x" | "y" } = {}): Vec2[] {
  const origin = opts.origin ?? { x: 0, y: 0 };
  const gap = opts.gap ?? 12;
  const axis = opts.axis ?? "y";
  const out: Vec2[] = [];
  let cursor = 0;
  for (const s of sizes) {
    out.push(axis === "y" ? { x: origin.x, y: origin.y + cursor } : { x: origin.x + cursor, y: origin.y });
    cursor += (axis === "y" ? s.h : s.w) + gap;
  }
  return out;
}
export type AlignMode = "start" | "center" | "end";
export function alignPositions(sizes: Array<{ w: number; h: number }>, container: { w: number; h: number }, opts: { modeX?: AlignMode; modeY?: AlignMode; gap?: number; origin?: Vec2 } = {}): Vec2[] {
  const totalW = sizes.reduce((a, s) => a + s.w, 0) + (opts.gap ?? 12) * Math.max(0, sizes.length - 1);
  const modeX = opts.modeX ?? "center";
  const modeY = opts.modeY ?? "center";
  const origin = opts.origin ?? { x: 0, y: 0 };
  let x = origin.x + (modeX === "center" ? (container.w - totalW) / 2 : modeX === "end" ? container.w - totalW : 0);
  const out: Vec2[] = [];
  for (const s of sizes) {
    const y = origin.y + (modeY === "center" ? (container.h - s.h) / 2 : modeY === "end" ? container.h - s.h : 0);
    out.push({ x, y });
    x += s.w + (opts.gap ?? 12);
  }
  return out;
}
export function distributePositions(count: number, start: Vec2, end: Vec2): Vec2[] {
  if (count <= 0) return [];
  if (count === 1) return [{ ...start }];
  return Array.from({ length: count }, (_, i) => {
    const u = i / (count - 1);
    return { x: start.x + (end.x - start.x) * u, y: start.y + (end.y - start.y) * u };
  });
}
