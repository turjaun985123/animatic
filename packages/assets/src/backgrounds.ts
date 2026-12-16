import type { SceneNode } from "@animatic/core";

export type BackgroundKind = "studio" | "outdoors" | "room" | "stage";
export const BACKGROUND_KINDS: BackgroundKind[] = ["studio", "outdoors", "room", "stage"];
function rectNode(id: string, x: number, y: number, w: number, h: number, fill: string, z = -100): SceneNode {
  return { id, type: "shape", z, shape: { kind: "rect", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill } } as SceneNode;
}
function ellipseNode(id: string, x: number, y: number, rx: number, ry: number, fill: string, z = -90): SceneNode {
  return { id, type: "shape", z, shape: { kind: "ellipse", points: [], rx, ry, fill }, transform: { x, y } } as unknown as SceneNode;
}
function polyNode(id: string, points: Array<[number, number]>, fill: string, z = -95): SceneNode {
  return { id, type: "shape", z, shape: { kind: "polygon", points: [...points], fill } } as SceneNode;
}
export function makeBackground(kind: BackgroundKind, idPrefix: string, w: number, h: number, opts: { skyTop?: string; skyBottom?: string; ground?: string } = {}): SceneNode[] {
  const horizon = h * 0.72;
  switch (kind) {
    case "studio": return [
      rectNode(`${idPrefix}-wall`, 0, 0, w, horizon, opts.skyTop ?? "#dbeafe", -100),
      rectNode(`${idPrefix}-floor`, 0, horizon, w, h - horizon, opts.ground ?? "#94a3b8", -99),
      rectNode(`${idPrefix}-floorline`, 0, horizon - 3, w, 3, "#64748b", -98),
    ];
    case "outdoors": return [
      rectNode(`${idPrefix}-sky`, 0, 0, w, horizon, opts.skyTop ?? "#7dd3fc", -100),
      ellipseNode(`${idPrefix}-sun`, w * 0.82, h * 0.16, w * 0.055, w * 0.055, "#fde047", -96),
      ellipseNode(`${idPrefix}-cloud1`, w * 0.22, h * 0.14, w * 0.09, h * 0.035, "#ffffff", -97),
      ellipseNode(`${idPrefix}-cloud2`, w * 0.55, h * 0.10, w * 0.07, h * 0.028, "#ffffff", -97),
      polyNode(`${idPrefix}-hill1`, [[0, horizon], [w * 0.3, horizon - h * 0.14], [w * 0.62, horizon], [w * 0.62, horizon + 4], [0, horizon + 4]], "#4ade80", -95),
      polyNode(`${idPrefix}-hill2`, [[w * 0.45, horizon + 2], [w * 0.75, horizon - h * 0.10], [w, horizon + 2], [w, horizon + 6], [w * 0.45, horizon + 6]], "#22c55e", -94),
      rectNode(`${idPrefix}-ground`, 0, horizon, w, h - horizon, opts.ground ?? "#16a34a", -93),
    ];
    case "room": return [
      rectNode(`${idPrefix}-wall`, 0, 0, w, horizon, opts.skyTop ?? "#fde68a", -100),
      rectNode(`${idPrefix}-window`, w * 0.68, h * 0.12, w * 0.2, h * 0.3, "#bae6fd", -97),
      rectNode(`${idPrefix}-floor`, 0, horizon, w, h - horizon, opts.ground ?? "#b45309", -99),
      rectNode(`${idPrefix}-baseboard`, 0, horizon - h * 0.02, w, h * 0.02, "#92400e", -98),
    ];
    case "stage": return [
      rectNode(`${idPrefix}-curtainL`, 0, 0, w * 0.14, h, "#991b1b", -100),
      rectNode(`${idPrefix}-curtainR`, w * 0.86, 0, w * 0.14, h, "#991b1b", -100),
      rectNode(`${idPrefix}-backdrop`, w * 0.14, 0, w * 0.72, horizon, opts.skyTop ?? "#1e293b", -99),
      rectNode(`${idPrefix}-stagefloor`, 0, horizon, w, h - horizon, opts.ground ?? "#78350f", -98),
    ];
  }
}
export function backgroundKinds(): BackgroundKind[] { return [...BACKGROUND_KINDS]; }
