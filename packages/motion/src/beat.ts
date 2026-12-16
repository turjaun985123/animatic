import { deg, clampNum, Mulberry32, scalarTrack, type Track, type Vec2 } from "@animatic/core";
import { analyzeAudio, type DecodedAudio } from "@animatic/lipsync";
import { roleBone, type Rig } from "@animatic/rig";
import { bakeCharacterMotion, resolveIntensity, type CharSample, type GenOptions, type MotionOutput } from "./types.js";

export interface BeatGrid { bpm: number; period: number; phase: number; beats: number[]; downbeats: number[]; flux: number[]; hopSec: number }
/** Onset envelope from RMS + spectral-centroid flux (hand-written DSP). */
export function onsetEnvelope(audio: DecodedAudio): { flux: number[]; times: number[]; hopSec: number } {
  const frames = analyzeAudio(audio, { withPitch: false, withMfcc: false });
  const hopSec = frames.length > 1 ? frames[1]!.t - frames[0]!.t : 256 / 22050;
  const flux: number[] = [];
  const times: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    const prev = frames[i - 1];
    const dRms = prev ? Math.max(0, f.rms - prev.rms) : f.rms;
    const dCent = prev ? Math.max(0, (f.centroid - prev.centroid) / 8000) : 0;
    const dHi = prev ? Math.max(0, f.highBand - prev.highBand) * 0.5 : 0;
    flux.push(dRms * 6 + dCent * 0.4 + dHi);
    times.push(f.t);
  }
  return { flux, times, hopSec };
}
/** Tempo via autocorrelation of the onset envelope (comb-weighted harmonics). */
export function detectTempo(audio: DecodedAudio, opts: { minBpm?: number; maxBpm?: number } = {}): BeatGrid {
  const { flux, hopSec } = onsetEnvelope(audio);
  const duration = audio.duration;
  const minBpm = opts.minBpm ?? 50, maxBpm = opts.maxBpm ?? 200;
  const mean = flux.reduce((a, b) => a + b, 0) / Math.max(1, flux.length);
  const centered = flux.map((f) => f - mean);
  const minLag = Math.floor(60 / (maxBpm * hopSec));
  const maxLag = Math.min(flux.length - 1, Math.ceil(60 / (minBpm * hopSec)));
  let bestLag = minLag, bestScore = -Infinity;
  const lagScores = new Map<number, number>();
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0, n = 0;
    for (let i = 0; i + lag < centered.length; i++) { score += centered[i]! * centered[i + lag]!; n++; }
    const norm = n ? score / n : 0;
    // comb weighting: reward lags whose harmonics also align
    let comb = norm;
    for (const h of [2, 3]) {
      const hl = lag * h;
      if (hl >= centered.length) continue;
      let s = 0, c = 0;
      for (let i = 0; i + hl < centered.length; i++) { s += centered[i]! * centered[i + hl]!; c++; }
      comb += (c ? s / c : 0) * (h === 2 ? 0.3 : 0.15);
    }
    lagScores.set(lag, comb);
    if (comb > bestScore) { bestScore = comb; bestLag = lag; }
  }
  // Octave correction: prefer the shorter lag (double tempo) when comparable.
  for (let attempt = 0; attempt < 2; attempt++) {
    const half = Math.floor(bestLag / 2);
    if (half < minLag) break;
    const halfScore = lagScores.get(half) ?? -Infinity;
    if (halfScore >= bestScore * 0.82) { bestLag = half; bestScore = halfScore; }
    else break;
  }
  const period = bestLag * hopSec;
  const bpm = period > 0 ? 60 / period : 120;
  // phase: strongest flux peak in the first beat period
  let phaseIdx = 0, phaseVal = -Infinity;
  const searchEnd = Math.min(flux.length, bestLag);
  for (let i = 0; i < searchEnd; i++) if (flux[i]! > phaseVal) { phaseVal = flux[i]!; phaseIdx = i; }
  const phase = phaseIdx * hopSec;
  const beats: number[] = [];
  for (let t = phase; t <= duration; t += period) beats.push(t);
  // downbeat offset 0..3 maximizing flux at downbeats
  let bestOffset = 0, bestDownScore = -Infinity;
  for (let off = 0; off < 4; off++) {
    let s = 0;
    for (let i = off; i < beats.length; i += 4) {
      const idx = Math.min(flux.length - 1, Math.round(beats[i]! / hopSec));
      s += flux[idx] ?? 0;
    }
    if (s > bestDownScore) { bestDownScore = s; bestOffset = off; }
  }
  const downbeats = beats.filter((_, i) => i % 4 === bestOffset);
  return { bpm, period, phase, beats, downbeats, flux, hopSec };
}
export function beatPhaseAt(grid: Pick<BeatGrid, "period" | "phase">, t: number): { index: number; phase01: number } {
  const rel = Math.max(0, t - grid.phase);
  const index = Math.floor(rel / grid.period);
  return { index, phase01: grid.period > 0 ? (rel % grid.period) / grid.period : 0 };
}
export function beatPulse(t: number, grid: Pick<BeatGrid, "period" | "phase">, width = 0.35): number {
  const { phase01 } = beatPhaseAt(grid, t);
  return Math.exp(-phase01 / Math.max(0.05, width));
}
export interface DanceOptions extends GenOptions { start?: Vec2; duration?: number; beats?: BeatGrid; swing?: number }
function armPose(rig: Rig, side: "L" | "R", upperWorldDeg: number, foreWorldDeg: number, torsoWorldDeg = -90): CharSample["bones"] {
  const rest = new Map(rig.def.rig.bones.map((b) => [b.name, b.rot ?? 0]));
  const up = roleBone(rig, `upperArm_${side}`), fo = roleBone(rig, `forearm_${side}`);
  return {
    [up]: { rot: deg(upperWorldDeg - torsoWorldDeg) - (rest.get(up) ?? 0) },
    [fo]: { rot: deg(foreWorldDeg - upperWorldDeg) - (rest.get(fo) ?? 0) },
  };
}
type DanceMove = "bounce" | "sway" | "stepTouch" | "spin" | "robot" | "wave" | "point";
function danceSample(move: DanceMove, rig: Rig, t: number, grid: BeatGrid, start: Vec2, intensity: number): CharSample {
  const { index, phase01 } = beatPhaseAt(grid, t);
  const pulse = Math.exp(-phase01 / 0.4);
  const sway = Math.sin(2 * Math.PI * phase01 + (index % 2 === 0 ? 0 : Math.PI));
  const H = rig.def.height / 180;
  const hips = roleBone(rig, "hips"), head = roleBone(rig, "head");
  const thighL = roleBone(rig, "thigh_L"), thighR = roleBone(rig, "thigh_R");
  const shinL = roleBone(rig, "shin_L"), shinR = roleBone(rig, "shin_R");
  let bones: CharSample["bones"] = {};
  let rootX = start.x, rootY = start.y - pulse * 7 * H * intensity;
  const side = index % 2 === 0 ? 1 : -1;
  switch (move) {
    case "bounce":
      bones = {
        ...armPose(rig, "L", 120 + pulse * 30, 90), ...armPose(rig, "R", 60 - pulse * 30, 90),
        [thighL]: { rot: deg(-10) * pulse * intensity }, [thighR]: { rot: deg(-10) * pulse * intensity },
        [shinL]: { rot: deg(16) * pulse * intensity }, [shinR]: { rot: deg(16) * pulse * intensity },
        [hips]: { rot: deg(3) * sway * intensity }, [head]: { rot: deg(-4) * sway * intensity },
      };
      break;
    case "sway":
      rootX += sway * 14 * H * intensity;
      bones = {
        ...armPose(rig, "L", 125, 105 + sway * 25), ...armPose(rig, "R", 55, 75 - sway * 25),
        [hips]: { rot: deg(8) * sway * intensity }, [head]: { rot: deg(-7) * sway * intensity },
      };
      break;
    case "stepTouch": {
      const stepSide = index % 2 === 0 ? 1 : -1;
      rootX += stepSide * 20 * H * intensity * Math.sin(Math.PI * Math.min(1, phase01 * 1.6));
      const tap = phase01 < 0.4 ? Math.sin(Math.PI * phase01 / 0.4) : 0;
      bones = {
        ...armPose(rig, "L", 115, 140), ...armPose(rig, "R", 65, 40),
        [thighL]: { rot: stepSide > 0 ? -deg(14) * tap * intensity : 0 },
        [thighR]: { rot: stepSide < 0 ? -deg(14) * tap * intensity : 0 },
        [shinL]: { rot: stepSide > 0 ? deg(20) * tap * intensity : 0 },
        [shinR]: { rot: stepSide < 0 ? deg(20) * tap * intensity : 0 },
      };
      break;
    }
    case "spin":
      bones = {
        ...armPose(rig, "L", 170, 150), ...armPose(rig, "R", 10, 30),
        [hips]: { rot: deg(10) * side * intensity },
      };
      rootY -= pulse * 4 * H;
      break;
    case "robot": {
      const snap = (v: number) => Math.round(v / 25) * 25;
      bones = {
        ...armPose(rig, "L", snap(90 + side * 45), snap(90 + side * 45)), ...armPose(rig, "R", snap(90 - side * 45), snap(90 - side * 45)),
        [head]: { rot: deg(snap(side * 20)) * intensity },
      };
      rootY -= (phase01 < 0.5 ? 4 : 0) * H * intensity;
      break;
    }
    case "wave":
      bones = {
        ...armPose(rig, "R", -50, -70 + Math.sin(phase01 * Math.PI * 2) * 25), ...armPose(rig, "L", 95, 95),
        [head]: { rot: deg(4) * side * intensity },
      };
      break;
    case "point":
      bones = {
        ...armPose(rig, "R", side > 0 ? 0 : 180, side > 0 ? 0 : 180), ...armPose(rig, "L", 100, 80),
        [hips]: { rot: deg(5) * side * intensity },
      };
      break;
  }
  const scaleX = move === "spin" ? Math.cos(Math.PI * phase01 * 2 + (index % 2 ? Math.PI : 0)) * 0.9 + 0.1 * (index % 2 ? 1 : 1) : 1;
  return {
    root: { x: rootX, y: rootY, rot: move === "sway" ? deg(2.5) * sway * intensity : 0, scaleX },
    bones,
    channels: { brow: 0.55, gazeX: side * 0.4 },
  };
}
function danceMotion(charId: string, rig: Rig, move: DanceMove | "freestyle", opts: DanceOptions & { audio?: DecodedAudio }): MotionOutput {
  const grid = opts.beats ?? (opts.audio ? detectTempo(opts.audio) : { bpm: 120, period: 0.5, phase: 0, beats: [], downbeats: [], flux: [], hopSec: 256 / 22050 });
  const duration = opts.duration ?? Math.max(2, grid.period * 8);
  const start = opts.start ?? { x: 0, y: 0 };
  const intensity = resolveIntensity(opts);
  const rand = new Mulberry32(opts.seed ?? 5);
  const swing = opts.swing ?? 0;
  const moveForBeat = (beatIdx: number): DanceMove => {
    if (move !== "freestyle") return move;
    const group = Math.floor(beatIdx / 2);
    const vocab: DanceMove[] = ["bounce", "sway", "stepTouch", "spin", "robot", "wave", "point"];
    let pick = vocab[Math.floor(rand.next() * vocab.length)]!;
    // regenerate-groups sequence is precomputed below via closure cache keyed by group
    void pick;
    return freestyleGroups[group % freestyleGroups.length]!;
  };
  const freestyleGroups: DanceMove[] = [];
  if (move === "freestyle") {
    const vocab: DanceMove[] = ["bounce", "sway", "stepTouch", "spin", "robot", "wave", "point"];
    let prev = "", prev2 = "";
    for (let g = 0; g < 64; g++) {
      let pick = vocab[Math.floor(rand.next() * vocab.length)]!;
      if (pick === prev && pick === prev2) pick = vocab[Math.floor(rand.next() * vocab.length)]!;
      freestyleGroups.push(pick);
      prev2 = prev; prev = pick;
    }
  }
  return bakeCharacterMotion(charId, rig, duration, (t) => {
    const swingT = swing !== 0 ? t + Math.sin(t * Math.PI * 2 / grid.period) * swing * grid.period * 0.15 : t;
    const mv = moveForBeat(Math.floor(Math.max(0, swingT - grid.phase) / grid.period));
    return danceSample(mv, rig, Math.max(0, swingT), grid, start, intensity);
  }, { ...opts, stepped: move === "robot" ? 2 : opts.stepped });
}
export const bounceDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "bounce", o);
export const swayDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "sway", o);
export const stepTouchDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "stepTouch", o);
export const spinDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "spin", o);
export const robotDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "robot", o);
export const freestyleDance = (c: string, r: Rig, o: DanceOptions & { audio?: DecodedAudio } = {}) => danceMotion(c, r, "freestyle", o);
/** Head-bob tracks locked to a beat grid (nod pulse per beat). */
export function headBobTracks(charId: string, grid: BeatGrid, opts: { headBone?: string; duration?: number; amount?: number } = {}): Track[] {
  const duration = opts.duration ?? (grid.beats.length ? grid.beats[grid.beats.length - 1]! + grid.period : 4);
  const amount = opts.amount ?? 0.18;
  const keys: Array<{ t: number; v: number }> = [];
  const n = Math.max(1, Math.round(duration * 30));
  for (let i = 0; i <= n; i++) { const t = (i / n) * duration; keys.push({ t, v: beatPulse(t, grid) * amount }); }
  return [scalarTrack(`${charId}.${opts.headBone ?? "head"}.rot`, keys) as unknown as Track];
}
/** Camera zoom pulses on downbeats. */
export function cameraPulseTracks(cameraId: string, grid: BeatGrid, opts: { duration?: number; amount?: number; baseZoom?: number } = {}): Track[] {
  const duration = opts.duration ?? (grid.beats.length ? grid.beats[grid.beats.length - 1]! + grid.period : 4);
  const amount = opts.amount ?? 0.06;
  const base = opts.baseZoom ?? 1;
  const keys: Array<{ t: number; v: number }> = [];
  const n = Math.max(1, Math.round(duration * 30));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    const downPulse = grid.downbeats.length ? Math.max(...grid.downbeats.map((d) => Math.exp(-Math.abs(t - d) / 0.09)), 0) : beatPulse(t, grid);
    keys.push({ t, v: base * (1 + downPulse * amount) });
  }
  return [scalarTrack(`${cameraId}.zoom`, keys) as unknown as Track];
}
/** Text scale pops on beats (kinetic type pulse). */
export function textPopTracks(nodeId: string, grid: BeatGrid, opts: { duration?: number; amount?: number } = {}): Track[] {
  const duration = opts.duration ?? (grid.beats.length ? grid.beats[grid.beats.length - 1]! + grid.period : 4);
  const amount = opts.amount ?? 0.18;
  const keysX: Array<{ t: number; v: number }> = [];
  const keysY: Array<{ t: number; v: number }> = [];
  const n = Math.max(1, Math.round(duration * 30));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    const s = 1 + beatPulse(t, grid) * amount;
    keysX.push({ t, v: s }); keysY.push({ t, v: s });
  }
  return [
    scalarTrack(`${nodeId}.scaleX`, keysX) as unknown as Track,
    scalarTrack(`${nodeId}.scaleY`, keysY) as unknown as Track,
  ];
}
export type { Vec2 };
