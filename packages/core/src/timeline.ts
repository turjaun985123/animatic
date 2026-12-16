import type { Clip, Marker, SceneDocument } from "./schemas.js";
import type { Track } from "./tracks.js";

export type TimeRef = number | { at: string } | string;
export function resolveTime(scene: Pick<SceneDocument, "markers" | "clips">, ref: TimeRef | undefined, fallback = 0): number {
  if (ref === undefined) return fallback;
  if (typeof ref === "number") return ref;
  const label = typeof ref === "string" ? ref : ref.at;
  const marker = scene.markers.find((m) => m.name === label);
  if (marker) return marker.t;
  const clip = scene.clips.find((c) => c.label === label || c.name === label || c.id === label);
  if (clip) return clip.start;
  throw new Error(`Unknown marker/label "${label}". Known markers: ${scene.markers.map((m) => m.name).join(", ") || "(none)"}`);
}
export function markerAt(scene: SceneDocument, name: string): number { return resolveTime(scene, { at: name }); }
export function addMarker(scene: SceneDocument, name: string, t: number): Marker {
  const existing = scene.markers.find((m) => m.name === name);
  if (existing) { existing.t = t; return existing; }
  const m = { name, t }; scene.markers.push(m); scene.markers.sort((a, b) => a.t - b.t); return m;
}
export function sceneEnd(scene: SceneDocument): number {
  let end = scene.duration;
  for (const tr of scene.tracks) for (const k of tr.keys as Array<{ t: number }>) end = Math.max(end, k.t);
  for (const c of scene.clips) end = Math.max(end, c.start + c.duration);
  for (const d of scene.dialogue) end = Math.max(end, d.end ?? d.start);
  return end;
}
/** Effective window of a clip including nested parents (offsets accumulate). */
export function clipWindow(scene: SceneDocument, clip: Clip): { start: number; end: number } {
  let start = clip.start;
  let cur: Clip | undefined = clip;
  const seen = new Set<string>();
  while (cur?.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = scene.clips.find((c) => c.id === cur!.parentId);
    if (!parent) break;
    start += parent.start; cur = parent;
  }
  return { start, end: start + clip.duration };
}
/** Tracks active at time t, with clip-local time. Tracks with clipId only count inside their clip window. */
export function activeTracksAt(scene: SceneDocument, t: number): Array<{ track: Track; localT: number }> {
  const out: Array<{ track: Track; localT: number }> = [];
  const clipById = new Map(scene.clips.map((c) => [c.id, c]));
  for (const raw of scene.tracks) {
    const track = raw as unknown as Track;
    if (track.clipId) {
      const clip = clipById.get(track.clipId);
      if (!clip) continue;
      const w = clipWindow(scene, clip);
      if (t < w.start || t > w.end) continue;
      out.push({ track, localT: t - w.start });
    } else out.push({ track, localT: t });
  }
  return out;
}
export function makeClip(id: string, start: number, duration: number, extra: Partial<Clip> = {}): Clip {
  return { id, start, duration, ...extra };
}
