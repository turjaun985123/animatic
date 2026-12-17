#!/usr/bin/env tsx
/**
 * Poster/thumbnail generator for the yamdoot short.
 * Renders the finished scene (out/scene.json) at dramatic moments and lays
 * screen-space Bangla title/hook text over it (captions stripped).
 * Outputs out/thumbnail-{a,b,c}.png at 1080x1920; pick one as
 * out/thumbnail.png (main). B = strongest hook, A = title-first, C = dawn ending.
 * Usage: npx tsx projects/yamdoot-vs-kerani/thumbnail.ts   (after build.ts)
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseScene, renderFrame } from "@animatic/core";
import { renderFrameToCanvas, canvasToPng } from "@animatic/render";

const here = dirname(fileURLToPath(import.meta.url));
type RawNode = Record<string, unknown>;
const raw = JSON.parse(await readFile(join(here, "out", "scene.json"), "utf8")) as Record<string, unknown>;

function stripCaptions(nodes: RawNode[]): RawNode[] {
  return nodes.filter((n) => {
    if (n["type"] === "text" && ["caption1", "caption2", "punchline"].includes(String(n["id"]))) return false;
    if (Array.isArray(n["children"])) n["children"] = stripCaptions(n["children"] as RawNode[]);
    return true;
  });
}
function bar(id: string, y0: number, y1: number): RawNode {
  return { id, type: "shape", shape: { kind: "rect", points: [[0, y0], [1080, y0], [1080, y1], [0, y1]], fill: "#0B1020" }, opacity: 0.88, transform: { x: 0, y: 0, rot: 0 }, z: 900 };
}
function text(id: string, txt: string, y: number, size: number, fill: string): RawNode {
  return { id, type: "text", text: txt, transform: { x: 540, y, rot: 0 }, fontSize: size, fill, align: "center", fontFamily: "Noto Sans Bengali", weight: "bold", screenSpace: true, z: 999 };
}
async function variant(name: string, t: number, extra: RawNode[]): Promise<void> {
  const clone = structuredClone(raw) as Record<string, unknown>;
  clone["nodes"] = [...stripCaptions(clone["nodes"] as RawNode[]), ...extra];
  const scene = parseScene(clone);
  const png = await canvasToPng(renderFrameToCanvas(renderFrame(scene, t), { width: 1080, height: 1920 }));
  await writeFile(join(here, "out", `thumbnail-${name}.png`), png);
  console.log(`[thumbnail-${name}] t=${t} bytes=${png.length}`);
}
await variant("a", 4.5, [
  bar("thumb-top", 290, 605),
  text("thumb-title1", "যমদূত বনাম", 150, 88, "#FFFFFF"),
  text("thumb-title2", "সরকারি কেরানি", 258, 88, "#FFFFFF"),
  bar("thumb-bottom", 1725, 1920),
  text("thumb-hook", "মৃত্যুর পরোয়ানা… ফাইল চাইছে!", 1822, 56, "#FDE047"),
]);
await variant("b", 4.5, [
  bar("thumb-top", 290, 645),
  text("thumb-title", "মৃত্যু অনিবার্য!", 165, 104, "#FDE047"),
  text("thumb-sub", "পরোয়ানা দেখান। সিল কই?", 290, 60, "#FFFFFF"),
  bar("thumb-bottom", 1765, 1920),
  text("thumb-hook", "যমদূত বনাম সরকারি কেরানি", 1842, 54, "#FFFFFF"),
]);
await variant("c", 67, [
  bar("thumb-top", 290, 585),
  text("thumb-title", "সূর্য উঠে গেল!", 155, 98, "#FDE047"),
  bar("thumb-bottom", 1735, 1920),
  text("thumb-hook", "যমদূত বনাম সরকারি কেরানি", 1812, 56, "#FFFFFF"),
  text("thumb-sub", "মৃত্যু অনিবার্য। তবে প্রক্রিয়া…", 1885, 44, "#FFFFFF"),
]);
console.log("[thumbnail] done -> out/thumbnail-{a,b,c}.png (copy the winner to out/thumbnail.png)");
