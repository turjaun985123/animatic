import { Mulberry32 } from "@animatic/core";
import type { DecodedAudio } from "@animatic/lipsync";
import { applyBiquad, biquadCoeffs } from "./mixer.js";
import { synthSfx } from "./sfx.js";

export type MusicMood = "happy" | "calm" | "tense" | "sad" | "excited";
export interface MusicOptions {
  bpm?: number; key?: string; mood?: MusicMood; duration?: number;
  seed?: number | string; sampleRate?: number; drums?: boolean; melody?: boolean;
}
export interface GeneratedMusic { audio: DecodedAudio; bpm: number; key: string; beatsSec: number; beatTimes: number[]; chords: string[] }
const NOTE_SEMITONES: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
function freqOf(root: string, semitoneOffset: number, octave = 4): number {
  const base = NOTE_SEMITONES[root] ?? 0;
  const midi = 60 + base + semitoneOffset + (octave - 4) * 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}
const PROGRESSIONS: Record<MusicMood, number[][]> = {
  happy: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [4, 7, 11]],
  calm: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]],
  tense: [[0, 3, 6], [0, 3, 6], [1, 5, 8], [0, 3, 6]],
  sad: [[9, 12, 16], [5, 9, 12], [7, 11, 14], [4, 7, 11]],
  excited: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [9, 12, 16]],
};
function tone(sr: number, start: number, dur: number, freq: number, gain: number, type: "sine" | "saw" | "tri", out: Float32Array, envPow = 1): void {
  const s0 = Math.floor(start * sr), s1 = Math.min(out.length, Math.floor((start + dur) * sr));
  let phase = 0;
  for (let i = s0; i < s1; i++) {
    phase += (2 * Math.PI * freq) / sr;
    let v = 0;
    if (type === "sine") v = Math.sin(phase);
    else if (type === "saw") v = ((phase / (2 * Math.PI)) % 1) * 2 - 1;
    else v = (2 / Math.PI) * Math.asin(Math.sin(phase));
    const u = (i - s0) / Math.max(1, s1 - s0);
    const env = Math.min(1, u * 12) * Math.min(1, (1 - u) * 8 + 0.15) * Math.pow(1 - u, envPow * 0.4);
    out[i]! += v * gain * env;
  }
}
/** License-free generative music loop (chords + bass + optional melody/drums). */
export function generateMusic(opts: MusicOptions = {}): GeneratedMusic {
  const sr = opts.sampleRate ?? 22050;
  const bpm = opts.bpm ?? 100;
  const key = opts.key ?? "C";
  const mood = opts.mood ?? "happy";
  const duration = opts.duration ?? 8;
  const rand = new Mulberry32(opts.seed ?? "music");
  const beatSec = 60 / bpm;
  const bars = Math.max(1, Math.round(duration / (beatSec * 4)));
  const totalDur = bars * 4 * beatSec;
  const out = new Float32Array(Math.ceil(totalDur * sr));
  const prog = PROGRESSIONS[mood];
  const chords: string[] = [];
  const beatTimes: number[] = [];
  const scale = [0, 2, 4, 7, 9, 12, 14, 16]; // major pentatonic-ish over root
  let melodyIdx = 2;
  for (let bar = 0; bar < bars; bar++) {
    const chord = prog[bar % prog.length]!;
    chords.push(chord.map((s) => `${key}+${s}`).join(","));
    const barStart = bar * 4 * beatSec;
    for (let beat = 0; beat < 4; beat++) beatTimes.push(barStart + beat * beatSec);
    // pad chord (whole bar) + bass on beats 1 & 3
    for (const semi of chord) {
      tone(sr, barStart, 4 * beatSec, freqOf(key, semi, 4) * 0.5, 0.055, "saw", out, 0.6);
      tone(sr, barStart, 4 * beatSec, freqOf(key, semi, 4) * 0.503, 0.04, "saw", out, 0.6);
    }
    tone(sr, barStart, beatSec * 1.8, freqOf(key, chord[0]!, 2), 0.22, "tri", out);
    tone(sr, barStart + 2 * beatSec, beatSec * 1.8, freqOf(key, chord[0]!, 2), 0.2, "tri", out);
    tone(sr, barStart + 3 * beatSec, beatSec * 0.9, freqOf(key, chord[0]! + 7, 2), 0.14, "tri", out);
    if (opts.melody !== false) {
      for (let beat = 0; beat < 4; beat++) {
        if (rand.next() < 0.22) continue;
        melodyIdx = Math.max(0, Math.min(scale.length - 1, melodyIdx + Math.floor(rand.range(-2, 3))));
        const noteFreq = freqOf(key, scale[melodyIdx]!, 5);
        tone(sr, barStart + beat * beatSec, beatSec * 0.85, noteFreq, 0.13, "tri", out);
      }
    }
  }
  // soft lowpass polish
  const polished = applyBiquad(out, biquadCoeffs({ type: "lowpass", freq: 5200, q: 0.6 }, sr));
  out.set(polished);
  if (opts.drums !== false) {
    const kick = synthSfx("thud", { seed: "kick", duration: 0.18, sampleRate: sr, gain: 0.9 }).samples;
    const hat = synthSfx("click", { seed: "hat", duration: 0.05, sampleRate: sr, gain: 0.35 }).samples;
    const snare = synthSfx("impact", { seed: "snare", duration: 0.14, sampleRate: sr, gain: 0.4 }).samples;
    beatTimes.forEach((bt, i) => {
      const s0 = Math.floor(bt * sr);
      for (let k = 0; k < kick.length && s0 + k < out.length; k++) out[s0 + k]! += kick[k]! * 0.8;
      const off = (i % 2 === 0 ? s0 : s0 + Math.floor(sr * beatSec * 0.5));
      for (let k = 0; k < hat.length && off + k < out.length; k++) out[off + k]! += hat[k]!;
      if (i % 4 === 1 || i % 4 === 3) for (let k = 0; k < snare.length && s0 + k < out.length; k++) out[s0 + k]! += snare[k]! * 0.7;
    });
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const norm = peak > 0 ? 0.75 / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-0.95, Math.min(0.95, out[i]! * norm));
  return {
    audio: { samples: out, sampleRate: sr, channelCount: 1, duration: out.length / sr },
    bpm, key, beatsSec: beatSec, beatTimes, chords,
  };
}
// ---------- Ambience generators (seeded, license-free) ----------
function shapedNoise(rand: Mulberry32, sr: number, dur: number, lpFreq: number, lfoHz: number, lfoDepth: number): Float32Array {
  const n = Math.floor(dur * sr);
  let raw: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = rand.next() * 2 - 1;
  raw = applyBiquad(raw, biquadCoeffs({ type: "lowpass", freq: lpFreq, q: 0.7 }, sr));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = 1 - lfoDepth + lfoDepth * (0.5 + 0.5 * Math.sin(2 * Math.PI * lfoHz * (i / sr)));
    out[i] = raw[i]! * env * 0.5;
  }
  return out;
}
export function roomTone(opts: { duration?: number; seed?: number | string; sampleRate?: number } = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const dur = opts.duration ?? 4;
  const rand = new Mulberry32(opts.seed ?? "room");
  let samples = shapedNoise(rand, sr, dur, 420, 0.13, 0.25);
  const hum = toneOscSimple(sr, samples.length, 50, 0.05);
  for (let i = 0; i < samples.length; i++) samples[i]! += hum[i]!;
  return finish(samples, sr);
}
export function wind(opts: { duration?: number; seed?: number | string; sampleRate?: number; strength?: number } = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const rand = new Mulberry32(opts.seed ?? "wind");
  const samples = shapedNoise(rand, sr, opts.duration ?? 5, 800, 0.23, 0.75);
  const scaled = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) scaled[i] = samples[i]! * (opts.strength ?? 1);
  return finish(scaled, sr);
}
export function rain(opts: { duration?: number; seed?: number | string; sampleRate?: number } = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const dur = opts.duration ?? 5;
  const rand = new Mulberry32(opts.seed ?? "rain");
  const base = shapedNoise(rand, sr, dur, 3600, 0.4, 0.2);
  // patter drops
  for (let d = 0; d < dur * 14; d++) {
    const at = Math.floor(rand.next() * base.length);
    const len = Math.floor(0.03 * sr);
    for (let i = 0; i < len && at + i < base.length; i++) base[at + i]! += (rand.next() * 2 - 1) * Math.exp(-i / (sr * 0.008)) * 0.35;
  }
  return finish(base, sr);
}
export function crowdMurmur(opts: { duration?: number; seed?: number | string; sampleRate?: number } = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const dur = opts.duration ?? 5;
  const rand = new Mulberry32(opts.seed ?? "crowd");
  let samples = shapedNoise(rand, sr, dur, 1100, 0.9, 0.55);
  samples = applyBiquad(samples, biquadCoeffs({ type: "peaking", freq: 900, gainDb: 5, q: 0.8 }, sr));
  // sparse voice-like chirps
  for (let c = 0; c < dur * 3; c++) {
    const at = Math.floor(rand.next() * Math.max(1, samples.length - sr * 0.2));
    const f0 = rand.range(90, 260);
    for (let i = 0; i < sr * 0.18 && at + i < samples.length; i++) {
      const u = i / (sr * 0.18);
      samples[at + i]! += Math.sin(2 * Math.PI * f0 * (i / sr)) * Math.sin(Math.PI * u) * 0.05;
    }
  }
  return finish(samples, sr);
}
export function cityHum(opts: { duration?: number; seed?: number | string; sampleRate?: number } = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const dur = opts.duration ?? 5;
  const rand = new Mulberry32(opts.seed ?? "city");
  let samples = shapedNoise(rand, sr, dur, 600, 0.07, 0.35);
  const hum = toneOscSimple(sr, samples.length, 100, 0.06);
  for (let i = 0; i < samples.length; i++) samples[i]! += hum[i]!;
  return finish(samples, sr);
}
function toneOscSimple(sr: number, n: number, freq: number, gain: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * freq * i) / sr) * gain;
  return out;
}
function finish(samples: Float32Array, sr: number): DecodedAudio {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 0.65 / peak : 1;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i]! * scale;
  return { samples: out, sampleRate: sr, channelCount: 1, duration: out.length / sr };
}
