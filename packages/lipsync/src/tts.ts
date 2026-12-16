import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { decodeWav, type DecodedAudio } from "./wav.js";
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
