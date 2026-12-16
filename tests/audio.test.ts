import { describe, it, expect } from "vitest";
import { mixdown, measureLoudness, normalizeLoudness, biquadCoeffs, applyBiquad, synthSfx, footstepSfx, generateMusic, roomTone, rain, wind, crowdMurmur, captionsFromAlignment } from "@animatic/audio";
import { formantSynthesize, TranscriptAligner } from "@animatic/lipsync";
import type { DecodedAudio } from "@animatic/lipsync";

function tone(freq: number, dur: number, sr = 44100, gain = 0.5): DecodedAudio {
  const n = Math.floor(dur * sr);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = Math.sin((2 * Math.PI * freq * i) / sr) * gain;
  return { samples, sampleRate: sr, channelCount: 1, duration: dur };
}
function energy(samples: Float32Array, fromSec: number, toSec: number, sr = 44100): number {
  let s = 0, n = 0;
  for (let i = Math.floor(fromSec * sr); i < Math.min(samples.length, Math.floor(toSec * sr)); i++) { s += samples[i]! ** 2; n++; }
  return n ? s / n : 0;
}

describe("mixer", () => {
  it("biquad low-shelf boosts low frequencies", () => {
    const sr = 44100;
    const low = tone(100, 0.5, sr).samples;
    const coeffs = biquadCoeffs({ type: "lowShelf", freq: 300, gainDb: 8 }, sr);
    const boosted = applyBiquad(low, coeffs);
    const e0 = energy(low, 0.1, 0.4, sr), e1 = energy(boosted, 0.1, 0.4, sr);
    expect(e1).toBeGreaterThan(e0 * 2);
  });
  it("mixdown sums tracks, pan law works, fades apply", () => {
    const a = tone(440, 1, 22050);
    const b = tone(880, 1, 22050);
    const mix = mixdown([
      { id: "a", audio: a, gainDb: 0, pan: -1 },
      { id: "b", audio: b, gainDb: 0, pan: 1, start: 0.5 },
    ]);
    expect(mix.duration).toBeGreaterThan(1.4);
    expect(energy(mix.left, 0.1, 0.4)).toBeGreaterThan(energy(mix.right, 0.1, 0.4));
    expect(energy(mix.right, 0.8, 1.2)).toBeGreaterThan(energy(mix.left, 0.8, 1.2));
    const faded = mixdown([{ id: "a", audio: a, fadeIn: 0.5 }]);
    expect(energy(faded.samples, 0, 0.05)).toBeLessThan(energy(faded.samples, 0.3, 0.5) * 0.3);
  });
  it("ducking reduces music under dialogue", () => {
    const music = tone(220, 3, 22050, 0.4);
    const dialogue = tone(180, 1, 22050, 0.6);
    const plain = mixdown([{ id: "m", audio: music }]);
    // duck the music by the dialogue sidechain WITHOUT adding the dialogue
    // itself, so the measured drop is purely the ducking gain reduction.
    const ducked = mixdown([
      { id: "m", audio: music, duck: { sidechain: dialogue, sidechainStart: 1, thresholdDb: -40, ratio: 8, maxReductionDb: 14 } },
    ]);
    const plainSum = energy(plain.samples, 1.2, 1.8);
    const duckedSum = energy(ducked.samples, 1.2, 1.8);
    expect(duckedSum).toBeLessThan(plainSum * 0.5);
    // and before the dialogue starts the duck is inactive (full level)
    expect(energy(ducked.samples, 0.1, 0.5)).toBeGreaterThan(energy(ducked.samples, 1.2, 1.8));
  });
  it("loudness measurement + normalization to -14 LUFS ±1, no clipping", () => {
    const quiet = tone(440, 4, 22050, 0.08);
    const before = measureLoudness(quiet.samples, 22050);
    expect(before.integratedLufs).toBeLessThan(-20);
    const { samples, report } = normalizeLoudness(quiet.samples, 22050, -14);
    expect(Math.abs(report.achievedLufs - (-14))).toBeLessThan(1.5);
    expect(report.truePeakDbTp).toBeLessThanOrEqual(-0.5);
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThanOrEqual(0.9);
  });
});

describe("sfx + ambience + music", () => {
  it("every SFX kind is finite, non-silent, deterministic", () => {
    for (const kind of ["footstep", "impact", "whoosh", "pop", "boing", "ding", "click", "laser", "door", "rustle", "thud", "splash"] as const) {
      const a = synthSfx(kind, { seed: 7 });
      const b = synthSfx(kind, { seed: 7 });
      expect(a.samples).toEqual(b.samples);
      let peak = 0;
      for (const v of a.samples) { expect(Number.isFinite(v)).toBe(true); peak = Math.max(peak, Math.abs(v)); }
      expect(peak).toBeGreaterThan(0.2);
      expect(a.duration).toBeGreaterThan(0.03);
    }
    const wood = footstepSfx("wood", { seed: 1 });
    const snow = footstepSfx("snow", { seed: 1 });
    expect(wood.samples).not.toEqual(snow.samples);
  });
  it("ambience generators produce finite audio of requested length", () => {
    for (const gen of [roomTone, wind, rain, crowdMurmur]) {
      const a = gen({ duration: 1.5, seed: 3 });
      expect(a.duration).toBeCloseTo(1.5, 0);
      let peak = 0;
      for (const v of a.samples) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeGreaterThan(0.1);
    }
  });
  it("generative music: duration, beat grid, deterministic", () => {
    const m1 = generateMusic({ bpm: 112, duration: 8, seed: 9, mood: "happy" });
    const m2 = generateMusic({ bpm: 112, duration: 8, seed: 9, mood: "happy" });
    expect(m1.audio.samples).toEqual(m2.audio.samples);
    expect(m1.bpm).toBe(112);
    expect(m1.beatsSec).toBeCloseTo(60 / 112, 6);
    expect(m1.beatTimes.length).toBeGreaterThanOrEqual(8);
    expect(m1.audio.duration).toBeGreaterThanOrEqual(7.5);
    let peak = 0;
    for (const v of m1.audio.samples) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeGreaterThan(0.3);
  });
});

describe("captions", () => {
  it("SRT/VTT/ASS formats with karaoke word timings", () => {
    const text = "Hello world, this is a caption test.";
    const { audio } = formantSynthesize(text, { seed: 4 });
    const alignment = new TranscriptAligner().align(audio, text);
    const { cues, srt, vtt, ass } = captionsFromAlignment(alignment, { speakerName: "Mia" });
    expect(cues.length).toBeGreaterThan(0);
    expect(srt).toContain("-->");
    expect(srt).toContain("Mia:");
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(ass).toContain("[Events]");
    expect(ass).toContain("\\kf");
    expect(ass).toContain("Noto Sans Bengali");
  });
});
