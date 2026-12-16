import type { Track } from "@animatic/core";
import { decodeAudioFile, type DecodedAudio } from "./wav.js";
import { TranscriptAligner, AcousticAligner, alignDialogue, type Alignment, type PhonemeAligner, type AlignerContext } from "./aligners.js";
import { coarticulate, mouthTracks, type CoarticulationOptions, type CoarticulatedMouth } from "./coarticulation.js";
import { detectPerformance, performanceTracks, type PerformanceEvent } from "./performance.js";
import { lipSyncQA, autoTuneLipSync, type LipSyncQAReport } from "./qa.js";
import { getVisemeSet, type VisemeSetDef } from "./visemes.js";
import type { PronunciationDictionary } from "./g2p.js";

export interface LipSyncOptions extends CoarticulationOptions {
  aligner?: PhonemeAligner;
  dictionary?: PronunciationDictionary;
  performance?: boolean;
  headBone?: string;
  autoTune?: boolean;
}
export interface LipSyncResult {
  tracks: Track[];
  alignment: Alignment;
  mouth: CoarticulatedMouth;
  performance: PerformanceEvent[];
  qa: LipSyncQAReport;
  set: VisemeSetDef;
}
export async function lipSyncFromAudio(audio: DecodedAudio, transcript: string | undefined, charId: string, opts: LipSyncOptions = {}): Promise<LipSyncResult> {
  const set = opts.visemeSet ? (typeof opts.visemeSet === "string" ? getVisemeSet(opts.visemeSet) : opts.visemeSet) : getVisemeSet("vis9");
  let alignment: Alignment;
  if (opts.aligner) alignment = await opts.aligner.align(audio, transcript);
  else if (transcript && transcript.trim()) alignment = new TranscriptAligner({ dictionary: opts.dictionary }).align(audio, transcript);
  else alignment = new AcousticAligner({ visemeSet: set }).align(audio);
  const coOpts: CoarticulationOptions = { ...opts, visemeSet: set };
  let mouth = coarticulate(alignment, coOpts);
  let qaOpts = coOpts;
  if (opts.autoTune) {
    const tuned = autoTuneLipSync(audio, alignment, coOpts);
    qaOpts = tuned.options;
    mouth = coarticulate(alignment, qaOpts);
  }
  const tracks = mouthTracks(charId, mouth);
  let performance: PerformanceEvent[] = [];
  if (opts.performance !== false) {
    performance = detectPerformance(audio, alignment, transcript);
    const off = opts.speakerOffset ?? 0;
    const shifted = performance.map((e) => ({ ...e, t: e.t + off, end: e.end !== undefined ? e.end + off : undefined }));
    tracks.push(...performanceTracks(charId, shifted, { fps: opts.fps ?? 30, headBone: opts.headBone ?? "head" }));
    performance = shifted;
  }
  // QA is measured against the line-local audio: unshift segments/times by speakerOffset.
  const qaOff = opts.speakerOffset ?? 0;
  const qaSegments = qaOff ? mouth.segments.map((s) => ({ ...s, start: Math.max(0, s.start - qaOff), end: Math.max(0, s.end - qaOff) })) : mouth.segments;
  const qaJawTimes = qaOff ? mouth.continuous.times.map((t) => Math.max(0, t - qaOff)) : mouth.continuous.times;
  const qa = lipSyncQA(audio, qaSegments, { times: qaJawTimes, jaw: mouth.continuous.jaw }, { fps: opts.fps ?? 30 });
  void qaOpts;
  return { tracks, alignment, mouth, performance, qa, set };
}
export async function lipSyncFromFile(path: string, transcript: string | undefined, charId: string, opts: LipSyncOptions = {}): Promise<LipSyncResult> {
  const audio = await decodeAudioFile(path);
  return lipSyncFromAudio(audio, transcript, charId, opts);
}
export interface SpeakerEntry { charId: string; audio: DecodedAudio; transcript?: string; offset?: number; voice?: string }
export interface MultiSpeakerResult { tracks: Track[]; results: Array<{ charId: string; result: LipSyncResult }> }
export async function lipSyncMultiSpeaker(entries: SpeakerEntry[], opts: LipSyncOptions = {}): Promise<MultiSpeakerResult> {
  const tracks: Track[] = [];
  const results: Array<{ charId: string; result: LipSyncResult }> = [];
  for (const e of entries) {
    const result = await lipSyncFromAudio(e.audio, e.transcript, e.charId, { ...opts, speakerOffset: (opts.speakerOffset ?? 0) + (e.offset ?? 0) });
    tracks.push(...result.tracks);
    results.push({ charId: e.charId, result });
  }
  return { tracks, results };
}
export function syncAlignerFromContext(ctx: AlignerContext): PhonemeAligner { return new TranscriptAligner(ctx); }
export { alignDialogue };
export type { Alignment };
