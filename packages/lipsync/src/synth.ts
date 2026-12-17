import { Mulberry32 } from "@animatic/core";
import { g2p, phonemeClass, type G2PResult } from "./g2p.js";
import { getPack } from "./langpacks.js";
import type { DecodedAudio } from "./wav.js";

export interface SynthPhonemeTiming { ph: string; start: number; end: number; wordIndex: number }
export interface SynthResult { audio: DecodedAudio; phonemes: SynthPhonemeTiming[]; g2p: G2PResult; text: string }
export const FORMANTS: Record<string, [number, number, number]> = {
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

/**
 * Klatt-style parallel formant synthesis.
 *
 * Intelligibility comes from cues the earlier harmonic-stack synth lacked:
 *  - continuous glottal phase (no per-phoneme resets/clicks) with a smooth,
 *    interpolated f0 contour including per-center jitter;
 *  - formant trajectories interpolated (log-domain) between segment centers,
 *    so every phoneme has proper formant transitions into its neighbours;
 *  - per-class targets: nasals get a low nasal murmur spectrum, liquids and
 *    glides get their own formants, fricatives get band-shaped noise
 *    (sibilance ~5 kHz, sh ~3 kHz), stops split into closure + burst with
 *    place-dependent spectra, affricates into closure + frication;
 *  - voiced/unvoiced amplitude (voicing bar vs silence) interpolated between
 *    centers instead of per-phoneme gating.
 * Durations and timings are unchanged from the duration model, so lip-sync
 * tracks derived from this audio keep identical timing.
 */
interface SynthTarget { f: [number, number, number]; g: [number, number, number]; v: number; nz: number; nf: number }
const VOWEL_T: Record<string, SynthTarget> = {};
for (const [ph, f] of Object.entries(FORMANTS)) VOWEL_T[ph] = { f, g: [1.0, 0.62, 0.32], v: 1, nz: 0.04, nf: 2500 };
const PLAIN: Record<string, SynthTarget> = {
  ...VOWEL_T,
  M: { f: [250, 950, 2400], g: [0.62, 0.3, 0.12], v: 0.68, nz: 0.015, nf: 900 },
  N: { f: [285, 1120, 2400], g: [0.62, 0.34, 0.12], v: 0.68, nz: 0.015, nf: 1100 },
  NG: { f: [255, 920, 2250], g: [0.62, 0.28, 0.12], v: 0.68, nz: 0.015, nf: 900 },
  L: { f: [380, 1180, 2600], g: [1.0, 0.66, 0.3], v: 0.85, nz: 0.025, nf: 1200 },
  R: { f: [430, 1360, 2450], g: [0.92, 0.52, 0.26], v: 0.8, nz: 0.02, nf: 1400 },
  Y: { f: [300, 2250, 3000], g: [0.9, 0.6, 0.3], v: 0.92, nz: 0.03, nf: 2200 },
  W: { f: [300, 760, 2300], g: [0.95, 0.5, 0.28], v: 0.92, nz: 0.03, nf: 800 },
  S: { f: [500, 1500, 2500], g: [0.15, 0.2, 0.25], v: 0.16, nz: 0.95, nf: 5200 },
  Z: { f: [500, 1500, 2500], g: [0.3, 0.35, 0.3], v: 0.45, nz: 0.85, nf: 5200 },
  SH: { f: [450, 1900, 2800], g: [0.25, 0.45, 0.3], v: 0.12, nz: 0.9, nf: 3100 },
  ZH: { f: [450, 1900, 2800], g: [0.4, 0.5, 0.3], v: 0.38, nz: 0.8, nf: 3100 },
  F: { f: [500, 1500, 2500], g: [0.2, 0.25, 0.2], v: 0.2, nz: 0.42, nf: 1800 },
  V: { f: [450, 1400, 2500], g: [0.5, 0.45, 0.25], v: 0.55, nz: 0.32, nf: 1800 },
  TH: { f: [500, 1500, 2500], g: [0.15, 0.2, 0.18], v: 0.14, nz: 0.38, nf: 1600 },
  DH: { f: [450, 1400, 2500], g: [0.45, 0.4, 0.22], v: 0.5, nz: 0.28, nf: 1600 },
  HH: { f: [550, 1500, 2500], g: [0.7, 0.5, 0.25], v: 0.45, nz: 0.55, nf: 1500 },
  PAU: { f: [550, 1200, 2400], g: [0, 0, 0], v: 0, nz: 0.012, nf: 1200 },
};
const STOP_PLACE: Record<string, { f: [number, number, number]; nf: number }> = {
  B: { f: [300, 1000, 2300], nf: 1300 }, P: { f: [300, 1000, 2300], nf: 1300 },
  D: { f: [350, 1750, 2600], nf: 3200 }, T: { f: [350, 1750, 2600], nf: 3200 },
  G: { f: [320, 2250, 2800], nf: 2500 }, K: { f: [320, 2250, 2800], nf: 2500 },
};
const VOICED_STOP = new Set(["B", "D", "G"]);
function targetFor(phRaw: string, role: "plain" | "closure" | "burst"): SynthTarget {
  const ph = phRaw.toUpperCase();
  if (role === "closure") {
    const voiced = VOICED_STOP.has(ph) || ph === "JH";
    const place = STOP_PLACE[ph] ?? { f: [380, 1600, 2600] as [number, number, number], nf: 2400 };
    return { f: place.f, g: [0.35, 0.18, 0.06], v: voiced ? 0.17 : 0.015, nz: 0.01, nf: place.nf };
  }
  if (role === "burst") {
    if (ph === "CH" || ph === "JH") return { f: [450, 1900, 2800], g: [0.4, 0.62, 0.32], v: ph === "JH" ? 0.3 : 0.05, nz: 0.95, nf: 3200 };
    const place = STOP_PLACE[ph];
    if (place) return { f: place.f, g: [0.5, 0.85, 0.35], v: 0.05, nz: 0.9, nf: place.nf };
  }
  return PLAIN[ph] ?? { f: [500, 1500, 2500], g: [0.9, 0.55, 0.28], v: 0.7, nz: 0.05, nf: 2000 };
}

export interface FormantSynthOptions { sampleRate?: number; seed?: number | string; basePitch?: number; secondsPerUnit?: number; pitchVariation?: number; lang?: string }
export function formantSynthesize(text: string, opts: FormantSynthOptions = {}): SynthResult {
  const sr = opts.sampleRate ?? 22050;
  const rand = new Mulberry32(opts.seed ?? 1234);
  const basePitch = opts.basePitch ?? 120;
  const pack = opts.lang ? getPack(opts.lang) : undefined;
  const unitSec = (opts.secondsPerUnit ?? 0.145) * (pack?.durationScale ?? 1);
  const g = pack ? pack.phonemize(text) : g2p(text);
  interface Seg { ph: string; dur: number; wordIndex: number }
  const segs: Seg[] = [];
  const sentencePauses = new Map<number, number>();
  {
    const wordMatches = [...text.matchAll(/[\u0980-\u09FF]+|[A-Za-z']+/g)];
    wordMatches.forEach((m, wi) => {
      const rest = text.slice(m.index! + m[0].length, m.index! + m[0].length + 3);
      const pm = rest.match(/^\s*([,.!?;:])/);
      if (pm) sentencePauses.set(wi, pm[1] === "," ? 0.22 : pm[1] === ";" || pm[1] === ":" ? 0.3 : 0.45);
    });
  }
  for (const p of g.phonemes) segs.push({ ph: p.ph, dur: phonemeDurationWeight(p.ph, p.stress) * unitSec, wordIndex: p.wordIndex });
  const finalSegs: Seg[] = [];
  segs.forEach((s, i) => {
    finalSegs.push(s);
    const next = segs[i + 1];
    if (!next || next.wordIndex !== s.wordIndex) {
      const pause = sentencePauses.get(s.wordIndex);
      if (pause && next) finalSegs.push({ ph: "PAU", dur: pause, wordIndex: s.wordIndex });
    }
  });
  // timings reported to callers stay at phoneme granularity
  const timings: SynthPhonemeTiming[] = [];
  {
    let c = 0.075;
    for (const s of finalSegs) { timings.push({ ph: s.ph, start: c, end: c + s.dur, wordIndex: s.wordIndex }); c += s.dur; }
  }
  // synthesis segments: stops/affricates split into closure + burst/frication
  interface XSeg { target: SynthTarget; dur: number }
  const xsegs: XSeg[] = [];
  for (const s of finalSegs) {
    const cls = phonemeClass(s.ph);
    if (cls === "stop") {
      xsegs.push({ target: targetFor(s.ph, "closure"), dur: s.dur * 0.62 });
      xsegs.push({ target: targetFor(s.ph, "burst"), dur: s.dur * 0.38 });
    } else if (cls === "affricate") {
      xsegs.push({ target: targetFor(s.ph, "closure"), dur: s.dur * 0.42 });
      xsegs.push({ target: targetFor(s.ph, "burst"), dur: s.dur * 0.58 });
    } else {
      xsegs.push({ target: targetFor(s.ph, "plain"), dur: s.dur });
    }
  }
  const totalDur = finalSegs.reduce((a, s) => a + s.dur, 0) + 0.15;
  const samples = new Float32Array(Math.ceil(totalDur * sr));
  // control points at segment centers
  interface CP { t: number; lf1: number; lf2: number; lf3: number; lfN: number; g1: number; g2: number; g3: number; v: number; nz: number; jit: number }
  const cps: CP[] = [];
  {
    let c = 0.075;
    for (const xs of xsegs) {
      const T = xs.target;
      cps.push({
        t: c + xs.dur / 2, lf1: Math.log(T.f[0]), lf2: Math.log(T.f[1]), lf3: Math.log(T.f[2]), lfN: Math.log(T.nf),
        g1: T.g[0], g2: T.g[1], g3: T.g[2], v: T.v, nz: T.nz,
        jit: 1 + (rand.next() - 0.5) * 2 * (opts.pitchVariation ?? 0.05),
      });
      c += xs.dur;
    }
  }
  const question = text.trim().endsWith("?");
  const bw = [95, 135, 210];
  const resState: Array<[number, number]> = [[0, 0], [0, 0], [0, 0]];
  let noiseState: [number, number] = [0, 0];
  let hpPrev = 0;
  let phase = 0;
  let lastPeriod = 0;
  const total = samples.length;
  const offset = Math.floor(0.075 * sr);
  let cpIdx = 0;
  const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    while (cpIdx < cps.length - 2 && t > cps[cpIdx + 1]!.t) cpIdx++;
    const c0 = cps[cpIdx] ?? null;
    const c1 = cps[cpIdx + 1] ?? null;
    let lf1 = 0, lf2 = 0, lf3 = 0, lfN = 0, g1 = 0, g2 = 0, g3 = 0, vAmp = 0, nAmp = 0, jit = 1;
    if (c0) {
      if (!c1 || t <= c0.t) { lf1 = c0.lf1; lf2 = c0.lf2; lf3 = c0.lf3; lfN = c0.lfN; g1 = c0.g1; g2 = c0.g2; g3 = c0.g3; vAmp = c0.v; nAmp = c0.nz; jit = c0.jit; }
      else {
        const span = Math.max(1e-6, c1.t - c0.t);
        const rawU = Math.min(1, Math.max(0, (t - c0.t) / span));
        // Transitions occupy the middle 40% of the inter-center span (real
        // formant transitions are ~50-80ms, not whole segments): steady
        // states stay identifiable, which both sounds clearer and keeps
        // acoustic boundary cues the aligner relies on.
        const mid = Math.min(1, Math.max(0, (rawU - 0.3) / 0.4));
        const u = mid * mid * (3 - 2 * mid);
        lf1 = lerp(c0.lf1, c1.lf1, u); lf2 = lerp(c0.lf2, c1.lf2, u); lf3 = lerp(c0.lf3, c1.lf3, u); lfN = lerp(c0.lfN, c1.lfN, u);
        g1 = lerp(c0.g1, c1.g1, u); g2 = lerp(c0.g2, c1.g2, u); g3 = lerp(c0.g3, c1.g3, u);
        vAmp = lerp(c0.v, c1.v, u); nAmp = lerp(c0.nz, c1.nz, u); jit = lerp(c0.jit, c1.jit, u);
      }
    }
    const progress = total > 0 ? i / total : 0;
    let f0 = basePitch * (1 - 0.18 * progress) * jit;
    if (question && progress > 0.8) f0 *= 1 + (progress - 0.8) * 1.2;
    f0 = Math.max(40, Math.min(500, f0));
    phase += f0 / sr;
    const period = Math.floor(phase);
    let exc = 0;
    if (period !== lastPeriod) { lastPeriod = period; exc = vAmp * 0.4; }
    const f1 = Math.exp(lf1), f2 = Math.exp(lf2), f3 = Math.exp(lf3);
    const gains = [g1, g2, g3];
    const freqs = [f1, f2, f3];
    let out = 0;
    for (let r = 0; r < 3; r++) {
      const F = Math.min(freqs[r]!, sr * 0.45);
      const R = Math.exp(-Math.PI * bw[r]! / sr);
      const coef = 2 * R * Math.cos(2 * Math.PI * F / sr);
      const st = resState[r]!;
      const y = exc + coef * st[0] - R * R * st[1];
      st[1] = st[0]; st[0] = y;
      out += gains[r]! * y * 2.1;
    }
    // noise path: shaped by a bandpass resonator at the class noise frequency
    const white = rand.next() * 2 - 1;
    const hp = white - hpPrev; hpPrev = white;
    const nf = Math.min(Math.exp(lfN), sr * 0.45);
    const Rn = Math.exp(-Math.PI * 700 / sr);
    const coefN = 2 * Rn * Math.cos(2 * Math.PI * nf / sr);
    const yn = white + coefN * noiseState[0] - Rn * Rn * noiseState[1];
    noiseState = [yn, noiseState[0]];
    out += nAmp * (yn * 0.92 + hp * 0.22);
    const fadeIn = Math.min(1, i / Math.max(1, offset));
    const fadeOut = Math.min(1, Math.max(0, (total - i) / Math.max(1, Math.floor(0.05 * sr))));
    const env = Math.min(fadeIn, fadeOut);
    samples[i] = out * Math.max(0, env);
  }
  // RMS normalization with soft peak cap (keeps consonant/vowel balance)
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) sumSq += samples[i]! * samples[i]!;
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const gain = rms > 1e-9 ? 0.22 / rms : 1;
  for (let i = 0; i < samples.length; i++) {
    let x = samples[i]! * gain;
    if (x > 0.92) x = 0.92 + 0.08 * Math.tanh((x - 0.92) / 0.08);
    else if (x < -0.92) x = -0.92 - 0.08 * Math.tanh((-x - 0.92) / 0.08);
    samples[i] = x;
  }
  return { audio: { samples, sampleRate: sr, channelCount: 1, duration: samples.length / sr }, phonemes: timings, g2p: g, text };
}
export function synthSpeech(text: string, opts: FormantSynthOptions = {}): DecodedAudio { return formantSynthesize(text, opts).audio; }
