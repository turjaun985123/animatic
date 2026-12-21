// Dialogue lip-sync driven by Whisper word timings + Motion Core emotion tracks.
import { resolve } from "node:path";
import type { Track } from "@animatic/core";
import { lipSyncFromAudio, decodeAudioFile, g2p, phonemeDurationWeight, type Alignment, type PhonemeAligner } from "@animatic/lipsync";
import { emotionTracks } from "@animatic/motion";
import { FPS } from "./core.js";
import type { LineTiming, TimingFile } from "./audio.js";
import type { ShotDef } from "./types.js";

function buildWhisperAlignment(line: LineTiming): Alignment {
  const g = g2p(line.text);
  const words = line.words.map((w) => ({ word: w.w, start: w.s, end: w.e }));
  const byWord = new Map<number, string[]>();
  for (const p of g.phonemes) {
    const arr = byWord.get(p.wordIndex) ?? [];
    arr.push(p.ph);
    byWord.set(p.wordIndex, arr);
  }
  const phonemes: Alignment["phonemes"] = [];
  const nWords = Math.max(words.length, byWord.size);
  for (let wi = 0; wi < nWords; wi++) {
    const ws = words[Math.min(wi, words.length - 1)];
    const start = ws ? ws.start : 0;
    const end = ws && wi < words.length ? ws.end : Math.max(start + 0.05, line.duration);
    const phs = byWord.get(wi) ?? [];
    const weights = phs.map((ph) => phonemeDurationWeight(ph, 0));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let cur = start;
    phs.forEach((ph, i) => {
      const d = Math.max(0.012, ((end - start) * weights[i]!) / total);
      phonemes.push({ ph, start: cur, end: Math.min(line.duration, cur + d), wordIndex: wi, word: ws?.word });
      cur += d;
    });
  }
  return { phonemes, words, source: "whisper-words", duration: line.duration };
}

// Script emotions the motion library does not know map to its closest set.
const EMOTION_MAP: Record<string, string> = {
  surprised: "surprise", determined: "neutral", calm: "neutral", worried: "fear", afraid: "fear",
};
const KNOWN_EMOTIONS = new Set(["neutral", "happy", "sad", "angry", "fear", "surprise", "disgust", "smug", "sleepy", "confused", "excited", "embarrassed"]);
export function normEmotion(e: string | undefined): string {
  const k = (e ?? "neutral").toLowerCase();
  if (KNOWN_EMOTIONS.has(k)) return k;
  return EMOTION_MAP[k] ?? "neutral";
}

export function dialogueTracks(shot: ShotDef, timing: TimingFile, projectDir: string): Promise<Track[]> {
  return (async () => {
    const out: Track[] = [];
    const lines = Object.values(timing.lines).filter((l) => l.shot === shot.id).sort((a, b) => a.start - b.start);
    for (const ln of lines) {
      const aligner: PhonemeAligner = { name: "whisper-words", align: () => buildWhisperAlignment(ln) };
      const audio = await decodeAudioFile(resolve(projectDir, ln.file));
      const emotion = normEmotion(ln.emotion);
      if (!ln.voiceOver) {
        const res = await lipSyncFromAudio(audio, ln.text, ln.who, {
          fps: FPS, speakerOffset: ln.start, visemeSet: "vis9", performance: true,
          aligner, articulationStrength: ln.who === "mira" ? 0.95 : 0.85, emotion,
        } as never);
        out.push(...(res.tracks as unknown as Track[]));
      }
      // Body / face emotion for the line window (and a little after).
      const emo = emotionTracks(ln.who, emotion, {
        at: Math.max(0, ln.start - 0.12), duration: Math.min(1.4, Math.max(0.6, ln.duration * 0.7)), intensity: 0.85,
      });
      out.push(...(emo as unknown as Track[]));
    }
    return out;
  })();
}
