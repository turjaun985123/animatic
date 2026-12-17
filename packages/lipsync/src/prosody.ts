import { scalarTrack, type Track } from "@animatic/core";
import { analyzeAudio, vadSegments, type AudioFrameFeatures } from "./dsp.js";
import { resample, type DecodedAudio } from "./wav.js";
import type { Alignment } from "./aligners.js";
import { isVowelPhoneme } from "./g2p.js";

export type IntonationClass = "statement" | "question" | "exclamation" | "trailing";
export interface ProsodyReport {
  pitchContour: Array<{ t: number; f0: number; voiced: boolean }>;
  energyContour: Array<{ t: number; rms: number }>;
  speakingRatePerSec: number;
  pauses: Array<{ start: number; end: number; duration: number }>;
  intonation: IntonationClass;
  pitchRiseRatio: number;
  features: AudioFrameFeatures[];
}
export function extractProsody(audioInput: DecodedAudio, alignment?: Alignment, transcript?: string): ProsodyReport {
  const audio = audioInput.sampleRate === 22050 ? audioInput : { samples: resample(audioInput.samples, audioInput.sampleRate, 22050), sampleRate: 22050, channelCount: 1, duration: audioInput.duration };
  const features = analyzeAudio(audio);
  const vad = vadSegments(features);
  const pitchContour = features.map((f) => ({ t: f.t, f0: f.pitch, voiced: f.pitchVoiced }));
  const energyContour = features.map((f) => ({ t: f.t, rms: f.rms }));
  const speechDur = vad.segments.reduce((a, s) => a + (s.end - s.start), 0) || 0.001;
  const phonemeCount = alignment?.phonemes.filter((p) => p.ph !== "PAU").length ?? 0;
  const speakingRatePerSec = phonemeCount ? phonemeCount / speechDur : 0;
  const pauses: ProsodyReport["pauses"] = [];
  for (let i = 0; i + 1 < vad.segments.length; i++) {
    const g = { start: vad.segments[i]!.end, end: vad.segments[i + 1]!.start };
    if (g.end - g.start >= 0.15) pauses.push({ ...g, duration: g.end - g.start });
  }
  // intonation from final pitch movement + punctuation
  const voiced = pitchContour.filter((p) => p.voiced);
  let pitchRiseRatio = 0;
  if (voiced.length >= 8) {
    const tail = voiced.slice(-Math.max(4, Math.floor(voiced.length * 0.18)));
    const head = voiced.slice(0, Math.max(4, Math.floor(voiced.length * 0.2)));
    const mean = (arr: Array<{ f0: number }>) => arr.reduce((a, b) => a + b.f0, 0) / Math.max(1, arr.length);
    pitchRiseRatio = (mean(tail) - mean(head)) / Math.max(1, mean(head));
  }
  const text = transcript?.trim() ?? "";
  let intonation: IntonationClass = "statement";
  if (text.endsWith("?") || pitchRiseRatio > 0.12) intonation = "question";
  else if (text.endsWith("!")) intonation = "exclamation";
  else if (text.endsWith("...") || text.endsWith("…")) intonation = "trailing";
  return { pitchContour, energyContour, speakingRatePerSec, pauses, intonation, pitchRiseRatio, features };
}
export interface SustainedVowel { start: number; end: number; ph: string; duration: number }
export function sustainedVowels(alignment: Alignment, minDuration = 0.25): SustainedVowel[] {
  // Merge consecutive identical vowels (e.g. "Aaaaah" aligned as AA+AA+AA):
  // one sustained vocal gesture, and the span is what singing/prosody care about.
  const out: SustainedVowel[] = [];
  for (const p of alignment.phonemes) {
    if (!isVowelPhoneme(p.ph)) continue;
    const last = out[out.length - 1];
    if (last && last.ph === p.ph && p.start - last.end < 0.04) { last.end = p.end; last.duration = last.end - last.start; }
    else out.push({ start: p.start, end: p.end, ph: p.ph, duration: p.end - p.start });
  }
  return out.filter((s) => s.duration >= minDuration);
}
/** Vibrato rate (Hz) in a pitched segment via autocorrelation of detrended F0; null if none. */
export function vibratoRate(prosody: ProsodyReport, segment: { start: number; end: number }): number | null {
  const pts = prosody.pitchContour.filter((p) => p.voiced && p.t >= segment.start && p.t <= segment.end);
  if (pts.length < 30) return null;
  const hop = pts.length > 1 ? pts[1]!.t - pts[0]!.t : 0.0116;
  const mean = pts.reduce((a, b) => a + b.f0, 0) / pts.length;
  const detrended = pts.map((p) => p.f0 - mean);
  const minLag = Math.max(2, Math.floor(3.5 / hop) * 0 + Math.floor(hop > 0 ? 1 / (8 * hop) : 10));
  const maxLag = Math.min(detrended.length - 1, Math.max(minLag + 1, Math.floor(1 / (3.5 * hop))));
  let bestLag = -1, bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0, n = 0;
    for (let i = 0; i + lag < detrended.length; i++) { s += detrended[i]! * detrended[i + lag]!; n++; }
    const score = n ? s / n : 0;
    if (score > bestScore) { bestScore = score; bestLag = lag; }
  }
  if (bestLag < 0 || hop <= 0) return null;
  const rate = 1 / (bestLag * hop);
  return rate >= 3.5 && rate <= 8 ? rate : null;
}
export interface SingingOptions { fps?: number; jawBase?: number; browScale?: number; headBone?: string }
/**
 * Singing mouth performance: sustained vowels get a held jaw with vibrato
 * micro-oscillation synced to the detected vibrato rate; brow/head follow pitch.
 */
export function singingTracks(charId: string, audio: DecodedAudio, alignment: Alignment, opts: SingingOptions = {}): Track[] {
  const fps = opts.fps ?? 30;
  const prosody = extractProsody(audio, alignment);
  const sustained = sustainedVowels(alignment);
  const duration = Math.max(audio.duration, alignment.duration);
  const jawKeys: Array<{ t: number; v: number }> = [];
  const browKeys: Array<{ t: number; v: number }> = [];
  const headKeys: Array<{ t: number; v: number }> = [];
  const pitchAt = (t: number): number => {
    let best = 0, bd = Infinity;
    for (const p of prosody.pitchContour) { const d = Math.abs(p.t - t); if (d < bd) { bd = d; best = p.f0; } }
    return best;
  };
  const n = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    const seg = sustained.find((s) => t >= s.start && t < s.end);
    let jaw = 0.08;
    let brow = 0.35;
    let head = 0;
    if (seg) {
      const rate = vibratoRate(prosody, seg) ?? 5.5;
      jaw = (opts.jawBase ?? 0.55) + Math.sin(2 * Math.PI * rate * (t - seg.start)) * 0.07;
      const f0 = pitchAt(t);
      const norm = Math.max(0, Math.min(1, (f0 - 120) / 300));
      brow = 0.35 + norm * (opts.browScale ?? 0.5);
      head = -0.06 + norm * 0.1;
    }
    jawKeys.push({ t, v: Math.max(0, Math.min(1, jaw)) });
    browKeys.push({ t, v: brow });
    headKeys.push({ t, v: head });
  }
  return [
    scalarTrack(`${charId}.jaw`, jawKeys) as unknown as Track,
    scalarTrack(`${charId}.brow`, browKeys) as unknown as Track,
    scalarTrack(`${charId}.${opts.headBone ?? "head"}.rot`, headKeys) as unknown as Track,
  ];
}
export type EmotionMouthMode = "angry" | "happy" | "sad" | "whisper" | "shout" | "neutral";
/** Emotion modulation of mouth art targets (applied inside coarticulation). */
export function modulateArtForEmotion(art: { jawOpen: number; lipWidth: number; lipRound: number; teethShow: number }, mode: EmotionMouthMode): typeof art {
  switch (mode) {
    case "angry": return { ...art, lipWidth: art.lipWidth * 0.82, jawOpen: art.jawOpen * 0.9, teethShow: Math.min(1, art.teethShow + 0.2) };
    case "happy": return { ...art, lipWidth: Math.min(1, art.lipWidth * 1.18 + 0.08) };
    case "sad": return { ...art, jawOpen: art.jawOpen * 0.68, lipWidth: art.lipWidth * 0.92 };
    case "whisper": return { ...art, jawOpen: art.jawOpen * 0.55 };
    case "shout": return { ...art, jawOpen: Math.min(1, art.jawOpen * 1.25 + 0.1) };
    default: return art;
  }
}
