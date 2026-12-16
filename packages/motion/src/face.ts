import { scalarTrack, evaluateEasing, AU_CHANNELS, type Track, type EasingSpec, type Vec2 } from "@animatic/core";
import { resolveFps, type GenOptions } from "./types.js";

export type AuMap = Partial<Record<string, number>>;
export interface EmotionDef { au: AuMap; valence: number; arousal: number }
export const EMOTIONS: Record<string, EmotionDef> = {
  neutral: { au: {}, valence: 0, arousal: 0 },
  happy: { au: { mouthCornerUp: 0.8, cheekRaise: 0.6, browOuter: 0.25, lidOpen: 0.2 }, valence: 0.8, arousal: 0.4 },
  sad: { au: { browInner: 0.7, mouthCornerDown: 0.7, lidOpen: -0.25 }, valence: -0.7, arousal: -0.4 },
  angry: { au: { browLower: 0.85, lipPress: 0.6, noseWrinkle: 0.35, mouthCornerDown: 0.3 }, valence: -0.8, arousal: 0.75 },
  fear: { au: { browInner: 0.8, browOuter: 0.5, eyeWide: 0.8, pupil: 0.6, mouthCornerDown: 0.25 }, valence: -0.6, arousal: 0.85 },
  surprise: { au: { browOuter: 0.7, eyeWide: 0.7, lidOpen: 0.5, pupil: 0.5 }, valence: 0.3, arousal: 0.9 },
  disgust: { au: { noseWrinkle: 0.9, browLower: 0.4, mouthCornerDown: 0.5 }, valence: -0.7, arousal: 0.3 },
  smug: { au: { mouthCornerUp: 0.45, lidOpen: -0.2, squint: 0.25 }, valence: 0.5, arousal: -0.2 },
  sleepy: { au: { lidOpen: -0.7, squint: 0.3 }, valence: -0.1, arousal: -0.8 },
  confused: { au: { browInner: 0.6, browOuter: 0.2, mouthCornerDown: 0.35, jawSide: 0.4 }, valence: -0.35, arousal: 0.25 },
  excited: { au: { mouthCornerUp: 0.9, cheekRaise: 0.7, browOuter: 0.6, eyeWide: 0.4, pupil: 0.4 }, valence: 0.9, arousal: 0.95 },
  embarrassed: { au: { cheekRaise: 0.9, browInner: 0.45, mouthCornerUp: 0.3, lidOpen: -0.3 }, valence: 0.1, arousal: 0.2 },
};
export const EMOTION_NAMES = Object.keys(EMOTIONS);
export function emotionAU(emotion: string, intensity = 1): AuMap {
  const def = EMOTIONS[emotion.toLowerCase()];
  if (!def) throw new Error(`Unknown emotion "${emotion}". Available: ${EMOTION_NAMES.join(", ")}`);
  const out: AuMap = {};
  for (const [k, v] of Object.entries(def.au)) out[k] = v! * intensity;
  return out;
}
/** Blend two emotions (or valence/arousal targets) with weights. */
export function blendEmotions(a: string | AuMap, b: string | AuMap, w: number): AuMap {
  const auA = typeof a === "string" ? emotionAU(a) : a;
  const auB = typeof b === "string" ? emotionAU(b) : b;
  const out: AuMap = {};
  for (const k of AU_CHANNELS) out[k] = (auA[k] ?? 0) * (1 - w) + (auB[k] ?? 0) * w;
  return out;
}
/** Interpolate on the valence/arousal plane: pick the two nearest preset emotions and blend. */
export function emotionFromValenceArousal(valence: number, arousal: number): { emotion: string; au: AuMap } {
  const scored = Object.entries(EMOTIONS).map(([name, def]) => ({
    name, dist: Math.hypot(def.valence - valence, def.arousal - arousal),
  })).sort((x, y) => x.dist - y.dist);
  const [first, second] = scored as [{ name: string; dist: number }, { name: string; dist: number }];
  const total = first.dist + second.dist || 1;
  const w = second.dist / total;
  return { emotion: first.name, au: blendEmotions(first.name, second.name, w) };
}
export interface EmotionTrackOptions extends GenOptions {
  at?: number; duration?: number; intensity?: number; returnToNeutral?: boolean; ease?: EasingSpec;
}
/**
 * `set_emotion` backend: AU channel tracks transitioning with overshoot
 * (backOut easing by default) into the target expression, optionally settling
 * back to neutral at the end of the window.
 */
export function emotionTracks(charId: string, emotion: string | AuMap, opts: EmotionTrackOptions = {}): Track[] {
  const target = typeof emotion === "string" ? emotionAU(emotion, opts.intensity ?? 1) : emotion;
  const at = opts.at ?? 0;
  const duration = opts.duration ?? 1.2;
  const ease: EasingSpec = opts.ease ?? "backOut";
  const tracks: Track[] = [];
  for (const ch of AU_CHANNELS) {
    const v = target[ch] ?? 0;
    if (Math.abs(v) < 0.01 && !opts.returnToNeutral) continue;
    const keys: Array<{ t: number; v: number; ease?: EasingSpec }> = [
      { t: at, v: 0 },
      { t: at + duration * 0.45, v, ease },
    ];
    if (opts.returnToNeutral) keys.push({ t: at + duration, v: 0, ease: "sineInOut" });
    else keys.push({ t: at + duration, v });
    tracks.push(scalarTrack(`${charId}.${ch}`, keys) as unknown as Track);
  }
  return tracks;
}
/** Brief micro-expression flash (default 180ms) that returns to neutral. */
export function microExpressionTracks(charId: string, emotion: string | AuMap, at: number, opts: { duration?: number; intensity?: number } = {}): Track[] {
  return emotionTracks(charId, emotion, { at, duration: opts.duration ?? 0.35, intensity: opts.intensity ?? 0.8, returnToNeutral: true, ease: "backOut" });
}
/** Smooth saccade keys for gazeX/gazeY channel tracks. */
export function gazeTracks(charId: string, targets: Array<{ t: number; x: number; y: number }>, opts: { fps?: number; duration?: number } = {}): Track[] {
  const fps = opts.fps ?? 30;
  void fps;
  const xs = targets.map((t) => ({ t: t.t, v: t.x, ease: "cubicOut" as EasingSpec }));
  const ys = targets.map((t) => ({ t: t.t, v: t.y, ease: "cubicOut" as EasingSpec }));
  return [
    scalarTrack(`${charId}.gazeX`, xs) as unknown as Track,
    scalarTrack(`${charId}.gazeY`, ys) as unknown as Track,
  ];
}
/**
 * Gaze following of a moving target with predictable lag (one-pole smoothing
 * sampled at fps). headPosAt supplies the head world position per sample;
 * defaults to a fixed head point derived from opts.headAt.
 */
export function gazeFollowTracks(charId: string, targetAt: (t: number) => Vec2, opts: { duration: number; fps?: number; lag?: number; headAt?: Vec2; range?: number } = { duration: 1 }): Track[] {
  const fps = resolveFps(opts);
  const lag = opts.lag ?? 0.09;
  const range = opts.range ?? 320;
  const n = Math.max(1, Math.round(opts.duration * fps));
  const xs: Array<{ t: number; v: number }> = [];
  const ys: Array<{ t: number; v: number }> = [];
  let gx = 0, gy = 0;
  const alpha = 1 - Math.exp(-1 / Math.max(0.01, lag * fps));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * opts.duration;
    const head = opts.headAt ?? { x: 0, y: 0 };
    const tp = targetAt(t);
    const wantX = Math.max(-1, Math.min(1, (tp.x - head.x) / range));
    const wantY = Math.max(-1, Math.min(1, (tp.y - head.y) / range));
    gx += (wantX - gx) * alpha;
    gy += (wantY - gy) * alpha;
    xs.push({ t, v: gx }); ys.push({ t, v: gy });
  }
  return [
    scalarTrack(`${charId}.gazeX`, xs) as unknown as Track,
    scalarTrack(`${charId}.gazeY`, ys) as unknown as Track,
  ];
}
export { evaluateEasing };
