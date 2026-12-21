/**
 * Face v3: 25 action units (core AU_CHANNELS), 16 emotion presets +
 * valence/arousal/dominance blends, subtext tells, and thought beats.
 * The renderer consumes the core subset (brows/lids/cheeks/nose/mouth/
 * jaw/pupil); extended AUs are tracked and scored by the acting critic.
 */
import { AU_CHANNELS, scalarTrack, type Track } from "@animatic/core";
import { EMOTIONS, emotionTracks, blinkValueAt } from "@animatic/motion";

export const AU3 = AU_CHANNELS;
export type AuMap3 = Partial<Record<string, number>>;

export interface EmotionDef3 { au: AuMap3; valence: number; arousal: number; dominance: number }
export const EMOTIONS16: Record<string, EmotionDef3> = {
  ...Object.fromEntries(Object.entries(EMOTIONS).map(([k, v]) => [k, { au: { ...v.au }, valence: v.valence, arousal: v.arousal, dominance: 0 }])),
  calm: { au: { lidOpen: 0.1, mouthCornerUp: 0.15 }, valence: 0.3, arousal: -0.3, dominance: 0.2 },
  proud: { au: { browOuter: 0.3, mouthCornerUp: 0.5, chinRaise: 0.5, lidOpen: 0.15 }, valence: 0.7, arousal: 0.3, dominance: 0.8 },
  mischievous: { au: { mouthCornerUp: 0.7, mouthCornerPull: 0.4, squint: 0.3, browOuter: 0.35, dimple: 0.4 }, valence: 0.8, arousal: 0.5, dominance: 0.4 },
  serious: { au: { browLower: 0.5, lipPress: 0.45, lidTighten: 0.4 }, valence: -0.1, arousal: 0.1, dominance: 0.5 },
};
export const EMOTION_NAMES16 = Object.keys(EMOTIONS16);

export function blendEmotionAU(parts: Array<{ emotion: string; weight: number }>): AuMap3 {
  let total = 0;
  const out: AuMap3 = {};
  for (const p of parts) {
    const def = EMOTIONS16[p.emotion.toLowerCase()];
    if (!def) throw new Error(`Unknown emotion "${p.emotion}". Available: ${EMOTION_NAMES16.join(", ")}`);
    total += p.weight;
    for (const [k, v] of Object.entries(def.au)) out[k] = (out[k] ?? 0) + v! * p.weight;
  }
  if (total <= 0) return {};
  for (const k of Object.keys(out)) out[k] = Math.max(-1.5, Math.min(1.5, out[k]! / total));
  return out;
}
export function emotionFromVAD(valence: number, arousal: number, dominance: number): AuMap3 {
  // Continuous VAD -> AU approximation (valence drives mouth corners/cheeks,
  // arousal drives lids/brows, dominance drives chin/brow-firmness).
  return {
    mouthCornerUp: Math.max(0, valence) * 0.9, mouthCornerDown: Math.max(0, -valence) * 0.8,
    cheekRaise: Math.max(0, valence) * 0.6, browOuter: Math.max(0, arousal) * 0.5,
    browInner: Math.max(0, -valence) * 0.5 * Math.max(0, arousal), lidOpen: arousal * 0.35,
    eyeWide: Math.max(0, arousal - 0.3) * 0.6, chinRaise: dominance * 0.5,
    browLower: Math.max(0, dominance) * 0.3 * Math.max(0, -valence + 0.3),
    lipPress: Math.max(0, -valence) * 0.4, squint: Math.max(0, valence) * 0.25,
  };
}
export type Subtext = "lying" | "nervous" | "inLove" | "holdingBack" | "defiant" | "exhausted" | "none";
/** Subtext tells: modify an AU map so emotion reads through behaviour, not labels. */
export function applySubtext(au: AuMap3, subtext: Subtext): { au: AuMap3; blinkRateMul: number } {
  const out: AuMap3 = { ...au };
  switch (subtext) {
    case "lying":
      // smile that does not reach the eyes: mouth up, cheeks/brows flat
      out["mouthCornerUp"] = Math.max(out["mouthCornerUp"] ?? 0, 0.55);
      out["cheekRaise"] = 0;
      out["lidOpen"] = (out["lidOpen"] ?? 0) * 0.4;
      return { au: out, blinkRateMul: 1.35 };
    case "nervous":
      out["lipPress"] = Math.max(out["lipPress"] ?? 0, 0.45);
      out["jawSide"] = (out["jawSide"] ?? 0) + 0.25;
      return { au: out, blinkRateMul: 1.7 };
    case "inLove":
      out["pupil"] = Math.max(out["pupil"] ?? 0, 0.5);
      out["lidOpen"] = (out["lidOpen"] ?? 0) * 0.75;
      out["mouthCornerUp"] = Math.max(out["mouthCornerUp"] ?? 0, 0.4);
      return { au: out, blinkRateMul: 0.65 };
    case "holdingBack":
      out["lipPress"] = Math.max(out["lipPress"] ?? 0, 0.6);
      out["chinRaise"] = (out["chinRaise"] ?? 0) + 0.2;
      return { au: out, blinkRateMul: 0.8 };
    case "defiant":
      out["chinRaise"] = Math.max(out["chinRaise"] ?? 0, 0.65);
      out["browLower"] = Math.max(out["browLower"] ?? 0, 0.35);
      out["upperLipRaise"] = Math.max(out["upperLipRaise"] ?? 0, 0.3);
      return { au: out, blinkRateMul: 1.1 };
    case "exhausted":
      out["lidOpen"] = Math.min(out["lidOpen"] ?? 0, -0.35);
      out["mouthCornerDown"] = Math.max(out["mouthCornerDown"] ?? 0, 0.3);
      return { au: out, blinkRateMul: 0.6 };
    default:
      return { au: out, blinkRateMul: 1 };
  }
}
export function emotionTracks3(charId: string, emotion: string | AuMap3, opts: { at?: number; duration?: number; intensity?: number; subtext?: Subtext } = {}): Track[] {
  let au: AuMap3 = typeof emotion === "string" ? blendEmotionAU([{ emotion, weight: 1 }]) : { ...emotion };
  if (opts.subtext && opts.subtext !== "none") au = applySubtext(au, opts.subtext).au;
  // motion.emotionTracks applies intensity only to named emotions, not AU maps;
  // scale here so string and map inputs (and string-named 16-emotion presets)
  // all honour intensity consistently.
  const k = opts.intensity ?? 1;
  if (k !== 1) {
    for (const key of Object.keys(au)) au[key] = Math.max(-1.5, Math.min(1.5, au[key]! * k));
  }
  return emotionTracks(charId, au as never, { at: opts.at, duration: opts.duration, intensity: 1 });
}

export interface PauseWindow { t: number; duration: number }
/** Thought beats during pauses: gaze drifts up-left/up-right alternately,
 *  micro-frown then release, occasional lip press (thinking face). */
export function thoughtBeats(charId: string, pauses: PauseWindow[], opts: { fps?: number; seed?: number | string } = {}): Track[] {
  const tracks: Track[] = [];
  const gx: Array<{ t: number; v: number }> = [];
  const gy: Array<{ t: number; v: number }> = [];
  const brow: Array<{ t: number; v: number }> = [];
  const lip: Array<{ t: number; v: number }> = [];
  pauses.forEach((p, i) => {
    const side = i % 2 === 0 ? -0.55 : 0.55; // up-left, up-right, ...
    const mid = p.t + p.duration / 2;
    gx.push({ t: p.t, v: 0 }, { t: p.t + 0.12, v: side }, { t: mid, v: side * 0.8 }, { t: p.t + p.duration, v: 0 });
    gy.push({ t: p.t, v: 0 }, { t: p.t + 0.12, v: -0.45 }, { t: p.t + p.duration, v: 0 });
    brow.push({ t: p.t, v: 0 }, { t: mid, v: 0.5 }, { t: p.t + p.duration, v: 0 });
    if (i % 2 === 0) lip.push({ t: p.t + 0.15, v: 0.45 }, { t: p.t + p.duration, v: 0 });
  });
  if (gx.length) tracks.push(scalarTrack(`${charId}.gazeX`, gx) as never, scalarTrack(`${charId}.gazeY`, gy) as never);
  if (brow.length) tracks.push(scalarTrack(`${charId}.browInner`, brow) as never);
  if (lip.length) tracks.push(scalarTrack(`${charId}.lipPress`, lip) as never);
  void opts;
  return tracks;
}
export { blinkValueAt };
