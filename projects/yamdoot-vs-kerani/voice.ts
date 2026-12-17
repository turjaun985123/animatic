import { mkdir, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const voicesDir = join(dirname(fileURLToPath(import.meta.url)), "out", "voices");
import { hashSeed } from "@animatic/core";
import { formantSynthesize, ElevenLabsTTSAdapter, decodeAudioFile, writeWavFile, type DecodedAudio } from "@animatic/lipsync";

export interface ScriptLineLike { text?: string }
export interface VoicesConfigLike { modelId: string; outputFormat: string; languageCode: string; characters: Record<string, { voiceId: string; stability?: number; similarityBoost?: number; style?: number; env?: string }> }
async function exists(p: string): Promise<boolean> { try { await access(p); return true; } catch { return false; } }
export async function getLineAudio(line: ScriptLineLike, who: string, script: { characters: Record<string, { pitch: number }> }, voices: VoicesConfigLike, useEleven: boolean, synthUnit: number): Promise<{ audio: DecodedAudio; source: string; file: string }> {
  const text = line.text!;
  const cacheKey = useEleven ? `el-${who}` : `synth2-${who}-${synthUnit.toFixed(3)}`; // synth2 = Klatt parallel formant synth (v2 cache)
  const cacheFile = join(voicesDir, `${cacheKey}-${hashSeed(text).toString(36)}.wav`);
  if (await exists(cacheFile)) return { audio: await decodeAudioFile(cacheFile), source: "cache", file: cacheFile };
  await mkdir(voicesDir, { recursive: true });
  if (useEleven) {
    const cfg = voices.characters[who] ?? voices.characters["yamdoot"]!;
    const voiceId = (cfg.env ? process.env[cfg.env] : undefined) ?? cfg.voiceId;
    if (!voiceId) throw new Error(`ElevenLabs voiceId missing for "${who}" — set it in voices.json or ${cfg.env ?? "env"} (see README).`);
    const adapter = new ElevenLabsTTSAdapter({
      voiceId, modelId: voices.modelId, outputFormat: voices.outputFormat,
      stability: cfg.stability, similarityBoost: cfg.similarityBoost, style: cfg.style,
      languageCode: voices.languageCode,
    });
    const { audio } = await adapter.synthesize(text);
    await writeWavFile(cacheFile, audio);
    return { audio, source: "elevenlabs", file: cacheFile };
  }
  const pitch = script.characters[who]?.pitch ?? 115;
  const synth = formantSynthesize(text, { seed: hashSeed(`${who}:${text}`), basePitch: pitch, secondsPerUnit: synthUnit });
  await writeWavFile(cacheFile, synth.audio);
  return { audio: synth.audio, source: "synth", file: cacheFile };
}

