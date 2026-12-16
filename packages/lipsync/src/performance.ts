import { scalarTrack, discreteTrack, type Track } from "@animatic/core";
import { analyzeAudio, vadSegments, percentile, type AudioFrameFeatures } from "./dsp.js";
import { resample, type DecodedAudio } from "./wav.js";
import type { Alignment } from "./aligners.js";

export type PerformanceEventType = "emphasis" | "breath" | "questionTilt" | "blink" | "gazeShift";
export interface PerformanceEvent { t: number; type: PerformanceEventType; strength: number; end?: number }
export interface PerformanceOptions { seed?: number | string }
export function detectPerformance(audioInput: DecodedAudio, alignment?: Alignment, transcript?: string, opts: PerformanceOptions = {}): PerformanceEvent[] {
  void opts;
  const audio = audioInput.sampleRate === 22050 ? audioInput : { samples: resample(audioInput.samples, audioInput.sampleRate, 22050), sampleRate: 22050, channelCount: 1, duration: audioInput.duration };
  const features = analyzeAudio(audio);
  const vad = vadSegments(features);
  const events: PerformanceEvent[] = [];
  const rmsVals = features.map((f) => f.rms);
  const rmsHi = percentile(rmsVals, 80);
  const pitchVals = features.filter((f) => f.pitchVoiced).map((f) => f.pitch);
  const pitchHi = pitchVals.length ? percentile(pitchVals, 82) : 0;
  const inSpeech = (t: number) => vad.segments.some((s) => t >= s.start && t < s.end);
  // emphasis: local RMS/pitch peaks at least 250ms apart
  let lastEmph = -10;
  for (let i = 2; i < features.length - 2; i++) {
    const f = features[i]!;
    if (!inSpeech(f.t)) continue;
    const isRmsPeak = f.rms >= rmsHi && f.rms >= (features[i - 1]?.rms ?? 0) && f.rms >= (features[i + 1]?.rms ?? 0);
    const isPitchPeak = pitchHi > 0 && f.pitchVoiced && f.pitch >= pitchHi && f.pitch >= (features[i - 1]?.pitch ?? 0) && f.pitch >= (features[i + 1]?.pitch ?? 0);
    if ((isRmsPeak || isPitchPeak) && f.t - lastEmph > 0.25) {
      events.push({ t: f.t, type: "emphasis", strength: Math.min(1, 0.45 + f.rms / Math.max(1e-6, percentile(rmsVals, 98)) * 0.55) });
      lastEmph = f.t;
    }
  }
  // breaths/blinks in pauses >= 250ms between speech segments
  for (let i = 0; i + 1 < vad.segments.length; i++) {
    const gapStart = vad.segments[i]!.end, gapEnd = vad.segments[i + 1]!.start;
    if (gapEnd - gapStart >= 0.25) {
      events.push({ t: gapStart + 0.08, type: "breath", strength: Math.min(1, (gapEnd - gapStart) / 0.8), end: gapEnd });
      events.push({ t: gapStart + Math.min(0.3, (gapEnd - gapStart) * 0.4), type: "blink", strength: 1 });
    }
  }
  // question intonation: pitch rising into a sentence-final ? (or last 400ms of speech)
  const pitchTrend = (t0: number, t1: number): number => {
    const a = features.filter((f) => f.t >= t0 && f.t < (t0 + t1) / 2 && f.pitchVoiced).map((f) => f.pitch);
    const b = features.filter((f) => f.t >= (t0 + t1) / 2 && f.t <= t1 && f.pitchVoiced).map((f) => f.pitch);
    if (!a.length || !b.length) return 0;
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    return (mb - ma) / Math.max(1, ma);
  };
  const isQuestion = transcript?.trim().endsWith("?") ?? false;
  const speechEnd = vad.segments.length ? vad.segments[vad.segments.length - 1]!.end : 0;
  if (speechEnd > 0.5) {
    const rise = pitchTrend(Math.max(0, speechEnd - 0.45), speechEnd);
    if (isQuestion || rise > 0.12) events.push({ t: Math.max(0, speechEnd - 0.45), type: "questionTilt", strength: Math.min(1, 0.4 + rise * 2), end: speechEnd + 0.15 });
  }
  // gaze shifts between phrases (segment boundaries)
  vad.segments.forEach((s, i) => { if (i > 0) events.push({ t: s.start, type: "gazeShift", strength: (i % 2 === 0 ? 1 : -1) * 0.6 }); });
  if (alignment?.words.length) {
    for (const w of alignment.words) {
      if (/[.!?]$/.test(w.word) && w.end - w.start > 0.1 && gapAfter(vad, w.end)) {
        // sentence end blink already covered by breath; keep word emphasis if loud
      }
    }
  }
  return events.sort((a, b) => a.t - b.t);
}
function gapAfter(vad: ReturnType<typeof vadSegments>, t: number): boolean {
  return vad.segments.some((s) => s.start > t) || t > (vad.segments[vad.segments.length - 1]?.end ?? Infinity) - 0.3;
}
export function performanceTracks(charId: string, events: PerformanceEvent[], opts: { fps?: number; duration?: number; headBone?: string; enabled?: boolean } = {}): Track[] {
  if (opts.enabled === false) return [];
  const fps = opts.fps ?? 30;
  const headBone = opts.headBone ?? "head";
  const browKeys: Array<{ t: number; v: number }> = [{ t: 0, v: 0.3 }];
  const blinkKeys: Array<{ t: number; v: number }> = [{ t: 0, v: 0 }];
  const gazeKeys: Array<{ t: number; v: number }> = [{ t: 0, v: 0 }];
  const nodKeys: Array<{ t: number; v: number }> = [{ t: 0, v: 0 }];
  let gazeSide = 0.5;
  for (const ev of events) {
    const t = Math.max(0, ev.t);
    if (ev.type === "emphasis") {
      nodKeys.push({ t, v: 0 }, { t: t + 0.09, v: 0.16 * ev.strength }, { t: t + 0.22, v: -0.05 * ev.strength }, { t: t + 0.34, v: 0 });
      browKeys.push({ t, v: 0.3 }, { t: t + 0.08, v: 0.3 + 0.55 * ev.strength }, { t: t + 0.3, v: 0.3 });
    } else if (ev.type === "breath") {
      // small head settle + brow relax during breath
      browKeys.push({ t, v: 0.2 }, { t: Math.min(ev.end ?? t + 0.4, t + 0.5), v: 0.3 });
      nodKeys.push({ t, v: -0.04 }, { t: t + 0.3, v: 0 });
    } else if (ev.type === "blink") {
      blinkKeys.push({ t, v: 0 }, { t: t + 0.05, v: 1 }, { t: t + 0.13, v: 0 });
    } else if (ev.type === "questionTilt") {
      nodKeys.push({ t, v: 0 }, { t: t + 0.18, v: -0.14 * ev.strength }, { t: (ev.end ?? t + 0.5), v: -0.1 * ev.strength }, { t: (ev.end ?? t + 0.5) + 0.25, v: 0 });
      browKeys.push({ t, v: 0.35 }, { t: t + 0.15, v: 0.75 }, { t: (ev.end ?? t + 0.5) + 0.2, v: 0.3 });
    } else if (ev.type === "gazeShift") {
      gazeSide = ev.strength >= 0 ? 0.65 : -0.65;
      gazeKeys.push({ t, v: gazeSide });
    }
  }
  const sortDedup = (ks: Array<{ t: number; v: number }>) => {
    ks.sort((a, b) => a.t - b.t);
    return ks.filter((k, i) => i === 0 || k.t > ks[i - 1]!.t);
  };
  const tracks: Track[] = [
    scalarTrack(`${charId}.brow`, sortDedup(browKeys)) as unknown as Track,
    scalarTrack(`${charId}.blink`, sortDedup(blinkKeys)) as unknown as Track,
    scalarTrack(`${charId}.gazeX`, sortDedup(gazeKeys)) as unknown as Track,
    scalarTrack(`${charId}.${headBone}.rot`, sortDedup(nodKeys)) as unknown as Track,
  ];
  void fps;
  return tracks;
}
export const _discrete = discreteTrack;
export type { AudioFrameFeatures };
