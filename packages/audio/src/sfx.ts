import { Mulberry32 } from "@animatic/core";
import type { DecodedAudio } from "@animatic/lipsync";
import { applyBiquad, biquadCoeffs } from "./mixer.js";

export type SfxKind = "footstep" | "impact" | "whoosh" | "pop" | "boing" | "ding" | "click" | "laser" | "door" | "rustle" | "thud" | "splash";
export const SFX_KINDS: SfxKind[] = ["footstep", "impact", "whoosh", "pop", "boing", "ding", "click", "laser", "door", "rustle", "thud", "splash"];
export type Surface = "wood" | "grass" | "stone" | "snow" | "sand";
export interface SfxOptions { seed?: number | string; duration?: number; freq?: number; surface?: Surface; sampleRate?: number; gain?: number }
function noiseBuf(rand: Mulberry32, n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rand.next() * 2 - 1;
  return out;
}
function envAttackDecay(n: number, attack: number, decayTau: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.min(1, i / Math.max(1, attack));
    out[i] = a * Math.exp(-i / Math.max(1, decayTau));
  }
  return out;
}
function toneOsc(sr: number, n: number, freqAt: (t: number, u: number) => number, type: "sine" | "saw" | "square" = "sine", phase0 = 0): Float32Array {
  const out = new Float32Array(n);
  let phase = phase0;
  for (let i = 0; i < n; i++) {
    const f = freqAt(i / sr, n > 1 ? i / (n - 1) : 0);
    phase += (2 * Math.PI * f) / sr;
    if (type === "sine") out[i] = Math.sin(phase);
    else if (type === "square") out[i] = Math.sin(phase) >= 0 ? 0.7 : -0.7;
    else out[i] = ((phase / (2 * Math.PI)) % 1) * 2 - 1;
  }
  return out;
}
function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! * b[i]!;
  return out;
}
function addInto(dst: Float32Array, src: Float32Array, gain = 1, offset = 0): void {
  for (let i = 0; i < src.length && offset + i < dst.length; i++) dst[offset + i]! += src[i]! * gain;
}
/** Procedural, seedable SFX synthesizer (license-free default pack). */
export function synthSfx(kind: SfxKind, opts: SfxOptions = {}): DecodedAudio {
  const sr = opts.sampleRate ?? 22050;
  const rand = new Mulberry32(opts.seed ?? `${kind}:1`);
  const gain = opts.gain ?? 0.8;
  const mkNoise = (dur: number) => noiseBuf(rand, Math.floor(dur * sr));
  const lp = (freq: number) => biquadCoeffs({ type: "lowpass", freq, q: 0.7 }, sr);
  const hp = (freq: number) => biquadCoeffs({ type: "highpass", freq, q: 0.7 }, sr);
  const bp = (freq: number, q = 1.2) => biquadCoeffs({ type: "peaking", freq, gainDb: 10, q }, sr);
  let samples: Float32Array;
  switch (kind) {
    case "footstep": {
      const surf = opts.surface ?? "wood";
      const dur = opts.duration ?? 0.16;
      const n = Math.floor(dur * sr);
      const spec: Record<Surface, { lp: number; thump: number; crunch: number }> = {
        wood: { lp: 900, thump: 140, crunch: 0.25 }, grass: { lp: 500, thump: 90, crunch: 0.55 },
        stone: { lp: 1400, thump: 200, crunch: 0.15 }, snow: { lp: 350, thump: 60, crunch: 0.8 }, sand: { lp: 700, thump: 80, crunch: 0.5 },
      };
      const sp = spec[surf];
      const noise = applyBiquad(mkNoise(dur), lp(sp.lp));
      const thump = multiply(toneOsc(sr, n, (t) => Math.max(30, sp.thump * Math.exp(-t * 30))), envAttackDecay(n, 40, sr * 0.03));
      const crunch = multiply(applyBiquad(mkNoise(dur), hp(1800)), envAttackDecay(n, 20, sr * 0.02));
      samples = new Float32Array(n);
      addInto(samples, thump, 0.8);
      addInto(samples, multiply(noise, envAttackDecay(n, 60, sr * 0.035)), 0.7);
      addInto(samples, crunch, sp.crunch);
      break;
    }
    case "impact":
    case "thud": {
      const dur = opts.duration ?? 0.28;
      const n = Math.floor(dur * sr);
      const body = multiply(toneOsc(sr, n, (t) => Math.max(35, 130 * Math.exp(-t * 18)) ), envAttackDecay(n, 30, sr * 0.06));
      const snap = multiply(applyBiquad(mkNoise(dur), lp(900)), envAttackDecay(n, 15, sr * 0.015));
      samples = new Float32Array(n);
      addInto(samples, body, 0.9); addInto(samples, snap, 0.7);
      break;
    }
    case "whoosh": {
      const dur = opts.duration ?? 0.35;
      const n = Math.floor(dur * sr);
      let noise = mkNoise(dur);
      noise = applyBiquad(noise, bp(900, 1.1));
      const env = new Float32Array(n);
      for (let i = 0; i < n; i++) { const u = i / n; env[i] = Math.sin(Math.PI * u) ** 1.5; }
      samples = multiply(noise, env);
      break;
    }
    case "pop": {
      const dur = opts.duration ?? 0.12;
      const n = Math.floor(dur * sr);
      samples = multiply(toneOsc(sr, n, (t, u) => 300 + u * 700), envAttackDecay(n, 25, sr * 0.025));
      break;
    }
    case "boing": {
      const dur = opts.duration ?? 0.5;
      const n = Math.floor(dur * sr);
      const f0 = opts.freq ?? 160;
      samples = multiply(
        toneOsc(sr, n, (t) => f0 * (1 + 0.9 * Math.exp(-t * 6) * Math.sin(t * 22))),
        envAttackDecay(n, 60, sr * 0.14),
      );
      break;
    }
    case "ding": {
      const dur = opts.duration ?? 0.9;
      const n = Math.floor(dur * sr);
      const f0 = opts.freq ?? 880;
      samples = new Float32Array(n);
      for (const [mult, g] of [[1, 0.7], [1.5, 0.35], [2, 0.22], [2.99, 0.1]] as Array<[number, number]>) {
        addInto(samples, multiply(toneOsc(sr, n, () => f0 * mult), envAttackDecay(n, 40, sr * 0.22)), g);
      }
      break;
    }
    case "click": {
      const dur = opts.duration ?? 0.05;
      const n = Math.floor(dur * sr);
      samples = multiply(applyBiquad(mkNoise(dur), hp(2500)), envAttackDecay(n, 5, sr * 0.008));
      break;
    }
    case "laser": {
      const dur = opts.duration ?? 0.22;
      const n = Math.floor(dur * sr);
      samples = multiply(toneOsc(sr, n, (t, u) => 1500 * Math.exp(-u * 3.2) + 80, "saw"), envAttackDecay(n, 10, sr * 0.07));
      break;
    }
    case "door": {
      const dur = opts.duration ?? 0.9;
      const n = Math.floor(dur * sr);
      const creak = multiply(
        toneOsc(sr, n, (t) => 90 + 60 * Math.sin(t * 9) + 30 * Math.sin(t * 23), "saw"),
        envAttackDecay(n, Math.floor(sr * 0.15), sr * 0.25),
      );
      samples = applyBiquad(creak, lp(700));
      const thunkAt = Math.floor(n * 0.82);
      const thunk = multiply(toneOsc(sr, Math.floor(sr * 0.12), (t) => Math.max(35, 110 * Math.exp(-t * 25))), envAttackDecay(Math.floor(sr * 0.12), 20, sr * 0.03));
      addInto(samples, thunk, 0.9, thunkAt);
      break;
    }
    case "rustle": {
      const dur = opts.duration ?? 0.4;
      const n = Math.floor(dur * sr);
      const noise = applyBiquad(mkNoise(dur), bp(2600, 0.8));
      const env = new Float32Array(n);
      for (let i = 0; i < n; i++) env[i] = (0.4 + 0.6 * Math.abs(Math.sin(i / sr * 23 + Math.sin(i / sr * 7)))) * Math.exp(-i / (sr * dur * 0.7));
      samples = multiply(noise, env);
      break;
    }
    case "splash": {
      const dur = opts.duration ?? 0.45;
      const n = Math.floor(dur * sr);
      const noise = applyBiquad(mkNoise(dur), lp(1200));
      const env = new Float32Array(n);
      for (let i = 0; i < n; i++) { const u = i / n; env[i] = Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.6 + 0.4 * Math.sin(u * 40)); }
      samples = multiply(noise, env);
      break;
    }
  }
  // gentle limiter-ish normalization to gain
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? (gain * 0.9) / peak : 1;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i]! * scale));
  return { samples: out, sampleRate: sr, channelCount: 1, duration: out.length / sr };
}
export function footstepSfx(surface: Surface, opts: SfxOptions = {}): DecodedAudio {
  return synthSfx("footstep", { ...opts, surface });
}
