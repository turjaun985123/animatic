import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { decodeWav, decodeAudioBuffer, type DecodedAudio } from "./wav.js";
import type { AlignedWord } from "./aligners.js";
import type { TtsVisemeEvent } from "./aligners.js";

export interface TTSResult { audio: DecodedAudio; wordTimings?: AlignedWord[]; visemeEvents?: TtsVisemeEvent[] }
export interface TTSAdapter {
  name: string;
  synthesize(text: string, voice?: string): Promise<TTSResult>;
}
const execFileAsync = promisify(execFile);
function shellQuote(s: string): string { return `'${s.replace(/'/g, `'\\''`)}'`; }
/**
 * Local TTS via a CLI command template, e.g.
 *  piper:  "piper --model en_US-lessac-medium.onnx --output_file {out} --input_file {in}"
 *  espeak: "espeak-ng -w {out} {text}"
 *  macOS:  "say -o {out}.aiff {text} && ffmpeg -y -i {out}.aiff {out}"
 * {out} = temp wav path, {text} = shell-quoted text, {in} = temp text file.
 */
export class LocalCommandTTSAdapter implements TTSAdapter {
  name = "local-command-tts";
  constructor(private readonly commandTemplate: string) {
    if (!commandTemplate.includes("{out}")) throw new Error("LocalCommandTTSAdapter template must contain {out} (output WAV path)");
  }
  async synthesize(text: string, _voice?: string): Promise<TTSResult> {
    const dir = await mkdtemp(join(tmpdir(), "animatic-tts-"));
    const out = join(dir, "speech.wav");
    const inFile = join(dir, "text.txt");
    try {
      await writeFile(inFile, text, "utf8");
      const cmd = this.commandTemplate
        .replaceAll("{out}", shellQuote(out))
        .replaceAll("{text}", shellQuote(text))
        .replaceAll("{in}", shellQuote(inFile));
      await execFileAsync("sh", ["-c", cmd], { timeout: 120000 });
      const audio = decodeWav(await readFile(out));
      return { audio };
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
}
/**
 * HTTP TTS adapter template. POSTs JSON {text, voice} to `url`.
 * Accepts either raw WAV audio bytes, or JSON {audioBase64, words?, visemes?}.
 * The engine never requires this adapter — plain WAV works everywhere.
 */
export class HttpTTSAdapter implements TTSAdapter {
  name = "http-tts";
  constructor(private readonly opts: { url: string; headers?: Record<string, string>; fetchFn?: typeof fetch }) {}
  async synthesize(text: string, voice?: string): Promise<TTSResult> {
    const fetchFn = this.opts.fetchFn ?? fetch;
    const res = await fetchFn(this.opts.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(this.opts.headers ?? {}) },
      body: JSON.stringify({ text, voice: voice ?? null }),
    });
    if (!res.ok) throw new Error(`HTTP TTS failed: ${res.status} ${res.statusText}`);
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const data = await res.json() as { audioBase64?: string; audio?: string; words?: AlignedWord[]; visemes?: TtsVisemeEvent[] };
      const b64 = data.audioBase64 ?? data.audio;
      if (!b64) throw new Error("HTTP TTS JSON response missing audioBase64");
      return { audio: decodeWav(Buffer.from(b64, "base64")), wordTimings: data.words, visemeEvents: data.visemes };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    try { return { audio: decodeWav(buf) }; }
    catch { throw new Error("HTTP TTS returned non-WAV audio; convert server-side to WAV or return audioBase64 JSON"); }
  }
}
export function createLocalTTS(command: string): LocalCommandTTSAdapter { return new LocalCommandTTSAdapter(command); }

export interface ElevenLabsOptions {
  voiceId: string;
  apiKey?: string;
  modelId?: string;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  outputFormat?: string;
  fetchFn?: typeof fetch;
  languageCode?: string;
}
/**
 * ElevenLabs TTS adapter (multilingual v2 by default — supports Bengali).
 * API key comes from options or ELEVENLABS_API_KEY env (never hardcode keys).
 * Returns decoded mono audio ready for the lip-sync pipeline; word/viseme
 * events are not provided by ElevenLabs, so alignment uses the transcript.
 */
export class ElevenLabsTTSAdapter implements TTSAdapter {
  name = "elevenlabs";
  constructor(private readonly opts: ElevenLabsOptions) {
    if (!opts.voiceId) throw new Error("ElevenLabsTTSAdapter requires a voiceId (see voices.json / ELEVENLABS_VOICE_* env)");
  }
  apiKey(): string {
    const key = this.opts.apiKey ?? process.env["ELEVENLABS_API_KEY"];
    if (!key) throw new Error("ElevenLabs API key missing: set ELEVENLABS_API_KEY env (or pass apiKey). The engine falls back to local formant synth when no key is configured.");
    return key;
  }
  async synthesize(text: string, voice?: string): Promise<TTSResult> {
    const voiceId = voice ?? this.opts.voiceId;
    const fetchFn = this.opts.fetchFn ?? fetch;
    const format = this.opts.outputFormat ?? "mp3_44100_128";
    const res = await fetchFn(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(format)}`, {
      method: "POST",
      headers: { "xi-api-key": this.apiKey(), "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: this.opts.modelId ?? "eleven_multilingual_v2",
        ...(this.opts.languageCode ? { language_code: this.opts.languageCode } : {}),
        voice_settings: {
          stability: this.opts.stability ?? 0.55,
          similarity_boost: this.opts.similarityBoost ?? 0.75,
          style: this.opts.style ?? 0.0,
          use_speaker_boost: true,
        },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`ElevenLabs TTS failed (${res.status} ${res.statusText}): ${detail.slice(0, 300)}. Check ELEVENLABS_API_KEY and voiceId "${voiceId}".`);
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const ext = format.startsWith("mp3") ? "mp3" : format.startsWith("pcm") ? "pcm" : "bin";
    const audio = ext === "pcm" ? await decodePcm16(bytes, 44100) : await decodeAudioBuffer(bytes, ext);
    return { audio };
  }
}
async function decodePcm16(bytes: Buffer, sampleRate: number): Promise<DecodedAudio> {
  const frames = Math.floor(bytes.length / 2);
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) samples[i] = bytes.readInt16LE(i * 2) / 32768;
  return { samples, sampleRate, channelCount: 1, duration: frames / sampleRate };
}
export function elevenLabsVoiceId(envName: string, fallback = ""): string {
  return process.env[envName] ?? fallback;
}
