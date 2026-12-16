import { analyzeAudio, vadSegments, percentile } from "./dsp.js";
import type { DecodedAudio } from "./wav.js";
import { resample } from "./wav.js";
import type { VisemeSegment } from "./coarticulation.js";
import { visemeAt } from "./coarticulation.js";
import { coarticulate, type CoarticulationOptions } from "./coarticulation.js";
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
