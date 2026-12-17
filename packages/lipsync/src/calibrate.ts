/**
 * Per-character lip-sync calibration: coordinate descent (via
 * autoTuneLipSyncV2) over coarticulation params on calibration audio
 * rendered/aligned for that character, saved as a Character-DNA-ready
 * record. Deterministic for identical inputs.
 */
import { TranscriptAligner } from "./aligners.js";
import { coarticulate, type CoarticulationOptions } from "./coarticulation.js";
import { autoTuneLipSyncV2, lipSyncQA, type LipSyncQAReport } from "./qa.js";
import type { DecodedAudio } from "./wav.js";

export interface CharacterCalibration {
  characterId: string;
  lang: string;
  params: CoarticulationOptions;
  baselineScore: number;
  tunedScore: number;
  evaluations: number;
  report: LipSyncQAReport;
}
function composite(r: LipSyncQAReport): number {
  return Math.abs(r.offsetMs) / 40 + Math.max(0, r.closedOnSpeechPct - 10) / 8 + Math.max(0, r.openOnSilencePct - 12) / 8 + Math.max(0, r.flickerPerSec - 9) * 1.5;
}
export function calibrateCharacter(
  audio: DecodedAudio,
  transcript: string,
  characterId: string,
  opts: { lang?: string; base?: CoarticulationOptions; truth?: Array<{ ph: string; start: number; end: number }> } = {},
): CharacterCalibration {
  const base = opts.base ?? {};
  const alignment = new TranscriptAligner({ lang: opts.lang }).align(audio, transcript);
  const baseMouth = coarticulate(alignment, base);
  const baselineScore = composite(lipSyncQA(audio, baseMouth.segments, { times: baseMouth.continuous.times, jaw: baseMouth.continuous.jaw }, { fps: base.fps ?? 30 }));
  const tuned = autoTuneLipSyncV2(audio, alignment, base, opts.truth);
  return {
    characterId,
    lang: opts.lang ?? "auto",
    params: tuned.options,
    baselineScore,
    tunedScore: tuned.score,
    evaluations: tuned.evaluations,
    report: tuned.report,
  };
}
