/**
 * Alignment artifact contract (invariant I4): nondeterministic/learned
 * aligner output is captured once as a content-hashed artifact; replays
 * read the artifact and never re-call the model. Identical inputs +
 * adapter identity always produce the identical artifactHash.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TranscriptAligner, type Alignment, type AlignerContext } from "./aligners.js";
import type { DecodedAudio } from "./wav.js";

export interface ArtifactPhoneme { ipa: string; t0: number; t1: number; confidence: number; wordIndex?: number }
export interface ArtifactWord { text: string; t0: number; t1: number; confidence: number }
export interface AlignmentArtifact {
  artifactHash: string;
  adapter: string;
  version: string;
  modelHash?: string;
  phonemes: ArtifactPhoneme[];
  words?: ArtifactWord[];
}
export interface AlignerAdapter {
  id: string;
  version: string;
  modelHash?: string;
  align(audio: DecodedAudio, transcript?: string, lang?: string): Promise<{ phonemes: Array<Partial<ArtifactPhoneme> & { ph?: string; start?: number; end?: number }>; words?: Array<{ text?: string; word?: string; t0?: number; start?: number; t1?: number; end?: number; confidence?: number }> }>;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
export function artifactContentHash(body: Omit<AlignmentArtifact, "artifactHash">): string {
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  const canonicalBody = {
    adapter: body.adapter,
    version: body.version,
    modelHash: body.modelHash ?? null,
    phonemes: body.phonemes.map((p) => ({ ipa: p.ipa, t0: round(p.t0), t1: round(p.t1), confidence: round(p.confidence), wordIndex: p.wordIndex ?? null })),
    words: (body.words ?? []).map((w) => ({ text: w.text, t0: round(w.t0), t1: round(w.t1), confidence: round(w.confidence) })),
  };
  return `sha256:${createHash("sha256").update(canonical(canonicalBody), "utf8").digest("hex")}`;
}

export async function alignToArtifact(adapter: AlignerAdapter, audio: DecodedAudio, transcript?: string, lang?: string): Promise<AlignmentArtifact> {
  const raw = await adapter.align(audio, transcript, lang);
  const phonemes: ArtifactPhoneme[] = raw.phonemes.map((p) => ({
    ipa: p.ipa ?? p.ph ?? "",
    t0: p.t0 ?? p.start ?? 0,
    t1: p.t1 ?? p.end ?? 0,
    confidence: p.confidence ?? 1,
    ...(p.wordIndex !== undefined ? { wordIndex: p.wordIndex } : {}),
  }));
  const words: ArtifactWord[] | undefined = raw.words?.map((w) => ({
    text: w.text ?? w.word ?? "",
    t0: w.t0 ?? w.start ?? 0,
    t1: w.t1 ?? w.end ?? 0,
    confidence: w.confidence ?? 1,
  }));
  const body: Omit<AlignmentArtifact, "artifactHash"> = {
    adapter: adapter.id,
    version: adapter.version,
    ...(adapter.modelHash ? { modelHash: adapter.modelHash } : {}),
    phonemes,
    ...(words ? { words } : {}),
  };
  return { ...body, artifactHash: artifactContentHash(body) };
}

/** Reconstruct a standard Alignment from a pinned artifact — no model call. */
export function replayAlignment(artifact: AlignmentArtifact): Alignment {
  const expected = artifactContentHash(artifact);
  if (expected !== artifact.artifactHash) throw new Error(`Alignment artifact hash mismatch: stored ${artifact.artifactHash}, computed ${expected}. The artifact is corrupt or was tampered with.`);
  const duration = artifact.phonemes.reduce((m, p) => Math.max(m, p.t1), 0);
  return {
    phonemes: artifact.phonemes.map((p) => ({ ph: p.ipa, start: p.t0, end: p.t1, confidence: p.confidence, ...(p.wordIndex !== undefined ? { wordIndex: p.wordIndex } : {}) })),
    words: (artifact.words ?? []).map((w) => ({ word: w.text, start: w.t0, end: w.t1 })),
    source: `replay:${artifact.adapter}`,
    duration,
  };
}

/** Wrap the built-in TranscriptAligner as a spec AlignerAdapter. */
export function transcriptAlignerAdapter(ctx: AlignerContext = {}): AlignerAdapter {
  return {
    id: "transcript",
    version: "1",
    async align(audio, transcript, lang) {
      const aligned = new TranscriptAligner({ ...ctx, lang: lang ?? ctx.lang }).align(audio, transcript);
      return {
        phonemes: aligned.phonemes.map((p) => ({ ipa: p.ph, t0: p.start, t1: p.end, confidence: p.confidence ?? 1, wordIndex: p.wordIndex })),
        words: aligned.words.map((w) => ({ text: w.word, t0: w.start, t1: w.end, confidence: 1 })),
      };
    },
  };
}

/** Content-addressed artifact store (in-memory + optional directory). */
export class ArtifactStore {
  private readonly map = new Map<string, AlignmentArtifact>();
  constructor(private readonly dir?: string) {
    if (dir && existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        if (!f.endsWith(".json")) continue;
        try {
          const a = JSON.parse(readFileSync(join(dir, f), "utf8")) as AlignmentArtifact;
          this.map.set(a.artifactHash, a);
        } catch { /* skip unreadable artifact file */ }
      }
    }
  }
  put(artifact: AlignmentArtifact): string {
    if (artifactContentHash(artifact) !== artifact.artifactHash) throw new Error(`Refusing to store corrupt artifact ${artifact.artifactHash} (hash mismatch).`);
    this.map.set(artifact.artifactHash, artifact);
    if (this.dir) {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(join(this.dir, `${artifact.artifactHash.replace("sha256:", "")}.json`), JSON.stringify(artifact, null, 2));
    }
    return artifact.artifactHash;
  }
  get(hash: string): AlignmentArtifact | undefined { return this.map.get(hash); }
  has(hash: string): boolean { return this.map.has(hash); }
  get size(): number { return this.map.size; }
}
