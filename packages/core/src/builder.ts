import { parseScene, type SceneDocument, type SceneNode, type CharacterDef } from "./schemas.js";
import { normalizeTransform, type Transform } from "./mat.js";
import type { Track } from "./tracks.js";
import { addMarker, makeClip } from "./timeline.js";

export interface SceneOptions { width?: number; height?: number; fps?: number; background?: string; backgroundTo?: string; name?: string; seed?: number | string; duration?: number }
export class SceneBuilder {
  private doc: SceneDocument;
  constructor(opts: SceneOptions = {}) {
    this.doc = {
      version: 2, name: opts.name ?? "scene", seed: opts.seed ?? 1,
      settings: {
        width: opts.width ?? 1280, height: opts.height ?? 720, fps: opts.fps ?? 30,
        background: { color: opts.background ?? "#ffffff", ...(opts.backgroundTo ? { gradientTo: opts.backgroundTo } : {}) },
      },
      duration: opts.duration ?? 0, nodes: [], tracks: [], clips: [], markers: [], dialogue: [], audioTracks: [], style: {},
    } as SceneDocument;
  }
  static create(opts: SceneOptions = {}): SceneBuilder { return new SceneBuilder(opts); }
  setBackground(color: string, gradientTo?: string): this { this.doc.settings.background = { color, ...(gradientTo ? { gradientTo } : {}) }; return this; }
  addNode(node: SceneNode): this { this.doc.nodes.push(node); return this; }
  group(id: string, transform: Partial<Transform> = {}, children: SceneNode[] = []): this {
    return this.addNode({ id, type: "group", transform: normalizeTransform(transform), children } as SceneNode);
  }
  shape(id: string, shape: Extract<SceneNode, { type: "shape" }>["shape"], transform: Partial<Transform> = {}): this {
    return this.addNode({ id, type: "shape", shape, transform: normalizeTransform(transform) } as SceneNode);
  }
  text(id: string, text: string, transform: Partial<Transform> = {}, extra: { fontSize?: number; fill?: string; align?: "left" | "center" | "right"; weight?: string; fontFamily?: string; screenSpace?: boolean } = {}): this {
    return this.addNode({ id, type: "text", text, fontSize: extra.fontSize ?? 24, fill: extra.fill ?? "#000000", align: extra.align ?? "left", ...(extra.weight ? { weight: extra.weight } : {}), ...(extra.fontFamily ? { fontFamily: extra.fontFamily } : {}), ...(extra.screenSpace ? { screenSpace: true } : {}), transform: normalizeTransform(transform) } as SceneNode);
  }
  character(id: string, def: CharacterDef, transform: Partial<Transform> = {}): this {
    return this.addNode({ id, type: "character", character: def, transform: normalizeTransform(transform) } as SceneNode);
  }
  camera(id = "camera", transform: Partial<Transform> = {}, zoom = 1): this {
    return this.addNode({ id, type: "camera", zoom, transform: normalizeTransform(transform) } as SceneNode);
  }
  addTrack(track: Track): this { this.doc.tracks.push(track as never); return this; }
  addTracks(tracks: Track[]): this { tracks.forEach((t) => this.addTrack(t)); return this; }
  marker(name: string, t: number): this { addMarker(this.doc, name, t); return this; }
  clip(id: string, start: number, duration: number, label?: string): this { this.doc.clips.push(makeClip(id, start, duration, label ? { label } : {})); return this; }
  dialogue(entry: SceneDocument["dialogue"][number]): this { this.doc.dialogue.push(entry); return this; }
  audio(src: string, start = 0, id?: string, gain?: number): this { this.doc.audioTracks.push({ id: id ?? `audio${this.doc.audioTracks.length}`, src, start, ...(gain !== undefined ? { gain } : {}) }); return this; }
  findNode(id: string): SceneNode | undefined {
    const walk = (nodes: SceneNode[]): SceneNode | undefined => { for (const n of nodes) { if (n.id === id) return n; if (n.type === "group") { const f = walk(n.children); if (f) return f; } } return undefined; };
    return walk(this.doc.nodes);
  }
  build(): SceneDocument { return parseScene(JSON.parse(JSON.stringify(this.doc))); }
  toJSON(): string { return JSON.stringify(this.build(), null, 2); }
}
export function createScene(opts: SceneOptions = {}): SceneBuilder { return new SceneBuilder(opts); }
