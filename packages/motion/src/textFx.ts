import { discreteTrack, evaluateEasing, scalarTrack, type SceneNode, type Track, type Vec2 } from "@animatic/core";
import { resolveFps, type GenOptions } from "./types.js";

export type KineticStyle = "pop" | "bounce" | "slide" | "typewriter";
export interface KineticTextOptions extends Omit<GenOptions, "style"> {
  at?: number; duration?: number; x?: number; y?: number;
  fontSize?: number; fill?: string; fontFamily?: string; weight?: string;
  stagger?: number; animation?: KineticStyle; screenSpace?: boolean;
}
export interface KineticTextResult { nodes: SceneNode[]; tracks: Track[]; duration: number }
/**
 * Kinetic typography: per-word pop/bounce/slide nodes, or a typewriter
 * single node whose text grows char by char (discrete text track).
 */
export function kineticText(id: string, text: string, opts: KineticTextOptions = {}): KineticTextResult {
  const at = opts.at ?? 0;
  const fps = resolveFps(opts);
  const fontSize = opts.fontSize ?? 48;
  const x0 = opts.x ?? 540, y = opts.y ?? 400;
  const style = opts.animation ?? "pop";
  const stagger = opts.stagger ?? 0.14;
  const fill = opts.fill ?? "#ffffff";
  if (style === "typewriter") {
    const charsPerSec = 14;
    const node: SceneNode = {
      id, type: "text", text: "", fontSize, fill, align: "center",
      ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
      ...(opts.weight ? { weight: opts.weight } : {}),
      ...(opts.screenSpace ? { screenSpace: true } : {}),
      transform: { x: x0, y },
    } as unknown as SceneNode;
    const chars = [...text];
    const keys = chars.map((_, i) => ({ t: at + i / charsPerSec, v: chars.slice(0, i + 1).join("") }));
    const duration = (chars.length / charsPerSec) + 0.3;
    const tracks: Track[] = [
      discreteTrack(`${id}.text`, [{ t: at, v: "" }, ...keys]) as unknown as Track,
      discreteTrack(`${id}.visible`, [{ t: at, v: true }]) as unknown as Track,
    ];
    void fps;
    return { nodes: [node], tracks, duration };
  }
  const words = text.split(/\s+/).filter(Boolean);
  const spaceW = fontSize * 0.42;
  const widths = words.map((w) => [...w].length * fontSize * 0.58);
  const total = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, words.length - 1);
  let cursor = x0 - total / 2;
  const nodes: SceneNode[] = [];
  const tracks: Track[] = [];
  const wordDur = 0.45;
  words.forEach((word, i) => {
    const nid = `${id}-w${i}`;
    const wx = cursor + widths[i]! / 2;
    const startT = at + i * stagger;
    nodes.push({
      id: nid, type: "text", text: word, fontSize, fill, align: "center",
      ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
      ...(opts.weight ? { weight: opts.weight } : {}),
      ...(opts.screenSpace ? { screenSpace: true } : {}),
      transform: { x: wx, y },
    } as unknown as SceneNode);
    if (style === "pop") {
      tracks.push(scalarTrack(`${nid}.scaleX`, [{ t: startT, v: 0, ease: "backOut" }, { t: startT + wordDur, v: 1 }]) as unknown as Track);
      tracks.push(scalarTrack(`${nid}.scaleY`, [{ t: startT, v: 0, ease: "backOut" }, { t: startT + wordDur, v: 1 }]) as unknown as Track);
      tracks.push(scalarTrack(`${nid}.opacity`, [{ t: startT, v: 0 }, { t: startT + 0.05, v: 1 }]) as unknown as Track);
    } else if (style === "bounce") {
      const keysX: Array<{ t: number; v: number }> = [];
      const keysY: Array<{ t: number; v: number }> = [];
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const e = evaluateEasing("bounceOut", u, wordDur);
        keysX.push({ t: startT + u * wordDur, v: Math.max(0.01, e) });
        keysY.push({ t: startT + u * wordDur, v: Math.max(0.01, e) });
      }
      tracks.push(scalarTrack(`${nid}.scaleX`, keysX) as unknown as Track);
      tracks.push(scalarTrack(`${nid}.scaleY`, keysY) as unknown as Track);
    } else {
      // slide
      tracks.push(scalarTrack(`${nid}.x`, [{ t: startT, v: wx + 180, ease: "cubicOut" }, { t: startT + wordDur, v: wx }]) as unknown as Track);
      tracks.push(scalarTrack(`${nid}.opacity`, [{ t: startT, v: 0 }, { t: startT + wordDur * 0.6, v: 1 }]) as unknown as Track);
    }
    cursor += widths[i]! + spaceW;
  });
  const duration = at + words.length * stagger + wordDur;
  return { nodes, tracks, duration };
}
export function textOnPathNode(id: string, text: string, path: Array<[number, number]>, opts: KineticTextOptions = {}): SceneNode {
  return {
    id, type: "text", text, fontSize: opts.fontSize ?? 40, fill: opts.fill ?? "#ffffff", align: "left",
    ...(opts.fontFamily ? { fontFamily: opts.fontFamily } : {}),
    ...(opts.weight ? { weight: opts.weight } : {}),
    ...(opts.screenSpace ? { screenSpace: true } : {}),
    path,
  } as unknown as SceneNode;
}
export type { Vec2 };
