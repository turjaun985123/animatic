import type { Track } from "@animatic/core";
import type { Alignment } from "./aligners.js";
import { analyzeAudio, vadSegments } from "./dsp.js";
import type { DecodedAudio } from "./wav.js";

/** Scale an alignment's phoneme/word times to a new total duration (dubbing fallback). */
export function retimeAlignment(alignment: Alignment, newDuration: number): Alignment {
  const oldEnd = alignment.phonemes.length ? alignment.phonemes[alignment.phonemes.length - 1]!.end : alignment.duration;
  if (oldEnd <= 0) return alignment;
  const f = newDuration / oldEnd;
  return {
    ...alignment,
    duration: newDuration,
    phonemes: alignment.phonemes.map((p) => ({ ...p, start: p.start * f, end: p.end * f })),
    words: alignment.words.map((w) => ({ ...w, start: w.start * f, end: w.end * f })),
  };
}
const MOUTH_CHANNELS = ["mouth", "jaw", "lipWidth", "lipRound", "teeth", "blink", "gazeX", "gazeY", "brow"];
/**
 * Retime one character's mouth-family tracks inside [start,end] by `factor`
 * and shift that character's later tracks by the resulting delta.
 * Returns new tracks + delta (seconds added after the window).
 */
export function retimeDialogueTracks(tracks: Track[], charId: string, window: { start: number; end: number }, factor: number): { tracks: Track[]; delta: number } {
  const { start, end } = window;
  const newEnd = start + (end - start) * factor;
  const delta = newEnd - end;
  const inWindow = (t: number) => t >= start && t <= end;
  const out: Track[] = [];
  for (const tr of tracks) {
    const isChar = tr.target.startsWith(`${charId}.`);
    const suffix = tr.target.slice(charId.length + 1);
    const channel = suffix.includes(".") ? suffix.split(".")[0]! : suffix;
    const isMouthFamily = isChar && (MOUTH_CHANNELS.includes(channel) || tr.target === `${charId}.head.rot`);
    const keys = tr.keys as Array<{ t: number; v: unknown; ease?: unknown; hold?: boolean }>;
    if (!isMouthFamily) {
      out.push(tr);
      continue;
    }
    const newKeys = keys.map((k) => {
      if (k.t < start) return k;
      if (inWindow(k.t)) return { ...k, t: start + (k.t - start) * factor };
      return { ...k, t: k.t + delta };
    });
    out.push({ ...tr, keys: newKeys } as unknown as Track);
  }
  return { tracks: out, delta };
}
export interface DiarizationTurn { start: number; end: number; speaker: number }
interface SegmentFeature { start: number; end: number; vec: number[] }
/** Simple diarization: k-means over (mean pitch, MFCC-lite means, centroid) per VAD segment. */
export function diarize(audioInput: DecodedAudio, opts: { speakers?: number; seed?: number | string } = {}): DiarizationTurn[] {
  const k = Math.max(1, opts.speakers ?? 2);
  const features = analyzeAudio(audioInput);
  const vad = vadSegments(features);
  const segs: SegmentFeature[] = [];
  // Split long VAD segments into <=0.8s chunks before clustering: with
  // continuous speech a whole multi-speaker recording can be one VAD
  // segment, and per-segment features would average all speakers together.
  for (const seg of vad.segments) {
    const dur = seg.end - seg.start;
    const nChunks = Math.max(1, Math.ceil(dur / 0.8));
    for (let ci = 0; ci < nChunks; ci++) {
      const cStart = seg.start + (dur * ci) / nChunks;
      const cEnd = seg.start + (dur * (ci + 1)) / nChunks;
      const inSeg = features.filter((f) => f.t >= cStart && f.t < cEnd);
      if (!inSeg.length) continue;
      const voiced = inSeg.filter((f) => f.pitchVoiced);
      const meanPitch = voiced.length ? voiced.reduce((a, f) => a + f.pitch, 0) / voiced.length : 0;
      const mfccMean = [0, 1, 2].map((c) => inSeg.reduce((a, f) => a + (f.mfcc[c] ?? 0), 0) / inSeg.length);
      const centroid = inSeg.reduce((a, f) => a + f.centroid, 0) / inSeg.length;
      const vec = [Math.log(Math.max(20, meanPitch)) * 2, ...mfccMean.map((v) => v * 0.15), centroid / 2000];
      segs.push({ start: cStart, end: cEnd, vec });
    }
  }
  if (!segs.length || k === 1) return vad.segments.map((s) => ({ start: s.start, end: s.end, speaker: 0 }));
  // deterministic farthest-point init
  const centroids: number[][] = [segs[0]!.vec];
  while (centroids.length < k) {
    let bestIdx = 0, bestD = -Infinity;
    segs.forEach((s, i) => {
      let minD = Infinity;
      for (const c of centroids) { const d = dist(s.vec, c); minD = Math.min(minD, d); }
      if (minD > bestD) { bestD = minD; bestIdx = i; }
    });
    centroids.push(segs[bestIdx]!.vec);
  }
  const assign = Array.from({ length: segs.length }, () => 0);
  for (let iter = 0; iter < 24; iter++) {
    segs.forEach((s, i) => {
      let best = 0, bd = Infinity;
      centroids.forEach((c, ci) => { const d = dist(s.vec, c); if (d < bd) { bd = d; best = ci; } });
      assign[i] = best;
    });
    for (let ci = 0; ci < k; ci++) {
      const members = segs.filter((_, i) => assign[i] === ci);
      if (!members.length) continue;
      centroids[ci] = dim(members[0]!.vec.length, (d) => members.reduce((a, s) => a + s.vec[d]!, 0) / members.length);
    }
  }
  // order speakers by first appearance; merge adjacent same-speaker segments
  const order = new Map<number, number>();
  const turns: DiarizationTurn[] = [];
  segs.forEach((s, i) => {
    const raw = assign[i]!;
    if (!order.has(raw)) order.set(raw, order.size);
    const speaker = order.get(raw)!;
    const last = turns[turns.length - 1];
    if (last && last.speaker === speaker) last.end = s.end;
    else turns.push({ start: s.start, end: s.end, speaker });
  });
  return turns;
}
function dist(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i]! - b[i]!) ** 2;
  return Math.sqrt(s);
}
function dim(n: number, fn: (d: number) => number): number[] {
  return Array.from({ length: n }, (_, d) => fn(d));
}
