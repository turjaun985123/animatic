// Core drawing primitives for "The Night the Ocean Borrowed the Sky".
import type { SceneNode, Track } from "@animatic/core";
import { scalarTrack, discreteTrack } from "@animatic/core";

export const W = 1920;
export const H = 1080;
export const FPS = 24;

export type AnyBuilder = {
  addNode(n: unknown): unknown;
  addTracks(t: Track[]): unknown;
};

export function rng(seed: number | string): () => number {
  let s = typeof seed === "number" ? seed >>> 0 : 7;
  if (typeof seed === "string") for (const ch of seed) s = (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0;
  s = (s || 1) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function shape(id: string, kind: string, opts: Record<string, unknown>, transform?: Record<string, unknown>, extra: Record<string, unknown> = {}): SceneNode {
  return {
    id, type: "shape",
    shape: { kind, points: (opts["points"] as Array<[number, number]>) ?? [], ...opts },
    ...(transform ? { transform } : {}), ...extra,
  } as unknown as SceneNode;
}

export function rect(id: string, x: number, y: number, w: number, h: number, fill: string, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "rect", { points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill }, undefined, extra);
}

export function poly(id: string, pts: Array<[number, number]>, fill: string, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "polygon", { points: pts, fill }, undefined, extra);
}

export function line(id: string, pts: Array<[number, number]>, stroke: string, strokeWidth = 3, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "polyline", { points: pts, fill: stroke, strokeWidth }, undefined, extra);
}

export function ell(id: string, cx: number, cy: number, rx: number, ry: number, fill: string, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "ellipse", { points: [], rx, ry, fill }, { x: cx, y: cy }, extra);
}

export function grad(id: string, x: number, y: number, w: number, h: number, stops: Array<[number, string]>, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "rect", {
    points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
    fillGradient: { kind: "linear", from: [x, y], to: [x, y + h], stops: stops.map(([at, color]) => ({ at, color })) },
  }, undefined, extra);
}

export function radial(id: string, cx: number, cy: number, r: number, stops: Array<[number, string]>, extra: Record<string, unknown> = {}): SceneNode {
  return shape(id, "ellipse", {
    points: [], rx: r, ry: r,
    fillGradient: { kind: "radial", center: [cx, cy], radius: r, stops: stops.map(([at, color]) => ({ at, color })) },
  }, { x: cx, y: cy }, extra);
}

export function grp(id: string, children: SceneNode[], extra: Record<string, unknown> = {}, transform: Record<string, unknown> = {}): SceneNode {
  return { id, type: "group", children, transform, ...extra } as unknown as SceneNode;
}

export function kf(target: string, keys: Array<[number, number | string | boolean]>, extra: Record<string, unknown> = {}): Track {
  const isNum = typeof keys[0]![1] === "number";
  const mapped = keys.map(([t, v]) => ({ t, v }));
  if (isNum) return scalarTrack(target, mapped as Array<{ t: number; v: number }>, extra as never) as unknown as Track;
  return discreteTrack(target, mapped as Array<{ t: number; v: string | boolean }>, extra as never) as unknown as Track;
}

/** Camera move with exact start/end framing [x, y, zoom, rot]. */
export function cameraTracks(tracks: Track[], from: number[], to: number[], dur: number, ease = "cubicInOut"): void {
  const [x0, y0, z0, r0] = from as [number, number, number, number];
  const [x1, y1, z1, r1] = to as [number, number, number, number];
  const keys = (a: number, b: number) => [{ t: 0, v: a, ease }, { t: dur, v: b }];
  tracks.push(scalarTrack("camera.x", keys(x0, x1) as never) as unknown as Track);
  tracks.push(scalarTrack("camera.y", keys(y0, y1) as never) as unknown as Track);
  tracks.push(scalarTrack("camera.zoom", keys(z0, z1) as never) as unknown as Track);
  if (r0 !== 0 || r1 !== 0) tracks.push(scalarTrack("camera.rot", keys(r0, r1) as never) as unknown as Track);
}

/** Overlay fade helper: 0 = clear, 1 = solid colour. */
export function addOverlayFade(b: AnyBuilder, tracks: Track[], dur: number, keys: Array<[number, number]>, color = "#000000"): void {
  b.addNode({ id: "overlay", type: "overlay" } as never);
  tracks.push(scalarTrack("overlay.opacity", keys.map(([t, v]) => ({ t, v })) as never) as unknown as Track);
  tracks.push({ target: "overlay.color", kind: "color", keys: [{ t: 0, v: color }] } as unknown as Track);
  void dur;
}

/** Light node helper. */
export function light(b: AnyBuilder, id: string, opts: { x: number; y: number; color: string; intensity?: number; radius?: number; kind?: string; mode?: string; softness?: number }): void {
  b.addNode({
    id, type: "light", transform: { x: opts.x, y: opts.y },
    light: {
      kind: opts.kind ?? "point", color: opts.color, intensity: opts.intensity ?? 0.5,
      radius: opts.radius ?? 600, spread: Math.PI / 3, direction: -Math.PI / 2,
      softness: opts.softness ?? 0.7, mode: opts.mode ?? "screen",
    },
  } as never);
}

/** Particles node helper (emitter is a raw ParticlesEmitterDef). */
export function particles(b: AnyBuilder, id: string, emitter: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
  const base = {
    kind: "point", x: 0, y: 0, rate: 20, lifetime: [0.5, 1.2], speed: [10, 60], spread: Math.PI * 2,
    gravity: 0, drag: 0.2, turbulence: 0, size: [2, 5], colors: ["#ffffff"], shape: "circle", seed: id,
  };
  b.addNode({ id, type: "particles", emitter: { ...base, ...emitter }, ...extra } as never);
}
