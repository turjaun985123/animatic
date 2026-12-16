import { scalarTrack, SimplexNoise, clampNum, smoothstep, type Track, type Vec2 } from "@animatic/core";
import { cameraPan, type CameraOptions } from "./camera.js";
import { resolveFps, type GenOptions } from "./types.js";

export interface CamFrame { x: number; y: number; zoom: number; rot?: number }
/** Rule-of-thirds framing: place the subject at a thirds intersection. */
export function ruleOfThirdsFrame(subject: Vec2, canvas: { w: number; h: number }, opts: { rule?: "left" | "center" | "right"; zoom?: number; ahead?: number } = {}): CamFrame {
  const zoom = opts.zoom ?? 1;
  const viewW = canvas.w / zoom;
  const thirdX = opts.rule === "left" ? 1 / 3 : opts.rule === "right" ? 2 / 3 : 0.5;
  const x = subject.x + (0.5 - thirdX) * viewW + (opts.ahead ?? 0);
  return { x, y: subject.y, zoom };
}
/** Over-the-shoulder: camera behind/above the near character, subject large in frame. */
export function overTheShoulderFrame(shoulder: Vec2, subject: Vec2, canvas: { w: number; h: number }, opts: { zoom?: number } = {}): CamFrame {
  const zoom = opts.zoom ?? 1.6;
  const cx = shoulder.x + (subject.x - shoulder.x) * 0.72;
  const cy = shoulder.y + (subject.y - shoulder.y) * 0.66 - canvas.h / zoom * 0.08;
  return { x: cx, y: cy, zoom };
}
function camTrackList(cameraId: string, samples: Array<{ t: number } & CamFrame>): Track[] {
  return [
    scalarTrack(`${cameraId}.x`, samples.map((s) => ({ t: s.t, v: s.x }))) as unknown as Track,
    scalarTrack(`${cameraId}.y`, samples.map((s) => ({ t: s.t, v: s.y }))) as unknown as Track,
    scalarTrack(`${cameraId}.zoom`, samples.map((s) => ({ t: s.t, v: s.zoom }))) as unknown as Track,
    scalarTrack(`${cameraId}.rot`, samples.map((s) => ({ t: s.t, v: s.rot ?? 0 }))) as unknown as Track,
  ];
}
function sampleFrames(duration: number, fps: number, fn: (t: number) => CamFrame): Array<{ t: number } & CamFrame> {
  const n = Math.max(1, Math.round(duration * fps));
  const out: Array<{ t: number } & CamFrame> = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; out.push({ t, ...fn(t) }); }
  return out;
}
/**
 * Dolly zoom (Vertigo effect): camera dollies along the subject axis while
 * zoom compensates, holding subject size constant — background scale shifts.
 */
export function dollyZoomTracks(cameraId: string, opts: { subject: Vec2; from: CamFrame; zoomTo: number; duration?: number } & GenOptions): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 2;
  const fps = resolveFps(opts);
  const dirx = opts.from.x - opts.subject.x, diry = opts.from.y - opts.subject.y;
  const dist0 = Math.hypot(dirx, diry) || 1;
  const ux = dirx / dist0, uy = diry / dist0;
  const tracks = camTrackList(cameraId, sampleFrames(duration, fps, (t) => {
    const u = smoothstep(0, duration, t);
    const zoom = opts.from.zoom + (opts.zoomTo - opts.from.zoom) * u;
    const dist = dist0 * (opts.from.zoom / zoom);
    return { x: opts.subject.x + ux * dist, y: opts.subject.y + uy * dist, zoom, rot: opts.from.rot ?? 0 };
  }));
  return { duration, tracks };
}
export function craneTracks(cameraId: string, opts: { from: CamFrame; to: CamFrame; height?: number; duration?: number } & GenOptions): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 2;
  const fps = resolveFps(opts);
  const tracks = camTrackList(cameraId, sampleFrames(duration, fps, (t) => {
    const u = smoothstep(0, duration, t);
    const lift = Math.sin(u * Math.PI) * (opts.height ?? 120);
    return {
      x: opts.from.x + (opts.to.x - opts.from.x) * u,
      y: opts.from.y + (opts.to.y - opts.from.y) * u - lift,
      zoom: opts.from.zoom + (opts.to.zoom - opts.from.zoom) * u,
      rot: (opts.from.rot ?? 0) + ((opts.to.rot ?? 0) - (opts.from.rot ?? 0)) * u,
    };
  }));
  return { duration, tracks };
}
/** Orbit-in-2.5D: camera circles the subject (parallax layers sell the depth). */
export function orbitTracks(cameraId: string, opts: { center: Vec2; radius: number; startAngle?: number; endAngle?: number; zoom?: number; duration?: number } & GenOptions): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 3;
  const fps = resolveFps(opts);
  const a0 = opts.startAngle ?? 0, a1 = opts.endAngle ?? Math.PI * 0.5;
  const tracks = camTrackList(cameraId, sampleFrames(duration, fps, (t) => {
    const u = smoothstep(0, duration, t);
    const a = a0 + (a1 - a0) * u;
    return { x: opts.center.x + Math.cos(a) * opts.radius, y: opts.center.y + Math.sin(a) * opts.radius * 0.4, zoom: opts.zoom ?? 1.3, rot: 0 };
  }));
  return { duration, tracks };
}
/** Sustained handheld camera (small noise drift throughout, unlike impact shake). */
export function handheldTracks(cameraId: string, opts: { from?: Partial<CamFrame>; duration?: number; amplitude?: number; seed?: number | string } & GenOptions): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 3;
  const fps = resolveFps(opts);
  const amp = opts.amplitude ?? 5;
  const noise = new SimplexNoise(opts.seed ?? 9);
  const base: CamFrame = { x: 640, y: 360, zoom: 1, rot: 0, ...(opts.from ?? {}) };
  const tracks = camTrackList(cameraId, sampleFrames(duration, fps, (t) => ({
    x: base.x + noise.noise1D(t * 2.1, 3) * amp,
    y: base.y + noise.noise1D(t * 2.6, 17) * amp * 0.7,
    zoom: base.zoom * (1 + noise.noise1D(t * 1.7, 29) * 0.006),
    rot: noise.noise1D(t * 1.9, 43) * 0.008,
  })));
  return { duration, tracks };
}
/**
 * Focus pull proxy: quick zoom punch + iris pulse toward the pull target
 * (true per-layer DOF needs layered rendering; this is the camera/overlay
 * language of a focus change and is documented as such).
 */
export function focusPullTracks(cameraId: string, overlayId: string, opts: { from: CamFrame; to: CamFrame; duration?: number } & GenOptions): { duration: number; tracks: Track[] } {
  const duration = opts.duration ?? 0.8;
  const out = cameraPan(cameraId, opts.to, { duration, from: opts.from, fps: resolveFps(opts) });
  const mid = duration / 2;
  const irisKeys = [
    { t: 0, v: 0.85 }, { t: mid, v: 0.55 }, { t: duration, v: 0.85 },
  ];
  void irisKeys;
  out.tracks.push(scalarTrack(`${overlayId}.iris`, [
    { t: 0, v: 0.8 }, { t: mid, v: 0.45 }, { t: duration, v: 0.8 },
  ]) as unknown as Track);
  return out;
}
export interface DialogueSegmentForCut { start: number; end: number; speaker: string; speakerPos: Vec2; speakerHeadY?: number }
export interface ShotPlanEntry { start: number; end: number; kind: "wide" | "closeup"; speaker?: string; camera: CamFrame & { zoom: number } }
export interface AutoCutResult { shots: ShotPlanEntry[]; tracks: Track[]; violations: string[] }
/**
 * Auto-cut from dialogue beats: wide establishing, then shot/reverse-shot
 * closeups on each speaker (cut at line starts), wide again at joins.
 * Pure + seedable (no randomness). Also runs the 180-degree check.
 */
export function autoCutFromDialogue(cameraId: string, segments: DialogueSegmentForCut[], opts: { canvas: { w: number; h: number }; wide?: CamFrame; closeupZoom?: number; fps?: number; cutDuration?: number } & GenOptions): AutoCutResult {
  const fps = opts.fps ?? 30;
  const wide: CamFrame & { zoom: number } = opts.wide ?? { x: opts.canvas.w / 2, y: opts.canvas.h / 2, zoom: 1 };
  const closeZoom = opts.closeupZoom ?? 2.1;
  const shots: ShotPlanEntry[] = [];
  const tracks: Track[] = [];
  let cur: CamFrame & { zoom: number } = wide;
  const pushPan = (to: CamFrame & { zoom: number }, at: number, dur: number) => {
    const out = cameraPan(cameraId, to, { duration: dur, fps, from: cur });
    tracks.push(...out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + at })) } as unknown as Track)));
    cur = to;
  };
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  let lastEnd = 0;
  // establishing wide for the first beat
  shots.push({ start: 0, end: sorted[0]?.start ?? 0, kind: "wide", camera: wide });
  let prevSpeaker: string | null = null;
  for (const seg of sorted) {
    if (seg.start - lastEnd > 1.2 && prevSpeaker !== null) {
      shots.push({ start: lastEnd, end: seg.start, kind: "wide", camera: wide });
      pushPan(wide, lastEnd, opts.cutDuration ?? 0.08);
    }
    const headY = seg.speakerHeadY ?? seg.speakerPos.y - 160;
    const close: CamFrame & { zoom: number } = { x: seg.speakerPos.x, y: (seg.speakerPos.y + headY) / 2, zoom: closeZoom };
    shots.push({ start: seg.start, end: seg.end, kind: "closeup", speaker: seg.speaker, camera: close });
    if (prevSpeaker !== seg.speaker || shots.length > 1) pushPan(close, seg.start, opts.cutDuration ?? 0.08);
    prevSpeaker = seg.speaker;
    lastEnd = seg.end;
  }
  const violations = check180Rule(shots.map((s) => ({ camera: s.camera, axisA: sorted[0]?.speakerPos ?? { x: 0, y: 0 }, axisB: sorted[sorted.length - 1]?.speakerPos ?? { x: 100, y: 0 } })));
  return { shots, tracks, violations };
}
export interface Shot180 { camera: { x: number; y: number }; axisA: Vec2; axisB: Vec2 }
/** 180-degree-rule checker: flags consecutive shots whose camera side flips across the subject axis. */
export function check180Rule(shots: Shot180[]): string[] {
  const violations: string[] = [];
  const sideOf = (s: Shot180): number => {
    const ax = s.axisB.x - s.axisA.x, ay = s.axisB.y - s.axisA.y;
    const cross = ax * (s.camera.y - s.axisA.y) - ay * (s.camera.x - s.axisA.x);
    return Math.sign(cross);
  };
  for (let i = 1; i < shots.length; i++) {
    const a = sideOf(shots[i - 1]!), b = sideOf(shots[i]!);
    if (a !== 0 && b !== 0 && a !== b) violations.push(`180° rule crossed between shot ${i - 1} and shot ${i} (camera side flips across the subject axis)`);
  }
  return violations;
}
export { clampNum };
export type { CameraOptions };

export interface ParallaxLayer { id: string; depth: number; baseX: number }
/**
 * Parallax follow tracks: layer groups shift opposite the camera X by
 * depth * camera travel (depth 0 = locked to camera, 1 = world-locked).
 */
export function parallaxFollowTracks(cameraId: string, layers: ParallaxLayer[], cameraXAt: (t: number) => number, opts: { fps?: number; duration?: number } = {}): Track[] {
  const fps = resolveFps(opts);
  const duration = opts.duration ?? 4;
  const n = Math.max(1, Math.round(duration * fps));
  const cam0 = cameraXAt(0);
  const tracks: Track[] = [];
  for (const layer of layers) {
    const keys: Array<{ t: number; v: number }> = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * duration;
      keys.push({ t, v: layer.baseX - (cameraXAt(t) - cam0) * layer.depth });
    }
    tracks.push(scalarTrack(`${layer.id}.x`, keys) as unknown as Track);
  }
  void cameraId;
  return tracks;
}
