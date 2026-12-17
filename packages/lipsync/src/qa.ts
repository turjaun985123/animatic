import { analyzeAudio, vadSegments, percentile } from "./dsp.js";
import type { DecodedAudio } from "./wav.js";
import { resample } from "./wav.js";
import type { VisemeSegment } from "./coarticulation.js";
import { visemeAt } from "./coarticulation.js";
import { coarticulate, type CoarticulationOptions } from "./coarticulation.js";
import { getVisemeSet as getVisemeSetDirect, phonemeToViseme as phonemeToVisemeDirect } from "./visemes.js";
import type { Alignment } from "./aligners.js";

export interface LipSyncQAReport {
  passed: boolean;
  duration: number;
  offsetMs: number;
  closedOnSpeechPct: number;
  openOnSilencePct: number;
  flickerPerSec: number;
  speechFrames: number;
  issues: Array<{ code: string; message: string; hint: string }>;
}
const CLOSED = new Set(["REST", "MBP"]);
export function lipSyncQA(audioInput: DecodedAudio, segments: VisemeSegment[], jawSignal?: { times: number[]; jaw: number[] }, opts: { fps?: number } = {}): LipSyncQAReport {
  const fps = opts.fps ?? 30;
  const audio = audioInput.sampleRate === 22050 ? audioInput : { samples: resample(audioInput.samples, audioInput.sampleRate, 22050), sampleRate: 22050, channelCount: 1, duration: audioInput.duration };
  const features = analyzeAudio(audio, { withPitch: false, withMfcc: false });
  const vad = vadSegments(features);
  const duration = audio.duration;
  const nFrames = Math.max(1, Math.round(duration * fps));
  let speechFrames = 0, closedOnSpeech = 0, silenceFrames = 0, openOnSilence = 0;
  let changes = 0; let prevVis = "";
  // True-silence intervals: gaps >=150ms between VAD segments (plus head/tail).
  // Micro-gaps inside phrases are excluded — anticipation legitimately opens
  // the mouth there, so counting them would penalize correct coarticulation.
  const silenceIntervals: Array<{ start: number; end: number }> = [];
  if (vad.segments.length) {
    if (vad.segments[0]!.start >= 0.15) silenceIntervals.push({ start: 0, end: vad.segments[0]!.start });
    for (let i = 0; i + 1 < vad.segments.length; i++) {
      const gap = { start: vad.segments[i]!.end, end: vad.segments[i + 1]!.start };
      if (gap.end - gap.start >= 0.15) silenceIntervals.push(gap);
    }
    const lastEnd = vad.segments[vad.segments.length - 1]!.end;
    if (duration - lastEnd >= 0.15) silenceIntervals.push({ start: lastEnd, end: duration });
  }
  const jawAt = (t: number): number => {
    if (!jawSignal || !jawSignal.times.length) return 0;
    let best = 0, bd = Infinity;
    for (let i = 0; i < jawSignal.times.length; i++) { const d = Math.abs(jawSignal.times[i]! - t); if (d < bd) { bd = d; best = jawSignal.jaw[i]!; } }
    return best;
  };
  const interpJaw = jawSignal ? jawAt : null;
  for (let f = 0; f < nFrames; f++) {
    const t = f / fps;
    const speech = vad.segments.some((s) => t >= s.start && t < s.end);
    const vis = visemeAt(segments, t);
    if (vis !== prevVis && prevVis !== "") changes++;
    prevVis = vis;
    const open = !CLOSED.has(vis) || (interpJaw ? interpJaw(t) > 0.18 : false);
    if (speech) { speechFrames++; if (!open) closedOnSpeech++; }
    else if (silenceIntervals.some((s) => t >= s.start && t < s.end)) { silenceFrames++; if (open) openOnSilence++; }
  }
  // offset via cross-correlation of RMS envelope vs jaw (or mouth openness)
  const rmsVals = features.map((f) => f.rms);
  const peak = percentile(rmsVals, 95) || 1;
  const envAt = (t: number): number => {
    let best = 0, bd = Infinity;
    for (const f of features) { const d = Math.abs(f.t - t); if (d < bd) { bd = d; best = f.rms / peak; } }
    return best;
  };
  let bestLag = 0, bestCorr = -Infinity;
  const maxLagFrames = Math.round(0.3 * fps);
  for (let lag = -maxLagFrames; lag <= maxLagFrames; lag++) {
    let corr = 0, n = 0;
    for (let f = 0; f < nFrames; f += 2) {
      const t = f / fps;
      const mouthOpen = jawSignal ? jawAt(t + lag / fps) : (CLOSED.has(visemeAt(segments, t + lag / fps)) ? 0 : 1);
      corr += envAt(t) * mouthOpen; n++;
    }
    corr = n ? corr / n : 0;
    if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
  }
  const offsetMs = (bestLag / fps) * 1000;
  const closedOnSpeechPct = speechFrames ? (closedOnSpeech / speechFrames) * 100 : 0;
  const openOnSilencePct = silenceFrames ? (openOnSilence / silenceFrames) * 100 : 0;
  const speechDur = vad.segments.reduce((s, x) => s + (x.end - x.start), 0) || duration;
  const flickerPerSec = changes / Math.max(0.1, speechDur);
  const issues: LipSyncQAReport["issues"] = [];
  if (Math.abs(offsetMs) > 90) issues.push({ code: "mouth-offset", message: `Average mouth offset ${offsetMs.toFixed(0)}ms exceeds 90ms`, hint: "Adjust anticipationMs in coarticulation (negative offset = mouth late; increase anticipation), or shift speakerOffset." });
  if (closedOnSpeechPct > 25) issues.push({ code: "closed-on-speech", message: `${closedOnSpeechPct.toFixed(1)}% of speech frames have a closed mouth`, hint: "Increase articulationStrength or check MBP over-merge in coarticulation minHold." });
  if (openOnSilencePct > 30) issues.push({ code: "open-on-silence", message: `${openOnSilencePct.toFixed(1)}% of silence frames have an open mouth`, hint: "Reduce anticipationMs or extend REST segments between phrases." });
  if (flickerPerSec > 12) issues.push({ code: "flicker", message: `Viseme flicker ${flickerPerSec.toFixed(1)}/s exceeds 12/s`, hint: "Increase minHoldFrames (2-3) in coarticulation options." });
  const passed = issues.length === 0;
  return { passed, duration, offsetMs, closedOnSpeechPct, openOnSilencePct, flickerPerSec, speechFrames, issues };
}
export interface AutoTuneResult { options: CoarticulationOptions; report: LipSyncQAReport; tried: number }
function scoreReport(r: LipSyncQAReport): number {
  return Math.abs(r.offsetMs) / 40 + Math.max(0, r.closedOnSpeechPct - 10) / 8 + Math.max(0, r.openOnSilencePct - 12) / 8 + Math.max(0, r.flickerPerSec - 9) * 1.5;
}
export function autoTuneLipSync(audio: DecodedAudio, alignment: Alignment, base: CoarticulationOptions = {}): AutoTuneResult {
  const candidates: CoarticulationOptions[] = [];
  for (const anticipationMs of [40, 60, 80]) {
    for (const minHoldFrames of [1, 2, 3]) {
      for (const articulationStrength of [0.85, 1, 1.25]) {
        candidates.push({ ...base, anticipationMs, minHoldFrames, articulationStrength });
      }
    }
  }
  let best: AutoTuneResult | null = null;
  for (const opts of candidates) {
    const mouth = coarticulate(alignment, opts);
    const report = lipSyncQA(audio, mouth.segments, { times: mouth.continuous.times, jaw: mouth.continuous.jaw }, { fps: opts.fps ?? 30 });
    if (!best || scoreReport(report) < scoreReport(best.report)) best = { options: opts, report, tried: candidates.length };
    if (report.passed && scoreReport(report) < 1) break;
  }
  return best!;
}
export type { CoarticulationOptions };

export interface OnsetStats { medianMs: number; p90Ms: number; p99Ms: number; meanMs: number; count: number }
function percentileOf(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx]!;
}
/** Per-phoneme onset error distribution vs ground-truth timings (matched by order, pauses excluded). */
export function onsetErrorStats(ours: Array<{ ph: string; start: number }>, truth: Array<{ ph: string; start: number }>): OnsetStats {
  const o = ours.filter((p) => p.ph !== "PAU" && p.ph !== "SIL" && p.ph !== "");
  const t = truth.filter((p) => p.ph !== "PAU" && p.ph !== "SIL" && p.ph !== "");
  const n = Math.min(o.length, t.length);
  const errs: number[] = [];
  for (let i = 0; i < n; i++) errs.push(Math.abs(o[i]!.start - t[i]!.start) * 1000);
  errs.sort((a, b) => a - b);
  return {
    medianMs: percentileOf(errs, 0.5), p90Ms: percentileOf(errs, 0.9), p99Ms: percentileOf(errs, 0.99),
    meanMs: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0, count: n,
  };
}
/** Closure accuracy: fraction of ground-truth M/B/P whose mouth is closed within ±1 frame of the phoneme midpoint. */
export function closureAccuracy(segments: VisemeSegment[], truth: Array<{ ph: string; start: number; end: number }>, fps = 30): { accuracy: number; total: number; correct: number } {
  const bilabials = truth.filter((p) => ["M", "B", "P"].includes(p.ph.toUpperCase().replace(/\d/g, "")));
  if (!bilabials.length) return { accuracy: 1, total: 0, correct: 0 };
  let correct = 0;
  for (const p of bilabials) {
    const mid = (p.start + p.end) / 2;
    let closed = false;
    for (const dt of [-1 / fps, 0, 1 / fps]) {
      if (visemeAt(segments, mid + dt) === "MBP") { closed = true; break; }
    }
    if (closed) correct++;
  }
  return { accuracy: correct / bilabials.length, total: bilabials.length, correct };
}
/** Vowel-shape confusion: expected (truth phoneme → viseme) vs produced viseme at vowel midpoints. */
export function vowelConfusion(segments: VisemeSegment[], truth: Array<{ ph: string; start: number; end: number }>, setName = "vis9"): { accuracy: number; total: number; matrix: Record<string, Record<string, number>> } {
  const set = getVisemeSetDirect(setName);
  const vowels = truth.filter((p) => ["AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"].includes(p.ph.toUpperCase().replace(/\d/g, "")));
  const matrix: Record<string, Record<string, number>> = {};
  let correct = 0;
  for (const p of vowels) {
    const expected = phonemeToVisemeDirect(p.ph, set);
    const produced = visemeAt(segments, (p.start + p.end) / 2);
    matrix[expected] = matrix[expected] ?? {};
    matrix[expected]![produced] = (matrix[expected]![produced] ?? 0) + 1;
    if (produced === expected) correct++;
  }
  return { accuracy: vowels.length ? correct / vowels.length : 1, total: vowels.length, matrix };
}

export interface AutoTuneV2Result { options: CoarticulationOptions; report: LipSyncQAReport; score: number; evaluations: number }
/**
 * Coordinate-descent auto-tuner v2 over anticipation, min-hold,
 * articulation strength and jaw smoothing (vs the v1 exhaustive grid).
 * Composite score rewards low offset error, low closed-on-speech and
 * low flicker; optional ground-truth closures/onsets add hard terms.
 */
export function autoTuneLipSyncV2(audio: DecodedAudio, alignment: Alignment, base: CoarticulationOptions = {}, truth?: Array<{ ph: string; start: number; end: number }>): AutoTuneV2Result {
  const scoreOf = (opts: CoarticulationOptions): { report: LipSyncQAReport; score: number } => {
    const mouth = coarticulate(alignment, opts);
    const report = lipSyncQA(audio, mouth.segments, { times: mouth.continuous.times, jaw: mouth.continuous.jaw }, { fps: opts.fps ?? 30 });
    let score = scoreReport(report);
    if (truth) {
      const onset = onsetErrorStats(alignment.phonemes, truth);
      const closure = closureAccuracy(mouth.segments, truth, opts.fps ?? 30);
      score += Math.max(0, (onset.medianMs - 40) / 30) + Math.max(0, (0.95 - closure.accuracy) * 30);
    }
    return { report, score };
  };
  let current: CoarticulationOptions = { anticipationMs: 72, minHoldFrames: 2, articulationStrength: 1, jawSmoothing: 0.7, ...base };
  let scored = scoreOf(current);
  let evaluations = 1;
  const grids: Array<{ key: "anticipationMs" | "minHoldFrames" | "articulationStrength" | "jawSmoothing"; values: number[] }> = [
    { key: "anticipationMs", values: [40, 56, 72, 80] },
    { key: "minHoldFrames", values: [1, 2, 3] },
    { key: "articulationStrength", values: [0.7, 0.85, 1, 1.2] },
    { key: "jawSmoothing", values: [0.4, 0.55, 0.7, 0.85] },
  ];
  for (let round = 0; round < 2; round++) {
    for (const g of grids) {
      for (const v of g.values) {
        if (current[g.key] === v) continue;
        const candidate: CoarticulationOptions = { ...current, [g.key]: v };
        const s2 = scoreOf(candidate);
        evaluations++;
        if (s2.score < scored.score) { current = candidate; scored = s2; }
      }
    }
  }
  return { options: current, report: scored.report, score: scored.score, evaluations };
}

/**
 * Ensemble disagreement: fraction of phonemes (matched by index) whose
 * start times differ by > thresholdMs. Spec: flag when >80ms differs on
 * >15% of phonemes (prefer the more conservative result in fusion).
 */
export interface DisagreementReport { compared: number; diffCount: number; fractionDiff: number; flagged: boolean; maxDiffMs: number }
export function alignerDisagreement(a: Alignment, b: Alignment, thresholdMs = 80): DisagreementReport {
  const n = Math.min(a.phonemes.length, b.phonemes.length);
  let diff = 0;
  let maxMs = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(a.phonemes[i]!.start - b.phonemes[i]!.start) * 1000;
    if (d > maxMs) maxMs = d;
    if (d > thresholdMs) diff++;
  }
  const fractionDiff = n ? diff / n : 0;
  return { compared: n, diffCount: diff, fractionDiff, flagged: fractionDiff > 0.15, maxDiffMs: maxMs };
}
