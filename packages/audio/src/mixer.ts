import { resample, type DecodedAudio } from "@animatic/lipsync";

export interface BiquadParams { type: "lowShelf" | "highShelf" | "peaking" | "highpass" | "lowpass"; freq: number; gainDb?: number; q?: number }
export interface BiquadCoeffs { b0: number; b1: number; b2: number; a1: number; a2: number }
export function biquadCoeffs(params: BiquadParams, sampleRate: number): BiquadCoeffs {
  const f = Math.min(params.freq, sampleRate * 0.45) / sampleRate;
  const w0 = 2 * Math.PI * f;
  const cosW = Math.cos(w0), sinW = Math.sin(w0);
  const q = params.q ?? 0.7071;
  const alpha = sinW / (2 * q);
  const A = Math.pow(10, (params.gainDb ?? 0) / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  switch (params.type) {
    case "lowShelf":
      b0 = A * ((A + 1) - (A - 1) * cosW + 2 * Math.sqrt(A) * alpha);
      b1 = 2 * A * ((A - 1) - (A + 1) * cosW);
      b2 = A * ((A + 1) - (A - 1) * cosW - 2 * Math.sqrt(A) * alpha);
      a0 = (A + 1) + (A - 1) * cosW + 2 * Math.sqrt(A) * alpha;
      a1 = -2 * ((A - 1) + (A + 1) * cosW);
      a2 = (A + 1) + (A - 1) * cosW - 2 * Math.sqrt(A) * alpha;
      break;
    case "highShelf":
      b0 = A * ((A + 1) + (A - 1) * cosW + 2 * Math.sqrt(A) * alpha);
      b1 = -2 * A * ((A - 1) + (A + 1) * cosW);
      b2 = A * ((A + 1) + (A - 1) * cosW - 2 * Math.sqrt(A) * alpha);
      a0 = (A + 1) - (A - 1) * cosW + 2 * Math.sqrt(A) * alpha;
      a1 = 2 * ((A - 1) - (A + 1) * cosW);
      a2 = (A + 1) - (A - 1) * cosW - 2 * Math.sqrt(A) * alpha;
      break;
    case "peaking":
      b0 = 1 + alpha * A; b1 = -2 * cosW; b2 = 1 - alpha * A;
      a0 = 1 + alpha / A; a1 = -2 * cosW; a2 = 1 - alpha / A;
      break;
    case "highpass":
      b0 = (1 + cosW) / 2; b1 = -(1 + cosW); b2 = (1 + cosW) / 2;
      a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
      break;
    case "lowpass":
      b0 = (1 - cosW) / 2; b1 = 1 - cosW; b2 = (1 - cosW) / 2;
      a0 = 1 + alpha; a1 = -2 * cosW; a2 = 1 - alpha;
      break;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
export function applyBiquad(samples: Float32Array, coeffs: BiquadCoeffs): Float32Array {
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]!;
    const y = coeffs.b0 * x + coeffs.b1 * x1 + coeffs.b2 * x2 - coeffs.a1 * y1 - coeffs.a2 * y2;
    out[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  return out;
}
export interface GainKey { t: number; gainDb: number }
export interface MixTrack {
  id: string; audio: DecodedAudio;
  start?: number; gainDb?: number; pan?: number; // -1..1
  eq?: BiquadParams[];
  fadeIn?: number; fadeOut?: number; // seconds, linear
  automation?: GainKey[];
  duck?: { sidechain: DecodedAudio; sidechainStart?: number; thresholdDb?: number; ratio?: number; attackMs?: number; releaseMs?: number; maxReductionDb?: number };
}
export interface MixdownResult extends DecodedAudio { left: Float32Array; right: Float32Array }
const MIX_SR = 44100;
function toStereo44100(audio: DecodedAudio): Float32Array {
  return audio.sampleRate === MIX_SR ? new Float32Array(audio.samples) : resample(audio.samples, audio.sampleRate, MIX_SR);
}
function gainAt(keys: GainKey[], t: number, baseDb: number): number {
  if (!keys.length) return baseDb;
  if (t <= keys[0]!.t) return keys[0]!.gainDb;
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i]!.t) {
      const a = keys[i - 1]!, b = keys[i]!;
      const u = (t - a.t) / Math.max(1e-9, b.t - a.t);
      return a.gainDb + (b.gainDb - a.gainDb) * u;
    }
  }
  return keys[keys.length - 1]!.gainDb;
}
function duckEnvelope(sidechain: DecodedAudio, trackStart: number, totalLen: number, opts: NonNullable<MixTrack["duck"]>): Float32Array {
  const hop = Math.floor(MIX_SR * 0.01);
  const sc = toStereo44100(sidechain);
  // sidechain sample 0 sits at mix-time `sidechainStart` (default 0 = mix timeline origin,
  // i.e. a full-length dialogue bus); track-local frame f maps to mix time trackStart + f*hop/sr.
  const offset = Math.round((trackStart - (opts.sidechainStart ?? 0)) * MIX_SR);
  const threshold = Math.pow(10, (opts.thresholdDb ?? -28) / 20);
  const ratio = opts.ratio ?? 6;
  const maxRed = opts.maxReductionDb ?? 12;
  const attackCoeff = Math.exp(-1 / Math.max(1, (opts.attackMs ?? 10) / 1000 * 100));
  const releaseCoeff = Math.exp(-1 / Math.max(1, (opts.releaseMs ?? 120) / 1000 * 100));
  const env = new Float32Array(Math.ceil(totalLen / hop) + 1).fill(1);
  let gain = 1;
  for (let f = 0; f < env.length; f++) {
    let peak = 0;
    const base = f * hop + offset;
    for (let i = 0; i < hop; i++) {
      const idx = base + i;
      if (idx >= 0 && idx < sc.length) peak = Math.max(peak, Math.abs(sc[idx]!));
    }
    let target = 1;
    if (peak > threshold) {
      const overDb = 20 * Math.log10(peak / threshold);
      const redDb = Math.min(maxRed, overDb * (1 - 1 / ratio));
      target = Math.pow(10, -redDb / 20);
    }
    const coeff = target < gain ? attackCoeff : releaseCoeff;
    gain = target + (gain - target) * coeff;
    env[f] = gain;
  }
  return env;
}
/** Deterministic sample-accurate stereo mixdown (gain/pan/EQ/fades/automation/ducking). */
export function mixdown(tracks: MixTrack[]): MixdownResult {
  let totalLen = 0;
  const prepared = tracks.map((tr) => {
    let samples = toStereo44100(tr.audio);
    for (const eq of tr.eq ?? []) samples = applyBiquad(samples, biquadCoeffs(eq, MIX_SR));
    const startSamp = Math.round((tr.start ?? 0) * MIX_SR);
    totalLen = Math.max(totalLen, startSamp + samples.length);
    return { tr, samples, startSamp };
  });
  const left = new Float32Array(totalLen);
  const right = new Float32Array(totalLen);
  for (const { tr, samples, startSamp } of prepared) {
    const pan = Math.max(-1, Math.min(1, tr.pan ?? 0));
    const gl = Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = Math.sin(((pan + 1) * Math.PI) / 4);
    const baseDb = tr.gainDb ?? 0;
    const duckEnv = tr.duck ? duckEnvelope(tr.duck.sidechain, tr.start ?? 0, samples.length, tr.duck) : null;
    const hop = Math.floor(MIX_SR * 0.01);
    for (let i = 0; i < samples.length; i++) {
      const t = (startSamp + i) / MIX_SR;
      let g = Math.pow(10, gainAt(tr.automation ?? [], t, baseDb) / 20);
      const dur = samples.length / MIX_SR;
      const localT = i / MIX_SR;
      if (tr.fadeIn && localT < tr.fadeIn) g *= localT / tr.fadeIn;
      if (tr.fadeOut && dur - localT < tr.fadeOut) g *= Math.max(0, (dur - localT) / tr.fadeOut);
      if (duckEnv) {
        const fi = Math.floor(i / hop);
        const f0 = duckEnv[Math.min(fi, duckEnv.length - 1)]!;
        const f1 = duckEnv[Math.min(fi + 1, duckEnv.length - 1)]!;
        const u = (i % hop) / hop;
        g *= f0 + (f1 - f0) * u;
      }
      const v = samples[i]! * g;
      left[startSamp + i]! += v * gl;
      right[startSamp + i]! += v * gr;
    }
  }
  const mono = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) mono[i] = (left[i]! + right[i]!) / 2;
  return { samples: mono, sampleRate: MIX_SR, channelCount: 1, duration: totalLen / MIX_SR, left, right };
}
/** BS.1770-style K-weighting (shelf + highpass) at 44.1kHz (RBJ formulas). */
export function kWeight(samples: Float32Array, channelCount = 1): Float32Array {
  const sr = MIX_SR;
  const shelf = biquadCoeffs({ type: "lowShelf", freq: 1681, gainDb: 3.9998, q: 0.7071 }, sr);
  const hp = biquadCoeffs({ type: "highpass", freq: 38.135, q: 0.5003271 }, sr);
  void channelCount;
  return applyBiquad(applyBiquad(samples, shelf), hp);
}
export interface LoudnessReport { integratedLufs: number; truePeakDbTp: number; loudnessRange?: number }
export function measureLoudness(samples: Float32Array, sampleRate = MIX_SR): LoudnessReport {
  const mono = sampleRate === MIX_SR ? samples : resample(samples, sampleRate, MIX_SR);
  const weighted = kWeight(mono);
  const block = Math.floor(MIX_SR * 0.4);
  const hop = Math.floor(MIX_SR * 0.1);
  const blockLoudness: number[] = [];
  for (let start = 0; start + block <= weighted.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += weighted[i]! * weighted[i]!;
    const meanSquare = sum / block;
    blockLoudness.push(meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity);
  }
  const finite = blockLoudness.filter(Number.isFinite);
  let integrated = -Infinity;
  if (finite.length) {
    const absGated = finite.filter((l) => l > -70);
    const ungated = -0.691 + 10 * Math.log10(absGated.reduce((a, l) => a + Math.pow(10, (l + 0.691) / 10), 0) / Math.max(1, absGated.length));
    const relGate = ungated - 10;
    const relGated = finite.filter((l) => l > -70 && l > relGate);
    integrated = -0.691 + 10 * Math.log10(relGated.reduce((a, l) => a + Math.pow(10, (l + 0.691) / 10), 0) / Math.max(1, relGated.length));
  }
  // true peak: 4x linear-interp oversampling
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    peak = Math.max(peak, Math.abs(mono[i]!));
    if (i + 1 < mono.length) {
      for (let k = 1; k < 4; k++) {
        const v = mono[i]! + (mono[i + 1]! - mono[i]!) * (k / 4);
        peak = Math.max(peak, Math.abs(v));
      }
    }
  }
  const sorted = [...finite].sort((a, b) => a - b);
  const lra = sorted.length > 1 ? sorted[Math.floor(sorted.length * 0.95)]! - sorted[Math.floor(sorted.length * 0.1)]! : 0;
  return { integratedLufs: integrated, truePeakDbTp: peak > 0 ? 20 * Math.log10(peak) : -Infinity, loudnessRange: lra };
}
/** Gain-adjust a mono mix to a loudness target with a true-peak ceiling. */
export function normalizeLoudness(samples: Float32Array, sampleRate: number, targetLufs = -14, ceilingDbTp = -1): { samples: Float32Array; report: LoudnessReport & { gainDb: number; achievedLufs: number } } {
  const before = measureLoudness(samples, sampleRate);
  let gainDb = Number.isFinite(before.integratedLufs) ? targetLufs - before.integratedLufs : 0;
  const g = Math.pow(10, gainDb / 20);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]! * g));
  const ceiling = Math.pow(10, ceilingDbTp / 20);
  if (peak > ceiling && peak > 0) {
    const scaleDown = ceiling / peak;
    gainDb += 20 * Math.log10(scaleDown);
  }
  const gg = Math.pow(10, gainDb / 20);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-ceiling, Math.min(ceiling, samples[i]! * gg));
  const after = measureLoudness(out, sampleRate);
  return { samples: out, report: { ...after, integratedLufs: after.integratedLufs, gainDb, achievedLufs: after.integratedLufs } };
}
