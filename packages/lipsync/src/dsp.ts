import type { DecodedAudio } from "./wav.js";
import { resample } from "./wav.js";

export function hannWindow(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1 || 1)));
  return w;
}
function fftInPlace(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]!, ti = im[i]!; re[i] = re[j]!; im[i] = im[j]!; re[j] = tr; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (inverse ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1, cwi = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j]!, ui = im[i + j]!;
        const vr = re[i + j + (len >> 1)]!, vi = im[i + j + (len >> 1)]!;
        const fr = vr * cwr - vi * cwi, fi = vr * cwi + vi * cwr;
        re[i + j] = ur + fr; im[i + j] = ui + fi;
        re[i + j + len / 2] = ur - fr; im[i + j + len / 2] = ui - fi;
        const nwr = cwr * wr - cwi * wi; cwi = cwr * wi + cwi * wr; cwr = nwr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] = re[i]! / n; im[i] = im[i]! / n; }
}
export function fft(input: Float32Array): { re: Float64Array; im: Float64Array } {
  let n = 1; while (n < input.length) n <<= 1;
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(input.subarray(0, Math.min(input.length, n)));
  fftInPlace(re, im, false);
  return { re, im };
}
export function ifft(reIn: Float64Array, imIn: Float64Array): { re: Float64Array; im: Float64Array } {
  const re = new Float64Array(reIn), im = new Float64Array(imIn);
  fftInPlace(re, im, true);
  return { re, im };
}
export function magnitudeSpectrum(frame: Float32Array): Float64Array {
  const { re, im } = fft(frame);
  const half = re.length / 2;
  const mags = new Float64Array(half);
  for (let i = 0; i < half; i++) mags[i] = Math.hypot(re[i]!, im[i]!);
  return mags;
}
export function rms(frame: Float32Array): number {
  let s = 0; for (let i = 0; i < frame.length; i++) s += frame[i]! * frame[i]!;
  return Math.sqrt(s / Math.max(1, frame.length));
}
export function spectralCentroid(mags: Float64Array, sampleRate: number, fftSize: number): number {
  let num = 0, den = 0;
  for (let i = 0; i < mags.length; i++) { const f = (i * sampleRate) / fftSize; num += f * mags[i]!; den += mags[i]!; }
  return den > 1e-12 ? num / den : 0;
}
export function zeroCrossingRate(frame: Float32Array): number {
  let crossings = 0;
  for (let i = 1; i < frame.length; i++) if ((frame[i - 1]! < 0) !== (frame[i]! < 0)) crossings++;
  return crossings / frame.length;
}
export function highBandRatio(mags: Float64Array, sampleRate: number, fftSize: number, cutoffHz = 4000): number {
  let lo = 0, hi = 0;
  for (let i = 0; i < mags.length; i++) { const f = (i * sampleRate) / fftSize; if (f < cutoffHz) lo += mags[i]! * mags[i]!; else hi += mags[i]! * mags[i]!; }
  const tot = lo + hi;
  return tot > 1e-18 ? hi / tot : 0;
}
const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1);
export function melFilterbank(sampleRate: number, fftSize: number, nMel = 24, fmin = 20, fmax?: number): Float32Array[] {
  const fMax = fmin === undefined || fmax === undefined ? sampleRate / 2 : fmax;
  const mMin = hzToMel(fmin), mMax = hzToMel(fMax);
  const melPoints: number[] = [];
  for (let i = 0; i < nMel + 2; i++) melPoints.push(melToHz(mMin + ((mMax - mMin) * i) / (nMel + 1)));
  const binHz = sampleRate / fftSize;
  const filters: Float32Array[] = [];
  for (let m = 1; m <= nMel; m++) {
    const f = new Float32Array(fftSize / 2);
    const left = melPoints[m - 1]!, center = melPoints[m]!, right = melPoints[m + 1]!;
    for (let k = 0; k < f.length; k++) {
      const freq = k * binHz;
      if (freq >= left && freq <= center) f[k] = (freq - left) / Math.max(1e-9, center - left);
      else if (freq > center && freq <= right) f[k] = (right - freq) / Math.max(1e-9, right - center);
    }
    filters.push(f);
  }
  return filters;
}
export function mfccLiteFromSpectrum(mags: Float64Array, filters: Float32Array[], nCoeff = 12): Float32Array {
  const logMel = new Float64Array(filters.length);
  for (let m = 0; m < filters.length; m++) {
    let e = 0; const f = filters[m]!;
    for (let k = 0; k < Math.min(f.length, mags.length); k++) e += f[k]! * mags[k]! * mags[k]!;
    logMel[m] = Math.log(Math.max(1e-12, e));
  }
  const out = new Float32Array(nCoeff);
  for (let c = 0; c < nCoeff; c++) {
    let s = 0;
    for (let m = 0; m < logMel.length; m++) s += logMel[m]! * Math.cos((Math.PI * c * (m + 0.5)) / logMel.length);
    out[c] = s * (c === 0 ? 0.5 : 1);
  }
  return out;
}
/** FFT-autocorrelation pitch estimate (YIN-lite peak picking). Returns {f0, voiced, strength}. */
export function estimatePitch(frame: Float32Array, sampleRate: number, fmin = 60, fmax = 400): { f0: number; voiced: boolean; strength: number } {
  const n = frame.length;
  if (n < 64 || rms(frame) < 1e-4) return { f0: 0, voiced: false, strength: 0 };
  let size = 1; while (size < n * 2) size <<= 1;
  const re = new Float64Array(size), im = new Float64Array(size);
  const win = hannWindow(n);
  for (let i = 0; i < n; i++) re[i] = frame[i]! * win[i]!;
  const fre = new Float64Array(re), fim = new Float64Array(im);
  fftInPlace(fre, fim, false);
  for (let i = 0; i < size; i++) { const p = fre[i]! * fre[i]! + fim[i]! * fim[i]!; fre[i] = p; fim[i] = 0; }
  fftInPlace(fre, fim, true);
  const minLag = Math.max(2, Math.floor(sampleRate / fmax));
  const maxLag = Math.min(n - 1, Math.ceil(sampleRate / fmin));
  if (maxLag <= minLag) return { f0: 0, voiced: false, strength: 0 };
  const norm0 = fre[0]! || 1;
  let bestLag = minLag, bestVal = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) { const v = fre[lag]! / norm0; if (v > bestVal) { bestVal = v; bestLag = lag; } }
  // parabolic interpolation
  let f0 = sampleRate / bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = fre[bestLag - 1]!, y1 = fre[bestLag]!, y2 = fre[bestLag + 1]!;
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-18) { const shift = 0.5 * ((y0 - y2) / denom); f0 = sampleRate / (bestLag + shift); }
  }
  return { f0, voiced: bestVal > 0.55, strength: bestVal };
}
export interface AudioFrameFeatures {
  t: number; rms: number; centroid: number; zcr: number; highBand: number;
  pitch: number; pitchVoiced: boolean; pitchStrength: number; mfcc: Float32Array;
}
export interface FeatureOptions { frameSize?: number; hopSize?: number; sampleRate?: number; withPitch?: boolean; withMfcc?: boolean }
export function analyzeAudio(audio: DecodedAudio, opts: FeatureOptions = {}): AudioFrameFeatures[] {
  const targetSr = opts.sampleRate ?? 22050;
  let samples = audio.samples;
  let sr = audio.sampleRate;
  if (sr !== targetSr) { samples = resample(samples, sr, targetSr); sr = targetSr; }
  const frameSize = opts.frameSize ?? 1024;
  const hopSize = opts.hopSize ?? 256;
  const win = hannWindow(frameSize);
  const filters = opts.withMfcc === false ? [] : melFilterbank(sr, frameSize, 24);
  const out: AudioFrameFeatures[] = [];
  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    const frame = samples.subarray(start, start + frameSize);
    const windowed = new Float32Array(frameSize);
    for (let i = 0; i < frameSize; i++) windowed[i] = frame[i]! * win[i]!;
    const mags = magnitudeSpectrum(windowed);
    const pitch = opts.withPitch === false ? { f0: 0, voiced: false, strength: 0 } : estimatePitch(frame, sr);
    out.push({
      t: start / sr,
      rms: rms(frame),
      centroid: spectralCentroid(mags, sr, frameSize),
      zcr: zeroCrossingRate(frame),
      highBand: highBandRatio(mags, sr, frameSize),
      pitch: pitch.f0, pitchVoiced: pitch.voiced, pitchStrength: pitch.strength,
      mfcc: filters.length ? mfccLiteFromSpectrum(mags, filters) : new Float32Array(12),
    });
  }
  return out;
}
export interface SpeechSegment { start: number; end: number }
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx]!;
}
export function vadSegments(frames: AudioFrameFeatures[], opts: { hopSec?: number } = {}): { segments: SpeechSegment[]; hi: number; lo: number; speechFlag: boolean[] } {
  const hopSec = opts.hopSec ?? 256 / 22050;
  const rmsValues = frames.map((f) => f.rms);
  const noiseFloor = percentile(rmsValues, 20);
  const peak = percentile(rmsValues, 95);
  // Cap the noise-floor term by a peak-relative bound: on dense, loud speech
  // (few near-silent frames) p20 is itself speech-level, and uncapped
  // noiseFloor*1.8 pushes hi above most consonant frames, fragmenting
  // segments to vowel cores and understating speech duration downstream.
  const hi = Math.max(0.008, Math.min(noiseFloor * 1.8, peak * 0.3), peak * 0.06);
  // Wide hysteresis: stop closures (60-120ms of near-silence) and quiet
  // fricatives must not split segments — the merge-passes below handle gaps,
  // and a higher lo threshold reopens segments mid-word on continuous speech.
  const lo = Math.max(0.004, hi * 0.38);
  const flags: boolean[] = Array.from({ length: frames.length }, () => false);
  let speech = false;
  for (let i = 0; i < frames.length; i++) {
    const r = frames[i]!.rms;
    if (!speech && r > hi) speech = true;
    else if (speech && r < lo) speech = false;
    flags[i] = speech;
  }
  // Merge gaps < 250ms (stop closures and short inter-word dips), drop segments < 80ms.
  // Sentence pauses (≥400ms in the duration model) still split segments.
  const segs: SpeechSegment[] = [];
  let i = 0;
  while (i < frames.length) {
    if (!flags[i]) { i++; continue; }
    let j = i; while (j < frames.length && flags[j]) j++;
    segs.push({ start: frames[i]!.t, end: frames[Math.min(j, frames.length - 1)]!.t + hopSec });
    i = j;
  }
  const merged: SpeechSegment[] = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && s.start - last.end < 0.25) last.end = s.end;
    else merged.push({ ...s });
  }
  return { segments: merged.filter((s) => s.end - s.start >= 0.08), hi, lo, speechFlag: flags };
}
export function isSpeechAt(frames: AudioFrameFeatures[], vad: ReturnType<typeof vadSegments>, t: number): boolean {
  return vad.segments.some((s) => t >= s.start && t < s.end);
}
export function rmsAt(frames: AudioFrameFeatures[], t: number): number {
  let best = frames[0]?.rms ?? 0, bestD = Infinity;
  for (const f of frames) { const d = Math.abs(f.t - t); if (d < bestD) { bestD = d; best = f.rms; } }
  return best;
}
export function smooth(values: number[], window = 5): number[] {
  const out = Array.from({ length: values.length }, () => 0);
  const half = Math.floor(window / 2);
  for (let i = 0; i < values.length; i++) {
    let s = 0, c = 0;
    for (let k = -half; k <= half; k++) { const j = i + k; if (j >= 0 && j < values.length) { s += values[j]!; c++; } }
    out[i] = s / c;
  }
  return out;
}
