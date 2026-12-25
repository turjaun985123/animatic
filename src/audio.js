/** Voice files: decode with ffmpeg and turn loudness into mouth movement. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

const run = promisify(execFile);
export const RATE = 100; // mouth samples per second
const TYPES = [".wav", ".mp3", ".m4a", ".ogg"];

/** Agents name files; only audio inside the folder chosen by the host can be read. */
export async function resolveAudio(name, audioDir) {
  if (!audioDir) throw new Error(`"${name}": pass { audioDir } to use audio files`);
  if (!TYPES.includes(extname(name).toLowerCase())) throw new Error(`"${name}": audio must be ${TYPES.join(", ")}`);
  const root = await realpath(audioDir);
  const file = await realpath(resolve(root, name)).catch(() => { throw new Error(`audio file not found: ${name}`); });
  if (!file.startsWith(root + sep)) throw new Error(`"${name}" is outside the audio folder`);
  return file;
}
/** Mouth openness (0..0.8) at RATE, relative to the loudest part of this clip. */
export function envelope(samples, sampleRate) {
  const step = Math.floor(sampleRate / RATE), loud = [];
  for (let i = 0; i < samples.length; i += step) {
    let sum = 0, count = 0;
    for (let k = i; k < Math.min(i + step, samples.length); k++, count++) sum += samples[k] * samples[k];
    loud.push(Math.sqrt(sum / count));
  }
  const peak = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.95)] || 1;
  let prev = 0;
  return loud.map((v) => {
    const target = Math.min(1, Math.max(0, v / peak - 0.08) / 0.92) * 0.8;
    prev += (target - prev) * (target > prev ? 0.6 : 0.3); // open quickly, close softly
    return prev;
  });
}
export async function loadEnvelope(file) {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-protocol_whitelist", "file,pipe", "-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  const samples = Array.from({ length: Math.floor(stdout.length / 2) }, (_, i) => stdout.readInt16LE(i * 2) / 32768);
  return { values: envelope(samples, 16000), seconds: samples.length / 16000 };
}
