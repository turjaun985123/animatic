import { decodeAudioFile } from "@animatic/lipsync";
import { measureLoudness } from "@animatic/audio";
import { resolve } from "node:path";
import type { SceneDocument } from "@animatic/core";
import { lintScene, type QAIssue } from "./qa.js";
import { sceneEnd } from "@animatic/core";

export interface CriticIssue extends QAIssue { critic: string }
export interface TextCriticResult { issues: CriticIssue[] }
export function textCritic(scene: SceneDocument): TextCriticResult {
  return { issues: lintScene(scene).map((i) => ({ ...i, critic: "text" })) };
}
export interface AudioCriticResult {
  integratedLufs: number | null; truePeakDbTp: number | null; clippingSamples: number;
  silenceGaps: Array<{ start: number; end: number }>; issues: CriticIssue[];
}
/** Audio critic: loudness/clipping/silence-gap analysis of the scene's audio tracks. */
export async function audioCritic(scene: SceneDocument, workDir: string): Promise<AudioCriticResult> {
  const issues: CriticIssue[] = [];
  const tracks = scene.audioTracks;
  if (!tracks.length) {
    return { integratedLufs: null, truePeakDbTp: null, clippingSamples: 0, silenceGaps: [], issues };
  }
  let integrated = -Infinity;
  let truePeak = -Infinity;
  let clipping = 0;
  const spans: Array<{ start: number; end: number }> = [];
  for (const tr of tracks) {
    let audio: Awaited<ReturnType<typeof decodeAudioFile>>;
    try { audio = await decodeAudioFile(resolve(workDir, tr.src)); } catch { continue; }
    const report = measureLoudness(audio.samples, audio.sampleRate);
    integrated = Math.max(integrated, report.integratedLufs);
    truePeak = Math.max(truePeak, report.truePeakDbTp);
    for (let i = 0; i < audio.samples.length; i++) if (Math.abs(audio.samples[i]!) >= 0.999) clipping++;
    spans.push({ start: tr.start, end: tr.start + audio.duration });
  }
  spans.sort((a, b) => a.start - b.start);
  const silenceGaps: Array<{ start: number; end: number }> = [];
  for (let i = 1; i < spans.length; i++) {
    const gap = spans[i]!.start - spans[i - 1]!.end;
    if (gap > 1.2) silenceGaps.push({ start: spans[i - 1]!.end, end: spans[i]!.start });
  }
  if (Number.isFinite(integrated) && (integrated < -20 || integrated > -8)) {
    issues.push({ critic: "audio", code: "audio-loudness", severity: "warning", message: `Dialogue loudness ${integrated.toFixed(1)} LUFS (target ≈ -14 for Shorts)`, hint: "Use normalize_loudness or raise/lower track gainDb." });
  }
  if (clipping > 0) {
    issues.push({ critic: "audio", code: "audio-clipping", severity: "error", message: `${clipping} clipped samples across dialogue tracks`, hint: "Reduce gainDb on the loudest track or run normalize_loudness (true-peak limiter)." });
  }
  for (const g of silenceGaps) {
    issues.push({ critic: "audio", code: "pacing-dead-air", severity: "warning", message: `Silence gap ${(g.end - g.start).toFixed(1)}s from ${g.start.toFixed(1)}s`, timeRange: g, hint: "Tighten dialogue timing or add an action/music bed under the gap." });
  }
  return {
    integratedLufs: Number.isFinite(integrated) ? integrated : null,
    truePeakDbTp: Number.isFinite(truePeak) ? truePeak : null,
    clippingSamples: clipping, silenceGaps, issues,
  };
}
export interface PacingResult { issues: CriticIssue[]; firstDialogueAt: number | null; deadAirSec: number }
/** Pacing critic: dead air, rushed lines, hook strength in the first 2s (Shorts). */
export function pacingCritic(scene: SceneDocument): PacingResult {
  const issues: CriticIssue[] = [];
  const duration = sceneEnd(scene);
  const dialogue = [...scene.dialogue].sort((a, b) => a.start - b.start);
  const firstDialogueAt = dialogue.length ? dialogue[0]!.start : null;
  if (scene.settings.height > scene.settings.width && (firstDialogueAt === null || firstDialogueAt > 2)) {
    issues.push({ critic: "pacing", code: "pacing-weak-hook", severity: "warning", message: `First dialogue starts at ${firstDialogueAt?.toFixed(1) ?? "never"}s — Shorts hooks land within 2s`, hint: "Move the first line earlier or open with a strong action/visual at t=0." });
  }
  let deadAir = 0;
  let cursor = 0;
  const spans: Array<{ start: number; end: number }> = dialogue.map((d) => ({ start: d.start, end: d.end ?? d.start + 2 }));
  for (const s of spans) {
    if (s.start - cursor > 1.5) {
      deadAir += s.start - cursor;
      issues.push({ critic: "pacing", code: "pacing-dead-air", severity: "warning", message: `Dead air ${(s.start - cursor).toFixed(1)}s before ${cursor.toFixed(1)}s`, timeRange: { start: cursor, end: s.start }, hint: "Fill with action, music, or tighten the previous line." });
    }
    cursor = Math.max(cursor, s.end);
  }
  if (duration - cursor > 2.5 && dialogue.length) {
    deadAir += duration - cursor;
    issues.push({ critic: "pacing", code: "pacing-tail", severity: "info", message: `Tail silence ${(duration - cursor).toFixed(1)}s after last line`, timeRange: { start: cursor, end: duration }, hint: "End on the button line or fade audio quickly." });
  }
  for (const d of dialogue) {
    const len = (d.end ?? d.start + 2) - d.start;
    if (len < 0.4) issues.push({ critic: "pacing", code: "pacing-rushed", severity: "warning", node: d.character, message: `Line at ${d.start.toFixed(1)}s is only ${len.toFixed(2)}s long (rushed)`, timeRange: { start: d.start, end: d.end ?? d.start + len }, hint: "Lengthen the line or slow the delivery (synth pace)." });
  }
  return { issues, firstDialogueAt, deadAirSec: deadAir };
}
export interface VlmIssue { code: string; severity: "error" | "warning" | "info"; message: string; time?: number; hint: string }
export interface VlmClient {
  name: string;
  critique(input: { imageBase64: string; t: number; rubric: string[] }): Promise<VlmIssue[]>;
}
export const VLM_RUBRIC = ["readability", "composition", "expression clarity", "continuity", "text legibility", "visual bugs"];
export class StubVlmClient implements VlmClient {
  name = "stub-vlm";
  constructor(private readonly canned: VlmIssue[] = []) {}
  async critique(): Promise<VlmIssue[]> { return this.canned.map((i) => ({ ...i })); }
}
/** HTTP VLM adapter template: POST {imageBase64, rubric} -> {issues:[...]}. Degrades to [] on failure when constructed with failOpen. */
export class HttpVlmClient implements VlmClient {
  name = "http-vlm";
  constructor(private readonly opts: { url: string; headers?: Record<string, string>; fetchFn?: typeof fetch; failOpen?: boolean }) {}
  async critique(input: { imageBase64: string; t: number; rubric: string[] }): Promise<VlmIssue[]> {
    try {
      const fetchFn = this.opts.fetchFn ?? fetch;
      const res = await fetchFn(this.opts.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.opts.headers ?? {}) },
        body: JSON.stringify({ imageBase64: input.imageBase64, t: input.t, rubric: input.rubric }),
      });
      if (!res.ok) throw new Error(`VLM HTTP ${res.status}`);
      const data = await res.json() as { issues?: VlmIssue[] };
      return Array.isArray(data.issues) ? data.issues : [];
    } catch (e) {
      if (this.opts.failOpen) return [];
      throw e instanceof Error ? e : new Error(String(e));
    }
  }
}
export async function visionCritic(client: VlmClient, frames: Array<{ t: number; imageBase64: string }>): Promise<CriticIssue[]> {
  const out: CriticIssue[] = [];
  for (const f of frames) {
    const issues = await client.critique({ imageBase64: f.imageBase64, t: f.t, rubric: VLM_RUBRIC });
    for (const i of issues) {
      out.push({
        critic: "vision", code: `vision-${i.code}`, severity: i.severity, message: i.message,
        timeRange: i.time !== undefined ? { start: i.time, end: i.time } : { start: f.t, end: f.t },
        hint: i.hint,
      });
    }
  }
  return out;
}
