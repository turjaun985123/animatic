import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DecodedAudio } from "./wav.js";
import { encodeWav } from "./wav.js";
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TranscriptAligner, AcousticAligner, parseWhisper, type Alignment, type PhonemeAligner, type AlignedPhoneme } from "./aligners.js";
import type { VisemeSegment } from "./coarticulation.js";
import { phonemeToViseme, type VisemeSetDef } from "./visemes.js";
import { resample } from "./wav.js";

export interface ConfidenceAligner extends PhonemeAligner { alignWithConfidence(audio: DecodedAudio, transcript?: string): Alignment }
function withConfidence(alignment: Alignment, base: number): Alignment {
  return {
    ...alignment,
    phonemes: alignment.phonemes.map((p) => ({ ...p, confidence: p.confidence ?? base })),
  };
}
/**
 * Ensemble aligner: a primary (transcript) alignment provides the phoneme
 * scaffold; secondary aligners (acoustic / neural) contribute per-phoneme
 * confidence and viseme corrections where the primary is uncertain.
 * Low-confidence phonemes blend toward the acoustic result so mouths never
 * freeze on alignment errors.
 */
export class EnsembleAligner implements PhonemeAligner {
  name = "ensemble";
  constructor(private readonly opts: { primary?: PhonemeAligner; secondaries?: PhonemeAligner[]; fallbackThreshold?: number; visemeSet?: VisemeSetDef } = {}) {}
  async align(audio: DecodedAudio, transcript?: string): Promise<Alignment> {
    const primary = this.opts.primary ?? (transcript ? new TranscriptAligner() : new AcousticAligner({ visemeSet: this.opts.visemeSet }));
    const secondaries = this.opts.secondaries ?? (transcript ? [new AcousticAligner({ visemeSet: this.opts.visemeSet })] : []);
    const main = await primary.align(audio, transcript);
    const others: Alignment[] = [];
    for (const s of secondaries) {
      try { others.push(await s.align(audio, transcript)); } catch { /* secondary failure never blocks */ }
    }
    const threshold = this.opts.fallbackThreshold ?? 0.55;
    const set = this.opts.visemeSet;
    const phonemes: AlignedPhoneme[] = main.phonemes.map((p) => {
      const conf = p.confidence ?? 0.8;
      let bestConf = conf;
      let visemeOverride = p.visemeOverride;
      for (const other of others) {
        const mid = (p.start + p.end) / 2;
        const hit = other.phonemes.find((o) => mid >= o.start && mid < o.end);
        if (!hit) continue;
        const otherConf = hit.confidence ?? 0.6;
        // weighted confidence: primary + corroborating secondary
        const corroborates = set ? (hit.visemeOverride ?? phonemeToViseme(hit.ph, set)) === (visemeOverride ?? phonemeToViseme(p.ph, set)) : hit.ph === p.ph;
        bestConf = Math.min(1, Math.max(bestConf, corroborates ? (conf + otherConf) / 1.6 : conf * 0.9));
        if (conf < threshold && hit.visemeOverride) visemeOverride = hit.visemeOverride;
      }
      return { ...p, confidence: bestConf, ...(visemeOverride ? { visemeOverride } : {}) };
    });
    return { ...main, phonemes, source: `ensemble(${main.source}+${others.map((o) => o.source).join(",")})` };
  }
}
export type ExecNeuralFn = (command: string) => Promise<string>;
const execFileAsync = promisify(execFile);
async function defaultExec(command: string): Promise<string> {
  const { stdout } = await execFileAsync("sh", ["-c", command], { timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}
/**
 * Optional neural forced-alignment adapter behind an external process
 * (wav2vec2-CTC, whisper.cpp, MFA CLI, …). The command template may use
 * {audio} (temp wav path), {transcript} (shell-quoted text) and {out}
 * (temp json path); stdout JSON is also accepted when no {out} is used.
 * Expected JSON: {phonemes:[{ph|phoneme,start,end,confidence?}]} or Whisper JSON.
 * Pure-code fallback: pair with EnsembleAligner (falls back on failure).
 */
export class ExternalProcessAligner implements PhonemeAligner {
  name = "external-process";
  constructor(private readonly opts: { command: string; execFn?: ExecNeuralFn; timeoutMs?: number }) {
    if (!opts.command.trim()) throw new Error("ExternalProcessAligner requires a command template");
  }
  async align(audio: DecodedAudio, transcript?: string): Promise<Alignment> {
    const execFn = this.opts.execFn ?? defaultExec;
    const dir = await mkdtemp(join(tmpdir(), "animatic-align-"));
    try {
      const audioPath = join(dir, "audio.wav");
      const outPath = join(dir, "alignment.json");
      const a22 = audio.sampleRate === 22050 ? audio : { samples: resample(audio.samples, audio.sampleRate, 22050), sampleRate: 22050, channelCount: 1, duration: audio.samples.length / 22050 };
      await writeFile(audioPath, encodeWav(a22));
      const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
      const cmd = this.opts.command
        .replaceAll("{audio}", quoted(audioPath))
        .replaceAll("{out}", quoted(outPath))
        .replaceAll("{transcript}", quoted(transcript ?? ""));
      const stdout = await execFn(cmd);
      let jsonText = stdout.trim();
      if (this.opts.command.includes("{out}")) {
        try { jsonText = await import("node:fs/promises").then((fs) => fs.readFile(outPath, "utf8")); } catch { /* fall back to stdout */ }
      }
      if (!jsonText) throw new Error("External aligner produced no JSON output");
      const data = JSON.parse(jsonText) as { phonemes?: Array<Record<string, unknown>>; segments?: unknown };
      if (data.phonemes) {
        const phonemes: AlignedPhoneme[] = data.phonemes.map((p) => ({
          ph: String(p["ph"] ?? p["phoneme"] ?? ""),
          start: Number(p["start"] ?? p["start_time"] ?? 0),
          end: Number(p["end"] ?? p["end_time"] ?? 0),
          ...(typeof p["confidence"] === "number" ? { confidence: p["confidence"] as number } : {}),
        })).filter((p) => p.ph && p.end > p.start);
        phonemes.sort((a, b) => a.start - b.start);
        return { phonemes, words: [], source: "external-process", duration: audio.duration };
      }
      if (data.segments) return { ...parseWhisper(jsonText), source: "external-whisper" };
      throw new Error("External aligner JSON has neither phonemes[] nor segments[]");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
/** Whisper (whisper.cpp CLI) convenience adapter producing word-timed alignment. */
export function whisperCliAligner(binPath: string, modelPath: string, execFn?: ExecNeuralFn): ExternalProcessAligner {
  const cmd = `${binPath} -m ${modelPath} -f {audio} -oj -of {outbase} -ml 1`;
  void cmd;
  return new ExternalProcessAligner({
    command: `${binPath} -m ${modelPath} -f {audio} --output-json --output-file {out}`,
    execFn,
  });
}
/**
 * Streaming lip-sync: push audio chunks, receive viseme events with a
 * configurable latency. Internally re-aligns the buffered audio with the
 * AcousticAligner and emits segments that are older than the latency window.
 */
export class StreamingLipSync {
  private buffer: Float32Array = new Float32Array(0);
  private emittedUntil = 0;
  private sampleRate = 22050;
  constructor(private readonly opts: { latencySec?: number; visemeSet?: VisemeSetDef } = {}) {}
  private toAudio(): DecodedAudio {
    return { samples: this.buffer, sampleRate: this.sampleRate, channelCount: 1, duration: this.buffer.length / this.sampleRate };
  }
  push(chunk: Float32Array, sampleRate = 22050): VisemeSegment[] {
    this.sampleRate = sampleRate;
    const merged = new Float32Array(this.buffer.length + chunk.length);
    merged.set(this.buffer); merged.set(chunk, this.buffer.length);
    this.buffer = merged;
    const latency = this.opts.latencySec ?? 0.25;
    const horizon = this.toAudio().duration - latency;
    if (horizon <= this.emittedUntil) return [];
    const alignment = new AcousticAligner({ visemeSet: this.opts.visemeSet }).align(this.toAudio());
    const segs = alignment.phonemes
      .filter((p) => p.start >= this.emittedUntil - 1e-9 && p.end <= horizon + 0.05)
      .map((p) => ({ viseme: p.visemeOverride ?? "E", start: p.start, end: Math.min(p.end, horizon) }));
    const mergedSegs: VisemeSegment[] = [];
    for (const s of segs) {
      const last = mergedSegs[mergedSegs.length - 1];
      if (last && last.viseme === s.viseme) last.end = s.end;
      else mergedSegs.push({ ...s });
    }
    if (mergedSegs.length) this.emittedUntil = mergedSegs[mergedSegs.length - 1]!.end;
    return mergedSegs;
  }
  flush(): VisemeSegment[] {
    const alignment = new AcousticAligner({ visemeSet: this.opts.visemeSet }).align(this.toAudio());
    const segs = alignment.phonemes
      .filter((p) => p.end > this.emittedUntil)
      .map((p) => ({
        viseme: p.visemeOverride ?? "E",
        start: Math.max(p.start, this.emittedUntil),
        end: p.end,
      }))
      .filter((s) => s.end > s.start);
    const mergedSegs: VisemeSegment[] = [];
    for (const s of segs) {
      const last = mergedSegs[mergedSegs.length - 1];
      if (last && last.viseme === s.viseme) last.end = s.end;
      else mergedSegs.push({ ...s });
    }
    this.emittedUntil = this.toAudio().duration;
    return mergedSegs;
  }
}
export { withConfidence };
