/**
 * Localization pipeline (spec 3.7): translate (adapter) -> voice (TTS
 * adapter or formant fallback per language pack) -> align -> retime with
 * reading-speed caption reflow -> per-language QA + loudness match.
 * Cultural-sensitivity rules are advisory lints (LOC codes), never blocks.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { discreteTrack, scalarTrack, hashSeed, type SceneDocument, type Track } from "@animatic/core";
import { formantSynthesize, TranscriptAligner, coarticulate, encodeWav, onsetErrorStats, getPack, type DecodedAudio } from "@animatic/lipsync";
import { measureLoudness } from "@animatic/audio";
import { lintScene } from "@animatic/agent";

export interface TranslatorAdapter { translate(text: string, from: string, to: string): string | Promise<string> }
export interface TtsAdapter { synthesize(text: string, lang: string, pitch: number): Promise<DecodedAudio & { truthPhonemes?: Array<{ ph: string; start: number; end: number }> }> }
export const formantTtsAdapter: TtsAdapter = {
  async synthesize(text, lang, pitch) {
    const r = formantSynthesize(text, { seed: hashSeed(`${lang}:${text}`), basePitch: pitch, lang });
    return { ...r.audio, truthPhonemes: r.phonemes.map((p) => ({ ph: p.ph, start: p.start, end: p.end })) };
  },
};
export interface AdvisoryIssue { code: string; severity: "warning"; message: string; fix: string }
export function culturalLint(scene: SceneDocument, lang: string): AdvisoryIssue[] {
  const issues: AdvisoryIssue[] = [];
  const walk = (nodes: SceneDocument["nodes"]) => {
    for (const n of nodes) {
      if (n.type === "text" && (lang === "ar" || lang === "ur") && n.align === "left") {
        issues.push({ code: "LOC001", severity: "warning", message: `RTL locale ${lang}: text "${n.id}" is left-aligned.`, fix: "Use center/right alignment for RTL text nodes." });
      }
      if (n.type === "shape") {
        const fill = typeof n.shape.fill === "string" ? n.shape.fill.toLowerCase() : "";
        if ((lang === "ar") && fill === "#ff0000") issues.push({ code: "LOC003", severity: "warning", message: `Pure red fill on "${n.id}" flagged for ${lang} locale (advisory).`, fix: "Consider a softer red/burgundy for this locale, or accept and record the choice." });
      }
      if (n.type === "group") walk(n.children);
    }
  };
  walk(scene.nodes);
  for (const d of scene.dialogue) {
    if (/\bthumbs up\b/i.test(d.text ?? "") && lang === "ar") issues.push({ code: "LOC002", severity: "warning", message: `Gesture phrase "thumbs up" in line "${d.id}" may offend in some ${lang} regions (advisory).`, fix: "Consider a wave/nod gesture for this locale." });
  }
  return issues;
}

export interface LocaleResult {
  lang: string;
  scene: SceneDocument;
  qaErrors: number;
  lipMedianMs: number | null;
  loudnessDeltaLu: number;
  captions: Array<{ start: number; end: number; text: string; cps: number }>;
  advisories: AdvisoryIssue[];
  duration: number;
}
export interface LocalizeOptions {
  from?: string;
  to: string[];
  translator?: TranslatorAdapter;
  tts?: TtsAdapter;
  audioDir?: string;
  targetLufs?: number;
}
function pitchFor(scene: SceneDocument, charId: string): number {
  let found: number | undefined;
  const walk = (nodes: SceneDocument["nodes"]) => {
    for (const n of nodes) {
      if (n.type === "character" && n.id === charId) {
        const p = (n.character.params as Record<string, unknown>)?.["pitch"];
        if (typeof p === "number") found = p;
      }
      if (n.type === "group") walk(n.children);
    }
  };
  walk(scene.nodes);
  return found ?? 120;
}
function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), x = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(x).padStart(3, "0")}`;
}
export function toSrt(captions: LocaleResult["captions"]): string {
  return captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");
}

/** Localize one scene into N languages unattended; returns per-locale scenes + QA. */
export async function localizeScene(sceneIn: SceneDocument, opts: LocalizeOptions): Promise<{ locales: LocaleResult[] }> {
  const from = opts.from ?? "bn";
  const translator = opts.translator;
  const tts = opts.tts ?? formantTtsAdapter;
  const targetLufs = opts.targetLufs ?? -16;
  const locales: LocaleResult[] = [];
  for (const lang of opts.to) {
    const pack = getPack(lang);
    const scene = JSON.parse(JSON.stringify(sceneIn)) as SceneDocument;
    // Strip per-character mouth/jaw tracks (rebuilt per language below).
    const stripTargets = new Set(scene.dialogue.map((d) => d.character));
    scene.tracks = scene.tracks.filter((t) => {
      const base = t.target.split(".")[0]!;
      const chan = t.target.split(".")[1] ?? "";
      return !(stripTargets.has(base) && (chan === "mouth" || chan === "jaw"));
    });
    let cursor = 0.5;
    const captions: LocaleResult["captions"] = [];
    let lipMedianSum = 0;
    let lipCount = 0;
    let loudDeltaSum = 0;
    for (const line of [...scene.dialogue]) {
      const translated = translator ? await translator.translate(line.text ?? "", from, lang) : (line.text ?? "");
      const pitch = pitchFor(sceneIn, line.character);
      const audio = await tts.synthesize(translated, lang, pitch);
      // Loudness match: one-shot linear gain to target integrated loudness.
      const before = measureLoudness(audio.samples, audio.sampleRate).integratedLufs;
      const gainDb = targetLufs - before;
      const gain = Math.pow(10, gainDb / 20);
      const samples = new Float32Array(audio.samples.length);
      let peak = 0;
      for (let i = 0; i < audio.samples.length; i++) { const v = audio.samples[i]! * gain; samples[i] = Math.max(-0.95, Math.min(0.95, v)); peak = Math.max(peak, Math.abs(samples[i]!)); }
      void peak;
      const gained: DecodedAudio = { samples, sampleRate: audio.sampleRate, channelCount: 1, duration: audio.samples.length / audio.sampleRate };
      const after = measureLoudness(gained.samples, gained.sampleRate).integratedLufs;
      loudDeltaSum += Math.abs(after - targetLufs);
      const alignment = new TranscriptAligner({ lang }).align(gained, translated);
      if (audio.truthPhonemes?.length) {
        lipMedianSum += onsetErrorStats(alignment.phonemes, audio.truthPhonemes).medianMs;
        lipCount++;
      }
      const mouth = coarticulate(alignment, { fps: scene.settings.fps });
      const start = cursor;
      const readDur = pack ? translated.length / pack.readingCps : audio.duration;
      const lineDur = Math.max(audio.duration, readDur);
      const end = start + lineDur;
      scene.tracks.push(discreteTrack(`${line.character}.mouth`, mouth.segments.map((s) => ({ t: s.start + start, v: s.viseme })) as never) as never);
      const jawKeys = mouth.continuous.times.filter((_, i) => i % 2 === 0).map((t, i) => ({ t: t + start, v: mouth.continuous.jaw[i * 2] ?? 0 }));
      if (jawKeys.length) scene.tracks.push(scalarTrack(`${line.character}.jaw`, jawKeys) as never);
      let audioPath: string | undefined;
      if (opts.audioDir) {
        await mkdir(opts.audioDir, { recursive: true });
        audioPath = join(opts.audioDir, `${lang}-${line.id}.wav`);
        await writeFile(audioPath, encodeWav(gained));
      }
      line.text = translated;
      line.start = start;
      line.end = end;
      if (audioPath) line.audio = audioPath;
      captions.push({ start, end, text: translated, cps: translated.length / Math.max(0.1, lineDur) });
      cursor = end + 0.3;
    }
    scene.duration = Math.max(scene.duration, cursor);
    const qaErrors = lintScene(scene).filter((i) => i.severity === "error").length;
    const result: LocaleResult = {
      lang,
      scene,
      qaErrors,
      lipMedianMs: lipCount ? Math.round((lipMedianSum / lipCount) * 10) / 10 : null,
      loudnessDeltaLu: Math.round(loudDeltaSum * 100) / 100,
      captions,
      advisories: culturalLint(scene, lang),
      duration: scene.duration,
    };
    if (opts.audioDir) {
      await mkdir(opts.audioDir, { recursive: true });
      await writeFile(join(opts.audioDir, `${lang}.scene.json`), JSON.stringify(scene, null, 2));
      await writeFile(join(opts.audioDir, `${lang}.srt`), toSrt(captions));
    }
    locales.push(result);
  }
  return { locales };
}
export type { Track };
