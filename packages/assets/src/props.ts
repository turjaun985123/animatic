import type { SceneNode } from "@animatic/core";

export const PROP_KINDS = ["ball", "box", "pointer", "microphone", "chair", "table", "lamp", "heart", "star", "arrow", "coin", "tree"] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export interface PropOptions { x?: number; y?: number; scale?: number; color?: string; id?: string }
function group(id: string, x: number, y: number, s: number, children: SceneNode[]): SceneNode {
  return { id, type: "group", transform: { x, y, scaleX: s, scaleY: s }, children } as SceneNode;
}
function shape(id: string, kind: string, points: Array<[number, number]>, fill: string, extra: Record<string, unknown> = {}): SceneNode {
  return { id, type: "shape", shape: { kind, points, fill, ...extra } } as unknown as SceneNode;
}
export function makeProp(kind: PropKind, opts: PropOptions = {}): SceneNode {
  const id = opts.id ?? `prop-${kind}`;
  const x = opts.x ?? 0, y = opts.y ?? 0, s = opts.scale ?? 1;
  const c = opts.color;
  switch (kind) {
    case "ball": return group(id, x, y, s, [shape(`${id}-b`, "ellipse", [], c ?? "#ef4444", { rx: 22, ry: 22 })]);
    case "box": return group(id, x, y, s, [
      shape(`${id}-s`, "rect", [[-24, -20], [24, -20], [24, 20], [-24, 20]], c ?? "#b45309"),
      shape(`${id}-tape`, "rect", [[-3, -20], [3, -20], [3, 20], [-3, 20]], "#92400e"),
    ]);
    case "pointer": return group(id, x, y, s, [shape(`${id}-stick`, "line", [[0, 26], [20, -28]], "#1f2937", { stroke: c ?? "#1f2937", strokeWidth: 5 })]);
    case "microphone": return group(id, x, y, s, [
      shape(`${id}-head`, "ellipse", [], "#374151", { rx: 13, ry: 16 }),
      shape(`${id}-handle`, "line", [[0, 12], [6, 34]], "#111827", { stroke: "#111827", strokeWidth: 7 }),
    ]);
    case "chair": return group(id, x, y, s, [
      shape(`${id}-seat`, "rect", [[-22, 2], [22, 2], [22, 9], [-22, 9]], c ?? "#92400e"),
      shape(`${id}-back`, "rect", [[-22, -30], [-14, -30], [-14, 4], [-22, 4]], c ?? "#92400e"),
      shape(`${id}-leg1`, "line", [[-18, 9], [-18, 30]], "#78350f", { stroke: "#78350f", strokeWidth: 5 }),
      shape(`${id}-leg2`, "line", [[18, 9], [18, 30]], "#78350f", { stroke: "#78350f", strokeWidth: 5 }),
    ]);
    case "table": return group(id, x, y, s, [
      shape(`${id}-top`, "rect", [[-42, -6], [42, -6], [42, 2], [-42, 2]], c ?? "#92400e"),
      shape(`${id}-leg1`, "line", [[-36, 2], [-36, 30]], "#78350f", { stroke: "#78350f", strokeWidth: 6 }),
      shape(`${id}-leg2`, "line", [[36, 2], [36, 30]], "#78350f", { stroke: "#78350f", strokeWidth: 6 }),
    ]);
    case "lamp": return group(id, x, y, s, [
      shape(`${id}-shade`, "polygon", [[-16, -22], [16, -22], [24, 2], [-24, 2]], c ?? "#f59e0b"),
      shape(`${id}-stem`, "line", [[0, 2], [0, 26]], "#374151", { stroke: "#374151", strokeWidth: 5 }),
      shape(`${id}-base`, "rect", [[-12, 24], [12, 24], [12, 30], [-12, 30]], "#374151"),
    ]);
    case "heart": return group(id, x, y, s, [shape(`${id}-h`, "path", [[0, 14], [-16, -2], [-10, -14], [0, -6], [10, -14], [16, -2]], c ?? "#ef4444")]);
    case "star": {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 === 0 ? 22 : 9; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      return group(id, x, y, s, [shape(`${id}-s`, "polygon", pts, c ?? "#facc15")]);
    }
    case "arrow": return group(id, x, y, s, [shape(`${id}-a`, "polygon", [[-24, -6], [6, -6], [6, -14], [24, 0], [6, 14], [6, 6], [-24, 6]], c ?? "#2563eb")]);
    case "coin": return group(id, x, y, s, [
      shape(`${id}-c`, "ellipse", [], c ?? "#f59e0b", { rx: 18, ry: 18 }),
      shape(`${id}-inner`, "ellipse", [], "#fbbf24", { rx: 12, ry: 12 }),
    ]);
    case "tree": return group(id, x, y, s, [
      shape(`${id}-trunk`, "rect", [[-5, 0], [5, 0], [5, 26], [-5, 26]], "#78350f"),
      shape(`${id}-top`, "ellipse", [], c ?? "#16a34a", { rx: 24, ry: 28 }),
    ]);
  }
}
export function listProps(): PropKind[] { return [...PROP_KINDS]; }
