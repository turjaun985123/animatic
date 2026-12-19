import type { SceneBuilder } from "@animatic/core";
import { makeProp } from "@animatic/assets";

/** Midnight clerk's room dressing: window/moon, wall clock, files, portrait, fog, lamp, table. */
export function addRoomDressing(builder: SceneBuilder, _W: number, _H: number): void {
// --- scene dressing: midnight clerk's room ---
const rectN = (id: string, x: number, y: number, w: number, h: number, fill: string, z: number, stroke?: string, sw?: number) =>
  ({ id, type: "shape", z, shape: { kind: "rect", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, ...(stroke ? { stroke, strokeWidth: sw ?? 4 } : {}) } } as never);
const ellN = (id: string, x: number, y: number, rx: number, ry: number, fill: string, z: number, opacity?: number) =>
  ({ id, type: "shape", z, opacity, shape: { kind: "ellipse", points: [], rx, ry, fill }, transform: { x, y } } as never);
const lineN = (id: string, pts: Array<[number, number]>, color: string, wdt: number, z: number) =>
  ({ id, type: "shape", z, shape: { kind: "line", points: pts, stroke: color, strokeWidth: wdt } } as never);
// window with moon + stars (sunrise disc rises here at dawn)
builder.addNode(rectN("winFrame", 700, 205, 285, 620, "#0b1220", -80, "#1f2937", 10));
builder.addNode(rectN("winSky", 714, 219, 257, 592, "#16233d", -79));
builder.addNode(ellN("moon", 905, 300, 42, 42, "#f8ecd0", -78));
[[740, 280], [785, 360], [725, 450], [830, 260], [950, 420], [880, 520], [760, 600], [920, 650]].forEach(([sx, sy], i) =>
  builder.addNode(ellN(`star${i}`, sx!, sy!, 4, 4, "#e2e8f0", -78)));
builder.addNode(lineN("winBarV", [[842, 219], [842, 811]], "#0f172a", 8, -77));
builder.addNode(lineN("winBarH", [[714, 500], [971, 500]], "#0f172a", 8, -77));
builder.addNode(ellN("sunrise", 845, 775, 36, 36, "#fbbf24", -78));
// wall clock with animated hands
builder.addNode(ellN("clockFace", 175, 430, 80, 80, "#f8fafc", -75));
builder.addNode(ellN("clockRim", 175, 430, 80, 80, "transparent", -74));
builder.group("clockHour", { x: 175, y: 430 }, [lineN("hourHand", [[0, 12], [0, -42]], "#111827", 9, 0) as never]);
builder.group("clockMin", { x: 175, y: 430 }, [lineN("minHand", [[0, 14], [0, -62]], "#111827", 5, 0) as never]);
builder.addNode(ellN("clockDot", 175, 430, 8, 8, "#111827", -73));
// files shelf (the clerk's kingdom)
builder.addNode(rectN("shelf1", 55, 718, 310, 18, "#5b3a1e", -70));
["#b91c1c", "#1d4ed8", "#15803d", "#d97706", "#7c3aed"].forEach((c, i) =>
  builder.addNode(rectN(`file${i}`, 72 + i * 58, 626, 46, 92, c, -71, "#00000055", 2)));
builder.addNode(rectN("shelf2", 55, 958, 310, 16, "#5b3a1e", -70));
["#0f766e", "#9d174d", "#92400e", "#334155"].forEach((c, i) =>
  builder.addNode(rectN(`book${i}`, 78 + i * 66, 884, 52, 74, c, -71, "#00000055", 2)));
// framed portrait
builder.addNode(rectN("picFrame", 400, 290, 180, 220, "#713f12", -75, "#451a03", 6));
builder.addNode(rectN("picInner", 414, 304, 152, 192, "#1e293b", -74));
builder.addNode(ellN("picHead", 490, 385, 40, 50, "#94a3b8", -73));
builder.addNode({ id: "picShoulders", type: "shape", z: -73, shape: { kind: "polygon", points: [[440, 496], [540, 496], [522, 432], [458, 432]], fill: "#64748b" } } as never);
// door with spill of light (where yamdoot entered)
builder.addNode(rectN("door", 28, 980, 165, 470, "#111827", -72, "#374151", 6));
builder.addNode({ id: "doorGlow", type: "shape", z: -60, opacity: 0.28, shape: { kind: "polygon", points: [[193, 1010], [430, 1450], [193, 1450]], fill: "#f59e0b" } } as never);
// rug + fog
builder.addNode(ellN("rug", 540, 1468, 470, 58, "#7f1d1d", -85));
builder.addNode(ellN("fog1", 250, 1405, 280, 38, "#e5e7eb", -15, 0.13));
builder.addNode(ellN("fog2", 810, 1425, 330, 44, "#e5e7eb", -15, 0.11));
builder.addNode(ellN("fogFg", 540, 1530, 580, 48, "#e5e7eb", 30, 0.07));
// hanging lamp + glow
builder.addNode(lineN("lampCord", [[540, 0], [540, 360]], "#111827", 5, -61));
builder.addNode(ellN("lampGlow", 540, 430, 200, 130, "#fbbf24", -62, 0.10));
const lampNode = makeProp("lamp", { id: "lamp1", x: 540, y: 440, scale: 3 });
(lampNode as unknown as { z?: number }).z = -58;
builder.addNode(lampNode as never);
// table with papers between the characters
const tableNode = makeProp("table", { id: "table1", x: 540, y: 1412, scale: 2.4 });
(tableNode as unknown as { z?: number }).z = 5;
builder.addNode(tableNode as never);
builder.addNode(rectN("paper1", 468, 1384, 96, 10, "#ffffff", 6, "#9ca3af", 1));
builder.addNode(rectN("paper2", 520, 1376, 84, 9, "#fefce8", 6, "#9ca3af", 1));
builder.addNode(ellN("inkPot", 612, 1388, 10, 12, "#1e3a8a", 6));

}
