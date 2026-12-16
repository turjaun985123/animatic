import { scalarTrack, SimplexNoise, clampNum, smoothstep, type Track, type Vec2 } from "@animatic/core";
import type { GenOptions } from "./types.js";
import { resolveFps } from "./types.js";

export const ASPECT_PRESETS = {
  "16:9": { w: 1920, h: 1080 },
  "9:16": { w: 1080, h: 1920 },
  "1:1": { w: 1080, h: 1080 },
  "4:3": { w: 1440, h: 1080 },
} as const;
export type AspectPresetName = keyof typeof ASPECT_PRESETS;
export function aspectFor(name: string): { w: number; h: number } {
  const hit = (ASPECT_PRESETS as Record<string, { w: number; h: number }>)[name];
  if (hit) return hit;
  const m = name.match(/^(\d+):(\d+)$/);
  if (m) { const w = Number(m[1]), h = Number(m[2]); const scale = 1920 / Math.max(w, h); return { w: Math.round(w * scale), h: Math.round(h * scale) }; }
  throw new Error(`Unknown aspect "${name}". Presets: ${Object.keys(ASPECT_PRESETS).join(", ")} or "W:H"`);
}
export interface CameraFrameTarget { x: number; y: number; zoom: number }
export function frameBounds(bounds: { x: number; y: number; w: number; h: number }, canvasW: number, canvasH: number, marginFrac = 0.1): CameraFrameTarget {
  const needW = bounds.w * (1 + marginFrac * 2), needH = bounds.h * (1 + marginFrac * 2);
  const zoom = Math.min(canvasW / Math.max(1, needW), canvasH / Math.max(1, needH));
  return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2, zoom: clampNum(zoom, 0.05, 20) };
}
export function frameTwoCharacters(a: Vec2 & { r?: number }, b: Vec2 & { r?: number }, canvasW: number, canvasH: number, marginFrac = 0.1): CameraFrameTarget {
  const ra = a.r ?? 60, rb = b.r ?? 60;
  const x0 = Math.min(a.x - ra, b.x - rb), x1 = Math.max(a.x + ra, b.x + rb);
  const y0 = Math.min(a.y - 200, b.y - 200), y1 = Math.max(a.y, b.y);
  return frameBounds({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, canvasW, canvasH, marginFrac);
}
export function safeArea(canvasW: number, canvasH: number, frac = 0.05): { x: number; y: number; w: number; h: number } {
  return { x: canvasW * frac, y: canvasH * frac, w: canvasW * (1 - 2 * frac), h: canvasH * (1 - 2 * frac) };
}
interface CamState { x: number; y: number; zoom: number; rot: number }
function camTracks(cameraId: string, samples: Array<{ t: number } & CamState>): Track[] {
  return [
    scalarTrack(`${cameraId}.x`, samples.map((s) => ({ t: s.t, v: s.x }))) as unknown as Track,
    scalarTrack(`${cameraId}.y`, samples.map((s) => ({ t: s.t, v: s.y }))) as unknown as Track,
    scalarTrack(`${cameraId}.zoom`, samples.map((s) => ({ t: s.t, v: s.zoom }))) as unknown as Track,
    scalarTrack(`${cameraId}.rot`, samples.map((s) => ({ t: s.t, v: s.rot }))) as unknown as Track,
  ];
}
export interface CameraOptions extends GenOptions { from?: Partial<CamState>; duration?: number }
function sampleCam(duration: number, fps: number, fn: (t: number) => CamState): Array<{ t: number } & CamState> {
  const n = Math.max(1, Math.round(duration * fps));
  const out: Array<{ t: number } & CamState> = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; out.push({ t, ...fn(t) }); }
  return out;
}
export function cameraPan(cameraId: string, to: Partial<CamState>, opts: CameraOptions = {}): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 1;
  const from: CamState = { x: 640, y: 360, zoom: 1, rot: 0, ...(opts.from ?? {}) };
  const fps = resolveFps(opts);
  const tracks = camTracks(cameraId, sampleCam(duration, fps, (t) => {
    const u = smoothstep(0, duration, t);
    return {
      x: from.x + ((to.x ?? from.x) - from.x) * u, y: from.y + ((to.y ?? from.y) - from.y) * u,
      zoom: from.zoom + ((to.zoom ?? from.zoom) - from.zoom) * u, rot: from.rot + ((to.rot ?? from.rot) - from.rot) * u,
    };
  }));
  return { duration, tracks };
}
export function cameraFollow(cameraId: string, targetAt: (t: number) => Vec2, opts: CameraOptions & { damping?: number; lookAhead?: number; zoom?: number; offset?: Vec2 } = {}): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 3;
  const fps = resolveFps(opts);
  const damping = opts.damping ?? 4;
  const dt = 1 / fps;
  let cur: Vec2 = opts.from?.x !== undefined ? { x: opts.from.x, y: opts.from.y ?? 360 } : targetAt(0);
  const samples: Array<{ t: number } & CamState> = [];
  const n = Math.round(duration * fps);
  let prevT = targetAt(0);
  for (let i = 0; i <= n; i++) {
    const t = i * dt;
    const tp = targetAt(Math.max(0, t - dt));
    const tc = targetAt(t);
    const vel = dt > 0 ? { x: (tc.x - tp.x) / dt, y: (tc.y - tp.y) / dt } : { x: 0, y: 0 };
    void prevT; prevT = tc;
    const goal = { x: tc.x + vel.x * (opts.lookAhead ?? 0.25) + (opts.offset?.x ?? 0), y: tc.y + vel.y * (opts.lookAhead ?? 0.25) + (opts.offset?.y ?? 0) };
    const k = 1 - Math.exp(-damping * dt);
    if (i > 0) cur = { x: cur.x + (goal.x - cur.x) * k, y: cur.y + (goal.y - cur.y) * k };
    else cur = { ...goal };
    samples.push({ t, x: cur.x, y: cur.y, zoom: opts.zoom ?? opts.from?.zoom ?? 1, rot: opts.from?.rot ?? 0 });
  }
  return { duration, tracks: camTracks(cameraId, samples) };
}
export function cameraShake(cameraId: string, opts: CameraOptions & { amplitude?: number; duration?: number } = {}): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 0.5;
  const amp = opts.amplitude ?? 8;
  const noise = new SimplexNoise(opts.seed ?? 3);
  const from: CamState = { x: 640, y: 360, zoom: 1, rot: 0, ...(opts.from ?? {}) };
  const fps = resolveFps(opts);
  const tracks = camTracks(cameraId, sampleCam(duration, fps, (t) => {
    const env = 1 - t / duration;
    return {
      x: from.x + noise.noise1D(t * 28, 1) * amp * env,
      y: from.y + noise.noise1D(t * 31, 7) * amp * env,
      zoom: from.zoom, rot: noise.noise1D(t * 25, 13) * 0.01 * env,
    };
  }));
  return { duration, tracks };
}
export function whipPan(cameraId: string, to: Partial<CamState>, opts: CameraOptions = {}): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 0.35;
  const from: CamState = { x: 640, y: 360, zoom: 1, rot: 0, ...(opts.from ?? {}) };
  const fps = resolveFps(opts);
  const tracks = camTracks(cameraId, sampleCam(duration, fps, (t) => {
    const u = t / duration;
    const e = u < 0.5 ? 4 * u ** 3 : 1 - ((-2 * u + 2) ** 3) / 2;
    return { x: from.x + ((to.x ?? from.x) - from.x) * e, y: from.y + ((to.y ?? from.y) - from.y) * e, zoom: from.zoom + ((to.zoom ?? from.zoom) - from.zoom) * e, rot: from.rot };
  }));
  return { duration, tracks };
}
export function rackZoom(cameraId: string, zoomFrom: number, zoomTo: number, opts: CameraOptions = {}): { duration: number; tracks: Track[] } {
  return cameraPan(cameraId, { zoom: zoomTo }, { ...opts, from: { x: 640, y: 360, zoom: zoomFrom, rot: 0, ...(opts.from ?? {}) } });
}
// --- transitions (overlay node tracks) ---
export interface TransitionOutput { duration: number; tracks: Track[] }
function overlayTracks(overlayId: string, samples: Array<{ t: number; opacity: number; wipe: number; iris: number; slideX: number }>): Track[] {
  return [
    scalarTrack(`${overlayId}.opacity`, samples.map((s) => ({ t: s.t, v: s.opacity }))) as unknown as Track,
    scalarTrack(`${overlayId}.wipe`, samples.map((s) => ({ t: s.t, v: s.wipe }))) as unknown as Track,
    scalarTrack(`${overlayId}.iris`, samples.map((s) => ({ t: s.t, v: s.iris }))) as unknown as Track,
    scalarTrack(`${overlayId}.slideX`, samples.map((s) => ({ t: s.t, v: s.slideX }))) as unknown as Track,
  ];
}
export function transitionFade(overlayId: string, opts: GenOptions & { duration?: number; direction?: "in" | "out" | "through" } = {}): TransitionOutput {
  const duration = opts.duration ?? 0.6;
  const fps = resolveFps(opts);
  const n = Math.max(1, Math.round(duration * fps));
  const samples = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration; const u = t / duration;
    const opacity = opts.direction === "in" ? 1 - u : opts.direction === "through" ? Math.sin(Math.PI * u) : u;
    samples.push({ t, opacity, wipe: 0, iris: 0, slideX: 0 });
  }
  return { duration, tracks: overlayTracks(overlayId, samples) };
}
export function transitionWipe(overlayId: string, opts: GenOptions & { duration?: number } = {}): TransitionOutput {
  const duration = opts.duration ?? 0.6; const fps = resolveFps(opts);
  const n = Math.max(1, Math.round(duration * fps)); const samples = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; samples.push({ t, opacity: 0, wipe: t / duration, iris: 0, slideX: 0 }); }
  return { duration, tracks: overlayTracks(overlayId, samples) };
}
export function transitionIris(overlayId: string, opts: GenOptions & { duration?: number; close?: boolean } = {}): TransitionOutput {
  const duration = opts.duration ?? 0.6; const fps = resolveFps(opts);
  const n = Math.max(1, Math.round(duration * fps)); const samples = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; const u = t / duration; samples.push({ t, opacity: 0, wipe: 0, iris: opts.close ? 1 - u : u, slideX: 0 }); }
  return { duration, tracks: overlayTracks(overlayId, samples) };
}
export function transitionSlide(overlayId: string, opts: GenOptions & { duration?: number; width?: number } = {}): TransitionOutput {
  const duration = opts.duration ?? 0.6; const fps = resolveFps(opts); const width = opts.width ?? 1280;
  const n = Math.max(1, Math.round(duration * fps)); const samples = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; samples.push({ t, opacity: 0, wipe: 0, iris: 0, slideX: (1 - t / duration) * width }); }
  return { duration, tracks: overlayTracks(overlayId, samples) };
}
export function transitionCut(): TransitionOutput { return { duration: 0, tracks: [] }; }
export function generateTransition(name: string, overlayId: string, opts: GenOptions & { duration?: number } = {}): TransitionOutput {
  switch (name) {
    case "fade": return transitionFade(overlayId, opts);
    case "wipe": return transitionWipe(overlayId, opts);
    case "iris": return transitionIris(overlayId, opts);
    case "slide": return transitionSlide(overlayId, opts);
    case "cut": return transitionCut();
    default: throw new Error(`Unknown transition "${name}". Available: cut, fade, wipe, iris, slide`);
  }
}
export const TRANSITION_NAMES = ["cut", "fade", "wipe", "iris", "slide"] as const;
