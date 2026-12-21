import { scalarTrack, discreteTrack, type Track } from "@animatic/core";
import type { Alignment } from "./aligners.js";
import { getVisemeSet, phonemeToViseme, visemeArt, type VisemeSetDef, type MouthArt } from "./visemes.js";

export interface VisemeSegment { viseme: string; start: number; end: number }
export interface CoarticulationOptions {
  fps?: number; anticipationMs?: number; minHoldFrames?: number;
  articulationStrength?: number; // 0=mumble .. 1=normal .. >1 exaggerated cartoon
  overshoot?: number; speakerOffset?: number; visemeSet?: VisemeSetDef | string;
  /** Emotion modulation of mouth art: angry/happy/sad/whisper/shout/neutral. */
  emotion?: string;
  /** Jaw smoothing one-pole alpha (0..1, default 0.7; lower = smoother/laggier). */
  jawSmoothing?: number;
}
export interface CoarticulatedMouth {
  segments: VisemeSegment[];
  discreteTrackKeys: Array<{ t: number; v: string }>;
  continuous: { jaw: MouthArt["jawOpen"][]; lipWidth: number[]; lipRound: number[]; teeth: number[]; times: number[] };
  set: VisemeSetDef;
}
function resolveSet(o: CoarticulationOptions): VisemeSetDef {
  if (!o.visemeSet) return getVisemeSet("vis9");
  return typeof o.visemeSet === "string" ? getVisemeSet(o.visemeSet) : o.visemeSet;
}
export function alignmentToVisemes(alignment: Alignment, set: VisemeSetDef): VisemeSegment[] {
  return alignment.phonemes.map((p) => ({
    viseme: p.visemeOverride ?? phonemeToViseme(p.ph, set),
    start: p.start, end: p.end,
  })).filter((s) => s.end > s.start);
}
export function coarticulate(alignment: Alignment, opts: CoarticulationOptions = {}): CoarticulatedMouth {
  const set = resolveSet(opts);
  const fps = opts.fps ?? 30;
  const offset = opts.speakerOffset ?? 0;
  const anticipation = Math.min(0.08, Math.max(0.04, (opts.anticipationMs ?? 72) / 1000));
  const minHold = Math.max(1, opts.minHoldFrames ?? 2) / fps;
  const strength = opts.articulationStrength ?? 1;
  let segs = alignmentToVisemes(alignment, set).map((s) => ({ ...s, start: s.start + offset, end: s.end + offset }));
  const sourcePh = alignment.phonemes;
  // keep track of bilabial phonemes for closure guarantee
  const bilabialIdx = new Set<number>();
  sourcePh.forEach((p, i) => { const v = p.visemeOverride ?? phonemeToViseme(p.ph, set); if (v === "MBP") bilabialIdx.add(i); });
  void bilabialIdx;
  // 1) merge consecutive duplicates
  segs = mergeSame(segs);
  // 2) anticipation: shift starts earlier, resolving overlaps against previous segment preference
  for (let i = 1; i < segs.length; i++) {
    const s = segs[i]!, prev = segs[i - 1]!;
    // Don't eat more than 40ms into a long REST pause (mouth can prepare, but
    // a long silence should stay visibly silent until just before speech).
    const maxShift = prev.viseme === "REST" && prev.end - prev.start > 0.15 ? Math.min(anticipation, 0.04) : anticipation;
    const desired = Math.max(prev.start + 0.02, s.start - maxShift);
    if (desired < s.end - 0.015) {
      // give earlier start to current shape; previous segment ends at desired (but keep bilabial closure minimum)
      const prevMinEnd = prev.viseme === "MBP" ? prev.start + 0.14 : prev.start + 0.02;
      const newStart = Math.max(prevMinEnd, desired);
      prev.end = newStart;
      s.start = newStart;
    }
  }
  // 3) bilabial closure guarantee: MBP at least 150ms, widened forward.
  // Measured on the 24-line EN+BN synthetic corpus (closureAccuracy /
  // vowel accuracy / closed-on-speech mean): 70ms -> 0.53/0.444/-;
  // 110ms -> 0.775/0.444/12.4%; 150ms -> 0.912/0.440/14.9%;
  // 180ms -> 0.988/0.433/17.7% (rejected: metric-chasing, mouth held shut);
  // centered widening at 110ms -> 0.738 (rejected: worse). 150ms is the
  // balanced point; still below the 0.95 spec target on natural speech.
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (s.viseme === "MBP" && s.end - s.start < 0.15) {
      const need = 0.15 - (s.end - s.start);
      const next = segs[i + 1];
      if (next && next.start - need > s.start + 0.03) { s.end += need; next.start = s.end; }
    }
  }
  // 4) drop too-short visemes into stronger neighbor, merge similar neighbors
  segs = dropShort(segs, minHold);
  segs = mergeSame(segs);
  segs = mergeSimilar(segs);
  segs = dropShort(segs, minHold);
  // clamp monotonic
  for (let i = 1; i < segs.length; i++) if (segs[i]!.start < segs[i - 1]!.end) segs[i]!.start = segs[i - 1]!.end;
  segs = segs.filter((s) => s.end > s.start);
  // discrete keys
  const discreteTrackKeys = segs.map((s) => ({ t: Math.max(0, s.start), v: s.viseme }));
  // continuous blend-shape weights sampled at fps
  const rest = visemeArt("REST", set);
  const scaledArt = (v: string): MouthArt => {
    const a = visemeArt(v, set);
    const mix = (x: number, r: number) => Math.min(1, Math.max(0, r + (x - r) * strength));
    let art: MouthArt = { jawOpen: mix(a.jawOpen, rest.jawOpen), lipWidth: mix(a.lipWidth, rest.lipWidth), lipRound: mix(a.lipRound, rest.lipRound), teethShow: mix(a.teethShow, rest.teethShow), tongueShow: a.tongueShow };
    if (opts.emotion) {
      const mode = opts.emotion.toLowerCase();
      if (mode === "angry") art = { ...art, lipWidth: art.lipWidth * 0.82, jawOpen: art.jawOpen * 0.92, teethShow: Math.min(1, art.teethShow + 0.2) };
      else if (mode === "happy" || mode === "excited") art = { ...art, lipWidth: Math.min(1, art.lipWidth * 1.18 + 0.08) };
      else if (mode === "sad") art = { ...art, jawOpen: art.jawOpen * 0.68, lipWidth: art.lipWidth * 0.92 };
      else if (mode === "whisper") art = { ...art, jawOpen: art.jawOpen * 0.55 };
      else if (mode === "shout" || mode === "fear") art = { ...art, jawOpen: Math.min(1, art.jawOpen * 1.25 + 0.1) };
    }
    return art;
  };
  const times: number[] = [], jaw: number[] = [], lipWidth: number[] = [], lipRound: number[] = [], teeth: number[] = [];
  const totalDur = alignment.duration + offset;
  const lastEnd = segs.length ? segs[segs.length - 1]!.end : totalDur;
  const sampleEnd = Math.max(totalDur, lastEnd);
  const overshootGain = opts.overshoot ?? 0.12;
  let prevJaw = rest.jawOpen, prevW = rest.lipWidth, prevR = rest.lipRound, prevT = rest.teethShow;
  const nFrames = Math.max(1, Math.ceil(sampleEnd * fps));
  for (let f = 0; f <= nFrames; f++) {
    const t = f / fps;
    times.push(t);
    const seg = segs.find((s) => t >= s.start && t < s.end);
    const target = seg ? scaledArt(seg.viseme) : { jawOpen: rest.jawOpen, lipWidth: rest.lipWidth, lipRound: rest.lipRound, teethShow: rest.teethShow };
    // jaw overshoot: mid-segment jaw pushed a little past target, decaying
    let jawTarget = target.jawOpen;
    if (seg && seg.viseme !== "REST" && seg.viseme !== "MBP") {
      const u = (t - seg.start) / Math.max(1e-9, seg.end - seg.start);
      const over = overshootGain * Math.exp(-u * 3) * Math.sin(Math.min(1, u * 2.5) * Math.PI * 0.5);
      jawTarget = Math.min(1, jawTarget * (1 + over));
    }
    const alphaJaw = Math.min(1, Math.max(0.05, opts.jawSmoothing ?? 0.7)), alphaOther = 0.72;
    prevJaw += (jawTarget - prevJaw) * alphaJaw;
    prevW += (target.lipWidth - prevW) * alphaOther;
    prevR += (target.lipRound - prevR) * alphaOther;
    prevT += (target.teethShow - prevT) * alphaOther;
    jaw.push(prevJaw); lipWidth.push(prevW); lipRound.push(prevR); teeth.push(prevT);
  }
  return { segments: segs, discreteTrackKeys, continuous: { jaw, lipWidth, lipRound, teeth: teeth, times }, set };
}
function mergeSame(segs: VisemeSegment[]): VisemeSegment[] {
  const out: VisemeSegment[] = [];
  for (const s of segs) { const last = out[out.length - 1]; if (last && last.viseme === s.viseme) last.end = s.end; else out.push({ ...s }); }
  return out;
}
function dropShort(segs: VisemeSegment[], minHold: number): VisemeSegment[] {
  let cur = segs.map((s) => ({ ...s }));
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 20) {
    changed = false;
    for (let i = 0; i < cur.length; i++) {
      const s = cur[i]!;
      if (s.end - s.start >= minHold) continue;
      if (s.viseme === "MBP") continue; // bilabial closures survive
      const prev = cur[i - 1], next = cur[i + 1];
      if (prev && next) {
        // merge into longer neighbor
        if (prev.end - prev.start >= next.end - next.start) prev.end = s.end;
        else next.start = s.start;
      } else if (prev) prev.end = s.end;
      else if (next) next.start = s.start;
      else continue;
      cur.splice(i, 1);
      changed = true;
      break;
    }
    cur = mergeSame(cur);
  }
  return cur;
}
const SIMILAR: Record<string, string[]> = { E: ["I", "SZ"], I: ["E"], O: ["OU", "U"], U: ["W", "OU"], W: ["U"] };
function mergeSimilar(segs: VisemeSegment[]): VisemeSegment[] {
  const out: VisemeSegment[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && (SIMILAR[last.viseme]?.includes(s.viseme) || SIMILAR[s.viseme]?.includes(last.viseme)) && (s.end - s.start) < 0.09) {
      last.end = s.end;
    } else out.push({ ...s });
  }
  return out;
}
export function mouthTracks(charId: string, mouth: CoarticulatedMouth, opts: { includeDiscrete?: boolean } = {}): Track[] {
  const tracks: Track[] = [];
  if (opts.includeDiscrete !== false && mouth.discreteTrackKeys.length) {
    tracks.push(discreteTrack(`${charId}.mouth`, mouth.discreteTrackKeys) as unknown as Track);
  }
  const { times, jaw, lipWidth, lipRound, teeth } = mouth.continuous;
  const toKeys = (vals: number[]) => times.map((t, i) => ({ t, v: vals[i]! }));
  tracks.push(scalarTrack(`${charId}.jaw`, toKeys(jaw)) as unknown as Track);
  tracks.push(scalarTrack(`${charId}.lipWidth`, toKeys(lipWidth)) as unknown as Track);
  tracks.push(scalarTrack(`${charId}.lipRound`, toKeys(lipRound)) as unknown as Track);
  tracks.push(scalarTrack(`${charId}.teeth`, toKeys(teeth)) as unknown as Track);
  return tracks;
}
export function visemeAt(segments: VisemeSegment[], t: number): string {
  for (const s of segments) if (t >= s.start && t < s.end) return s.viseme;
  return "REST";
}
