import { Mulberry32 } from "@animatic/core";
import { g2p, phonemeClass, type G2PResult } from "./g2p.js";
import type { DecodedAudio } from "./wav.js";

export interface SynthPhonemeTiming { ph: string; start: number; end: number; wordIndex: number }
export interface SynthResult { audio: DecodedAudio; phonemes: SynthPhonemeTiming[]; g2p: G2PResult; text: string }
const FORMANTS: Record<string, [number, number, number]> = {
  AA: [730, 1090, 2440], AE: [860, 1720, 2410], AH: [640, 1190, 2390], AO: [570, 840, 2410],
  AW: [700, 1150, 2600], AY: [680, 1700, 2600], EH: [530, 1840, 2580], ER: [490, 1350, 1690],
  EY: [530, 1840, 2480], IH: [440, 1800, 2490], IY: [270, 2290, 3010], OW: [570, 840, 2410],
  OY: [570, 1000, 2600], UH: [460, 1400, 2560], UW: [300, 870, 2240],
};
export function phonemeDurationWeight(ph: string, stress = 0): number {
  const cls = phonemeClass(ph);
  const longVowels = new Set(["AA", "AO", "OW", "EY", "AY", "UW", "IY"]);
  let w = cls === "vowel" ? (longVowels.has(ph.toUpperCase()) ? 1.35 : 1.0)
    : cls === "stop" ? 0.55 : cls === "fricative" ? 0.85 : cls === "affricate" ? 1.1
    : cls === "nasal" ? 0.8 : cls === "liquid" ? 0.85 : 0.6;
  if (stress === 2) w *= 1.15;
  return w;
}
export interface FormantSynthOptions { sampleRate?: number; seed?: number | string; basePitch?: number; secondsPerUnit?: number; pitchVariation?: number }
export function formantSynthesize(text: string, opts: FormantSynthOptions = {}): SynthResult {
  const sr = opts.sampleRate ?? 22050;
  const rand = new Mulberry32(opts.seed ?? 1234);
  const basePitch = opts.basePitch ?? 120;
  const unitSec = opts.secondsPerUnit ?? 0.145;
  const g = g2p(text);
  // build segment list with pauses from punctuation
  interface Seg { ph: string; dur: number; wordIndex: number }
  const segs: Seg[] = [];
  const punctAfterWord = new Map<number, string>();
  g.words.forEach((w, wi) => { if (w.punctuation) punctAfterWord.set(wi, w.punctuation); });
  // punctuation in original text occurs AFTER word; our G2P attaches following punct to next word entry — handle via text scan instead:
  const sentencePauses = new Map<number, number>();
  {
    const wordMatches = [...text.matchAll(/[\u0980-\u09FF]+|[A-Za-z']+/g)];
    wordMatches.forEach((m, wi) => {
      const rest = text.slice(m.index! + m[0].length, m.index! + m[0].length + 3);
      const pm = rest.match(/^\s*([,.!?;:])/);
      if (pm) sentencePauses.set(wi, pm[1] === "," ? 0.22 : pm[1] === ";" || pm[1] === ":" ? 0.3 : 0.45);
    });
  }
  void punctAfterWord;
  for (const p of g.phonemes) {
    segs.push({ ph: p.ph, dur: phonemeDurationWeight(p.ph, p.stress) * unitSec, wordIndex: p.wordIndex });
  }
  // insert pause segs
  const withPauses: Seg[] = [];
  let lastWord = -1;
  for (const s of segs) {
    withPauses.push(s);
    if (s.wordIndex !== lastWord) {
      // pause is emitted after finishing this word; handled below by word-end detection
      lastWord = s.wordIndex;
    }
  }
  const finalSegs: Seg[] = [];
  segs.forEach((s, i) => {
    finalSegs.push(s);
    const next = segs[i + 1];
    if (!next || next.wordIndex !== s.wordIndex) {
      const pause = sentencePauses.get(s.wordIndex);
      if (pause && next) finalSegs.push({ ph: "PAU", dur: pause, wordIndex: s.wordIndex });
    }
  });
  void withPauses;
  const totalDur = finalSegs.reduce((a, s) => a + s.dur, 0) + 0.15;
  const samples = new Float32Array(Math.ceil(totalDur * sr));
  const timings: SynthPhonemeTiming[] = [];
  let cursor = 0.075;
  // pitch contour: declination + per-phoneme jitter + phrase-final rise for ?
  const question = text.trim().endsWith("?");
  finalSegs.forEach((seg, si) => {
    const start = cursor;
    const end = cursor + seg.dur;
    timings.push({ ph: seg.ph, start, end, wordIndex: seg.wordIndex });
    const cls = phonemeClass(seg.ph);
    const n0 = Math.floor(start * sr), n1 = Math.min(samples.length, Math.floor(end * sr));
    const phraseProgress = si / Math.max(1, finalSegs.length);
    let f0 = basePitch * (1 - 0.18 * phraseProgress) * (1 + (rand.next() - 0.5) * (opts.pitchVariation ?? 0.06));
    if (question && phraseProgress > 0.8) f0 *= 1 + (phraseProgress - 0.8) * 1.2;
    const formants = FORMANTS[seg.ph.toUpperCase()] ?? [500, 1500, 2500];
    const isFric = cls === "fricative" || seg.ph === "HH";
    const isStop = cls === "stop";
    const isVoicedC = cls === "nasal" || cls === "liquid" || cls === "glide";
    let phase = rand.next() * Math.PI * 2;
    for (let i = n0; i < n1; i++) {
      const tLocal = (i - n0) / sr;
      const u = (i - n0) / Math.max(1, n1 - n0);
      const env = Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.12);
      let v = 0;
      if (seg.ph === "PAU") v = (rand.next() - 0.5) * 0.004;
      else if (isStop) {
        // closure (low murmur) then burst in last 25%
        if (u < 0.7) v = Math.sin(phase) * 0.02;
        else v = (rand.next() - 0.5) * 0.5 * Math.exp(-(u - 0.7) * 14);
      } else if (isFric) {
        const white = rand.next() * 2 - 1;
        const prev = samples[i - 1] ?? 0;
        v = (white - prev * 0.35) * 0.32;
      } else {
        // voiced harmonic stack shaped by formants
        phase += (2 * Math.PI * f0) / sr;
        const harmonics = isVoicedC ? 6 : 14;
        let sum = 0;
        for (let h = 1; h <= harmonics; h++) {
          const ff = h * f0;
          let amp = 1 / h;
          for (const F of formants) {
            const bw = F === formants[0] ? 120 : F === formants[1] ? 180 : 260;
            amp += Math.exp(-((ff - F) * (ff - F)) / (2 * bw * bw)) * 1.6;
          }
          sum += amp * Math.sin(phase * h + h * 0.3);
        }
        v = sum * (isVoicedC ? 0.10 : 0.16);
      }
      samples[i] = v * Math.max(0, env);
      void tLocal;
    }
    cursor = end;
  });
  // gentle overall normalization to ~0.8 peak
  let peak = 0; for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]!));
  if (peak > 0) { const g2 = 0.8 / peak; for (let i = 0; i < samples.length; i++) samples[i]! *= g2; }
  return { audio: { samples, sampleRate: sr, channelCount: 1, duration: samples.length / sr }, phonemes: timings, g2p: g, text };
}
export function synthSpeech(text: string, opts: FormantSynthOptions = {}): DecodedAudio { return formantSynthesize(text, opts).audio; }
