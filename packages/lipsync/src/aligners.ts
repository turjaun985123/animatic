import { analyzeAudio, vadSegments, smooth, type AudioFrameFeatures } from "./dsp.js";
import { resample, type DecodedAudio } from "./wav.js";
import { g2p, phonemeClass, type PronunciationDictionary } from "./g2p.js";
import { phonemeToViseme, representativePhoneme, type VisemeSetDef } from "./visemes.js";
import { phonemeDurationWeight } from "./synth.js";
import { getPack } from "./langpacks.js";

export interface AlignedPhoneme { ph: string; start: number; end: number; wordIndex?: number; word?: string; visemeOverride?: string; confidence?: number }
export interface AlignedWord { word: string; start: number; end: number }
export interface Alignment { phonemes: AlignedPhoneme[]; words: AlignedWord[]; source: string; duration: number }
export interface PhonemeAligner {
  name: string;
  align(audio: DecodedAudio, transcript?: string): Alignment | Promise<Alignment>;
}
export interface AlignerContext { dictionary?: PronunciationDictionary; features?: AudioFrameFeatures[]; lang?: string }
function ensureSr(audio: DecodedAudio): DecodedAudio {
  if (audio.sampleRate === 22050) return audio;
  return { samples: resample(audio.samples, audio.sampleRate, 22050), sampleRate: 22050, channelCount: 1, duration: audio.duration * 22050 / audio.sampleRate };
}
function speechFeatures(audio: DecodedAudio, ctx?: AlignerContext) {
  const a = ensureSr(audio);
  const features = ctx?.features ?? analyzeAudio(a);
  const vad = vadSegments(features);
  return { audio: a, features, vad };
}
/**
 * Forced-alignment-lite: G2P + duration model constrained by VAD speech
 * segments, word-boundary energy-dip refinement, then local DTW-style
 * envelope correlation refinement per phoneme.
 */
export class TranscriptAligner implements PhonemeAligner {
  name = "transcript";
  constructor(private readonly ctx: AlignerContext = {}) {}
  align(audio: DecodedAudio, transcript?: string): Alignment {
    if (!transcript || !transcript.trim()) throw new Error("TranscriptAligner requires a transcript. Use AcousticAligner for transcript-free lipsync, or pass text to addDialogue.");
    const { audio: a, features, vad } = speechFeatures(audio, this.ctx);
    const pack = this.ctx.lang ? getPack(this.ctx.lang) : undefined;
    const g = pack && !this.ctx.dictionary ? pack.phonemize(transcript) : g2p(transcript, this.ctx.dictionary, { lang: this.ctx.lang });
    const segments = vad.segments.length ? vad.segments : [{ start: 0, end: a.duration }];
    const speechDur = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
    // Build unit list incl. punctuation pauses from the transcript text.
    interface Unit { ph: string; wordIndex: number; weight: number; isPause: boolean }
    const units: Unit[] = [];
    const punctByWord = new Map<number, number>();
    {
      const wordMatches = [...transcript.matchAll(/[\p{L}][\p{L}\p{M}'’]*/gu)];
      wordMatches.forEach((m, wi) => {
        const rest = transcript.slice(m.index! + m[0].length, m.index! + m[0].length + 3);
        const pm = rest.match(/^\s*([,.!?;:])/);
        if (pm) punctByWord.set(wi, pm[1] === "," ? 0.20 : pm[1] === ";" || pm[1] === ":" ? 0.28 : 0.42);
      });
    }
    g.phonemes.forEach((p, i) => {
      let w = phonemeDurationWeight(p.ph, p.stress as number);
      const next = g.phonemes[i + 1];
      if (!next || next.wordIndex !== p.wordIndex) w *= 1.08; // mild word-final lengthening
      units.push({ ph: p.ph, wordIndex: p.wordIndex, weight: w, isPause: false });
      if (!next || next.wordIndex !== p.wordIndex) {
        const pause = punctByWord.get(p.wordIndex);
        if (pause && next) units.push({ ph: "PAU", wordIndex: p.wordIndex, weight: pause / 0.145, isPause: true });
      }
    });
    const totalWeight = units.reduce((s, u) => s + u.weight, 0) || 1;
    const pauseWeight = units.filter((u) => u.isPause).reduce((s, u) => s + u.weight, 0);
    void totalWeight;
    // VAD speech duration already excludes pauses: phoneme time budget is
    // exactly speechDur (subtracting phantom pause time caused linear drift).
    const phonemeSpeechDur = Math.max(0.05, speechDur);
    const scale = phonemeSpeechDur / Math.max(1e-9, totalWeight - pauseWeight);
    // place units into speech segments sequentially; pauses consume gaps first
    const phonemes: AlignedPhoneme[] = [];
    let segIdx = 0;
    let cursor = segments[0]!.start;
    const advance = (dur: number) => {
      // Clamp phoneme ends at segment boundaries: a phoneme never straddles a
      // silence gap (the leftover is dropped, next phoneme starts in the
      // next segment) — prevents one phoneme stretching across a pause.
      let remaining = dur;
      while (remaining > 0 && segIdx < segments.length) {
        const seg = segments[segIdx]!;
        const avail = seg.end - cursor;
        if (avail >= remaining) { cursor += remaining; remaining = 0; }
        else if (avail > 0) { cursor = seg.end; remaining = 0; }
        else { segIdx++; cursor = segments[segIdx]?.start ?? cursor; }
      }
      return cursor;
    };
    for (const u of units) {
      if (u.isPause) {
        const pauseDur = Math.max(0.06, u.weight * scale);
        const start = cursor;
        const seg = segments[segIdx];
        const atSegmentEnd = seg !== undefined && cursor >= seg.end - 0.08;
        phonemes.push({ ph: "PAU", start, end: start + pauseDur, wordIndex: u.wordIndex });
        if (!atSegmentEnd && seg !== undefined) advance(pauseDur); // merged short pause inside a segment
        // else: pause fills the inter-segment gap (times fixed after placement)
        continue;
      }
      const dur = Math.min(0.4, Math.max(0.03, u.weight * scale));
      const start = cursor;
      advance(dur);
      phonemes.push({ ph: u.ph, start, end: cursor, wordIndex: u.wordIndex, word: g.words[u.wordIndex]?.word });
    }
    // End-anchor warp: stretch/shrink linearly so placement spans the full
    // detected speech extent (removes linear scale drift; first start anchored).
    {
      const first = phonemes.find((p) => p.ph !== "PAU");
      const last = [...phonemes].reverse().find((p) => p.ph !== "PAU");
      const segStart = segments[0]?.start ?? 0;
      const segEnd = segments[segments.length - 1]?.end ?? last?.end ?? 0;
      if (first && last && last.end > first.start && segEnd > segStart) {
        const f = (segEnd - segStart) / (last.end - first.start);
        if (Math.abs(f - 1) > 0.005 && f > 0.7 && f < 1.4) {
          for (const p of phonemes) { p.start = segStart + (p.start - first.start) * f; p.end = segStart + (p.end - first.start) * f; }
        }
      }
    }
    phonemes.forEach((p, i) => {
      if (p.ph !== "PAU") return;
      const prev = phonemes[i - 1], next = phonemes[i + 1];
      if (prev && next) { p.start = prev.end; p.end = Math.max(prev.end + 0.02, next.start); }
    });
    refineBoundaries(phonemes, features, vad.lo);
    // build words from phoneme spans (excluding pauses at edges trimmed below)
    const words: AlignedWord[] = [];
    g.words.forEach((w, wi) => {
      const ps = phonemes.filter((p) => p.wordIndex === wi && p.ph !== "PAU");
      if (ps.length) words.push({ word: w.word, start: ps[0]!.start, end: ps[ps.length - 1]!.end });
    });
    for (const p of phonemes) {
      const insideSpeech = segments.some((sg) => p.start >= sg.start - 0.02 && p.end <= sg.end + 0.02);
      const dur = p.end - p.start;
      p.confidence = Math.max(0.3, Math.min(0.95, (insideSpeech ? 0.85 : 0.5) * (dur >= 0.025 ? 1 : 0.75)));
    }
    return { phonemes, words, source: "transcript", duration: a.duration };
  }
}

function refineBoundaries(phonemes: AlignedPhoneme[], features: AudioFrameFeatures[], _lo: number): void {
  if (features.length === 0 || phonemes.length < 2) return;
  const rmsSmooth = smooth(features.map((f) => f.rms), 5);
  const rmsAtTime = (t: number): number => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < features.length; i++) { const d = Math.abs(features[i]!.t - t); if (d < bd) { bd = d; best = rmsSmooth[i]!; } }
    return best;
  };
  const expectedLevel = (ph: string): number => {
    const cls = phonemeClass(ph);
    return cls === "vowel" ? 1 : cls === "stop" ? 0.25 : cls === "fricative" ? 0.6 : cls === "pause" ? 0 : 0.7;
  };
  const CENTROID_TABLE: Record<string, number> = {
    AA: 1100, AE: 1600, AH: 1000, AO: 900, AW: 1100, AY: 1400, EH: 1400, ER: 1100, EY: 1300,
    IH: 1400, IY: 1700, OW: 900, OY: 1200, UH: 1000, UW: 700,
    S: 3800, SH: 2800, Z: 3400, ZH: 2600, F: 3000, V: 2800, TH: 3000, DH: 2600, HH: 2200,
    CH: 2600, JH: 2400, P: 1200, B: 1100, T: 1600, D: 1400, K: 1500, G: 1400,
    M: 900, N: 1100, NG: 1200, L: 1300, R: 1200, W: 800, Y: 1400,
  };
  const expectedCentroid = (ph: string): number => CENTROID_TABLE[ph.toUpperCase().replace(/\d/g, "")] ?? 1400;
  const centroidAtTime = (t: number): number => {
    let best = 1400, bd = Infinity;
    for (const f of features) { const d = Math.abs(f.t - t); if (d < bd) { bd = d; best = f.centroid; } }
    return best;
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < phonemes.length; i++) {
      const prev = phonemes[i - 1]!, cur = phonemes[i]!;
      if (cur.ph === "PAU" || prev.ph === "PAU") continue;
      const boundary = prev.end;
      const window = Math.min(0.16, Math.min(prev.end - prev.start, cur.end - cur.start) * 0.6);
      if (window < 0.01) continue;
      // word boundaries prefer energy dips; within-word prefer envelope matching class levels (DTW-lite local search)
      const isWordBoundary = prev.wordIndex !== cur.wordIndex;
      let bestT = boundary, bestScore = -Infinity;
      const steps = 13;
      for (let k = 0; k <= steps; k++) {
        const t = boundary - window + ((2 * window * k) / steps);
        const r = rmsAtTime(t);
        let score: number;
        if (isWordBoundary) score = -r; // dip
        else {
          const leftExp = expectedLevel(prev.ph), rightExp = expectedLevel(cur.ph);
          const rl = rmsAtTime(t - 0.03), rr = rmsAtTime(t + 0.03);
          const cl = centroidAtTime(t - 0.03), cr = centroidAtTime(t + 0.03);
          const centCost = Math.abs(cl - expectedCentroid(prev.ph)) / 4000 + Math.abs(cr - expectedCentroid(cur.ph)) / 4000;
          score = -(Math.abs(rl - leftExp * 0.35) + Math.abs(rr - rightExp * 0.35)) - centCost * 0.6;
        }
        score -= Math.abs(t - boundary) * 2.2; // stay near model boundary
        if (score > bestScore) { bestScore = score; bestT = t; }
      }
      prev.end = bestT; cur.start = bestT;
    }
  }
  // enforce monotonic + min durations
  for (let i = 0; i < phonemes.length; i++) {
    const p = phonemes[i]!;
    if (p.end < p.start + 0.015) p.end = p.start + 0.015;
    if (i > 0 && p.start < phonemes[i - 1]!.end) { p.start = phonemes[i - 1]!.end; if (p.end < p.start) p.end = p.start + 0.015; }
  }
}
const VIS_PH: Record<string, string> = { REST: "PAU", MBP: "M", AI: "AA", E: "EH", I: "IY", O: "OW", OU: "AW", U: "UW", W: "W", FV: "F", L: "L", TH: "TH", SZ: "S", R: "ER", DTS: "T" };
/**
 * Transcript-free alignment: mouth states directly from audio features —
 * energy -> openness, centroid -> wide/round, ZCR+high-band -> fricative,
 * bursts after silence -> bilabial closure.
 */
export class AcousticAligner implements PhonemeAligner {
  name = "acoustic";
  constructor(private readonly ctx: { visemeSet?: VisemeSetDef } = {}) {}
  align(audio: DecodedAudio): Alignment {
    const a = ensureSr(audio);
    const features = analyzeAudio(a);
    const vad = vadSegments(features);
    const set = this.ctx.visemeSet;
    const rmsVals = features.map((f) => f.rms);
    const p95 = Math.max(1e-6, [...rmsVals].sort((x, y) => y - x)[Math.floor(rmsVals.length * 0.05)] ?? 0.2);
    const energyNorm = (r: number) => Math.min(1, r / p95);
    interface RawSeg { vis: string; start: number; end: number }
    const raw: RawSeg[] = [];
    let lastSpeechT = -10;
    let prevVis = "REST";
    for (let i = 0; i < features.length; i++) {
      const f = features[i]!;
      const e = energyNorm(f.rms);
      const speech = vad.segments.some((s) => f.t >= s.start && f.t < s.end);
      let vis = "REST";
      if (speech && e > 0.06) {
        const afterSilence = f.t - lastSpeechT > 0.14 || prevVis === "REST";
        const rising = i > 0 && f.rms > (features[i - 1]!.rms ?? 0) * 1.4;
        if (afterSilence && rising && f.zcr < 0.22 && f.centroid < 2600) vis = "MBP";
        else if (f.zcr > 0.16 && f.highBand > 0.3) vis = set && set.name === "vis15" ? "SZ" : "FV";
        else if (e > 0.62) vis = f.centroid < 1400 ? "O" : "AI";
        else if (e > 0.34) vis = f.centroid > 3200 ? "E" : f.centroid < 1100 ? "U" : "L";
        else if (e > 0.16) vis = f.centroid > 2600 ? "E" : "DTS";
        else vis = "MBP";
        lastSpeechT = f.t;
      }
      const frameEnd = f.t + 256 / 22050;
      const last = raw[raw.length - 1];
      if (last && last.vis === vis && Math.abs(last.end - f.t) < 0.03) last.end = frameEnd;
      else raw.push({ vis, start: f.t, end: frameEnd });
      prevVis = vis;
    }
    // merge tiny segments <35ms into neighbors
    const merged: RawSeg[] = [];
    for (const s of raw) {
      if (s.end - s.start < 0.035 && merged.length) { merged[merged.length - 1]!.end = s.end; continue; }
      merged.push({ ...s });
    }
    const phonemes: AlignedPhoneme[] = merged.map((s) => ({
      ph: VIS_PH[s.vis] ?? "EH", start: s.start, end: s.end, visemeOverride: s.vis,
      confidence: s.vis === "REST" ? 0.9 : 0.72,
    }));
    const words: AlignedWord[] = [];
    return { phonemes, words, source: "acoustic", duration: a.duration };
  }
}
export interface RhubarbCue { start: number; end: number; value: string }
export function parseRhubarb(jsonText: string): Alignment {
  const data = JSON.parse(jsonText) as { mouthCues?: RhubarbCue[] };
  const cues = data.mouthCues ?? [];
  return {
    phonemes: cues.map((c) => ({ ph: representativePhoneme(c.value), start: c.start, end: c.end, visemeOverride: c.value })),
    words: [], source: "rhubarb", duration: cues.length ? cues[cues.length - 1]!.end : 0,
  };
}
export function parseWhisper(jsonText: string): Alignment {
  const data = JSON.parse(jsonText) as { segments?: Array<{ words?: Array<{ word: string; start: number; end: number }> }>; words?: Array<{ word: string; start: number; end: number }> };
  const wordsIn = data.words ?? data.segments?.flatMap((s) => s.words ?? []).filter((w) => w) ?? [];
  const phonemes: AlignedPhoneme[] = []; const words: AlignedWord[] = [];
  let dur = 0;
  wordsIn.forEach((w, wi) => {
    const g = g2p(w.word.trim());
    const totalW = g.phonemes.reduce((s, p) => s + phonemeDurationWeight(p.ph), 0) || 1;
    const span = Math.max(0.02, w.end - w.start);
    let cur = w.start;
    for (const p of g.phonemes) {
      const d = (phonemeDurationWeight(p.ph) / totalW) * span;
      phonemes.push({ ph: p.ph, start: cur, end: cur + d, wordIndex: wi, word: w.word.trim() });
      cur += d;
    }
    words.push({ word: w.word.trim(), start: w.start, end: w.end });
    dur = Math.max(dur, w.end);
  });
  return { phonemes, words, source: "whisper", duration: dur };
}
export function parseTextGrid(text: string): Alignment {
  const phonemes: AlignedPhoneme[] = []; const words: AlignedWord[] = [];
  const tierRegex = /name = "(phones|words)"/g;
  const blocks = text.split(/item \[/);
  void tierRegex;
  for (const block of blocks) {
    const isPhones = /name\s*=\s*"phones"/.test(block);
    const isWords = /name\s*=\s*"words"/.test(block);
    if (!isPhones && !isWords) continue;
    const intervalRegex = /intervals(?:\s*\[\d+\])?\s*:\s*\r?\n\s*xmin = ([\d.]+)\s*\r?\n\s*xmax = ([\d.]+)[\s\S]*?text = "([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = intervalRegex.exec(block)) !== null) {
      const start = parseFloat(m[1]!), end = parseFloat(m[2]!), label = m[3]!;
      if (!label || label === " " || label === "<eps>" || label.toLowerCase() === "sil") {
        if (isPhones) phonemes.push({ ph: "PAU", start, end });
        continue;
      }
      if (isPhones) phonemes.push({ ph: label.replace(/\d/g, "").toUpperCase(), start, end });
      else words.push({ word: label, start, end });
    }
  }
  phonemes.sort((a, b) => a.start - b.start);
  return { phonemes, words, source: "mfa-textgrid", duration: phonemes.length ? phonemes[phonemes.length - 1]!.end : 0 };
}
export interface TtsVisemeEvent { time: number; duration?: number; viseme: string }
export function parseTtsVisemeEvents(events: TtsVisemeEvent[]): Alignment {
  const sorted = [...events].sort((a, b) => a.time - b.time);
  const phonemes = sorted.map((e, i) => ({
    ph: representativePhoneme(e.viseme), start: e.time,
    end: e.time + (e.duration ?? (sorted[i + 1] ? sorted[i + 1]!.time - e.time : 0.12)),
    visemeOverride: e.viseme,
  }));
  return { phonemes, words: [], source: "tts-events", duration: phonemes.length ? phonemes[phonemes.length - 1]!.end : 0 };
}
export class ExternalAligner implements PhonemeAligner {
  name = "external";
  constructor(private readonly format: "rhubarb" | "whisper" | "textgrid" | "tts-events", private readonly data: string | TtsVisemeEvent[]) {}
  align(): Alignment {
    switch (this.format) {
      case "rhubarb": return parseRhubarb(String(this.data));
      case "whisper": return parseWhisper(String(this.data));
      case "textgrid": return parseTextGrid(String(this.data));
      case "tts-events": return parseTtsVisemeEvents(this.data as TtsVisemeEvent[]);
    }
  }
}
export function alignDialogue(audio: DecodedAudio, transcript: string | undefined, opts: { dictionary?: PronunciationDictionary; preferTranscript?: boolean } = {}): Alignment {
  if (transcript && transcript.trim() && opts.preferTranscript !== false) return new TranscriptAligner({ dictionary: opts.dictionary }).align(audio, transcript);
  return new AcousticAligner().align(audio);
}
export { phonemeToViseme };
