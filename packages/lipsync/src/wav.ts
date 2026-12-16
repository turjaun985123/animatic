import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export interface DecodedAudio { samples: Float32Array; sampleRate: number; channelCount: number; duration: number }
function readAscii(buf: Buffer, off: number, len: number): string { return buf.toString("ascii", off, off + len); }
export function decodeWav(input: Buffer): DecodedAudio {
  if (input.length < 44 || readAscii(input, 0, 4) !== "RIFF" || readAscii(input, 8, 4) !== "WAVE") throw new Error("Not a WAV file (missing RIFF/WAVE header)");
  let fmt: { format: number; channels: number; sampleRate: number; bitsPerSample: number } | null = null;
  let dataOff = -1, dataLen = 0;
  let off = 12;
  while (off + 8 <= input.length) {
    const id = readAscii(input, off, 4);
    const size = input.readUInt32LE(off + 4);
    if (id === "fmt ") {
      fmt = { format: input.readUInt16LE(off + 8), channels: input.readUInt16LE(off + 10), sampleRate: input.readUInt32LE(off + 12), bitsPerSample: input.readUInt16LE(off + 22) };
    } else if (id === "data") { dataOff = off + 8; dataLen = Math.min(size, input.length - dataOff); break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt || dataOff < 0) throw new Error("WAV missing fmt/data chunks");
  const { format, channels, sampleRate, bitsPerSample } = fmt;
  if (!(sampleRate > 0) || channels < 1) throw new Error(`Invalid WAV header sr=${sampleRate} ch=${channels}`);
  const bytesPerSample = bitsPerSample / 8;
  const frameBytes = bytesPerSample * channels;
  const frames = Math.floor(dataLen / frameBytes);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const p = dataOff + i * frameBytes + c * bytesPerSample;
      let v = 0;
      if (format === 3) { // IEEE float
        v = bitsPerSample === 64 ? input.readDoubleLE(p) : input.readFloatLE(p);
      } else if (format === 1) {
        if (bitsPerSample === 16) v = input.readInt16LE(p) / 32768;
        else if (bitsPerSample === 24) { const raw = input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16); v = ((raw & 0x800000) ? raw - 0x1000000 : raw) / 8388608; }
        else if (bitsPerSample === 32) v = input.readInt32LE(p) / 2147483648;
        else if (bitsPerSample === 8) v = (input[p]! - 128) / 128;
        else throw new Error(`Unsupported WAV bitsPerSample=${bitsPerSample}`);
      } else throw new Error(`Unsupported WAV format=${format} (only PCM int/float)`);
      sum += v;
    }
    mono[i] = sum / channels;
  }
  return { samples: mono, sampleRate, channelCount: channels, duration: mono.length / sampleRate };
}
export function encodeWav(audio: { samples: Float32Array; sampleRate: number }, bits: 16 | 32 = 16): Buffer {
  const { samples, sampleRate } = audio;
  const bytesPerSample = bits / 8;
  const dataSize = samples.length * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + dataSize, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(bits === 32 ? 3 : 1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buf.writeUInt16LE(bytesPerSample, 32); buf.writeUInt16LE(bits, 34);
  buf.write("data", 36); buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]!));
    if (bits === 16) buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
    else buf.writeFloatLE(v, 44 + i * 4);
  }
  return buf;
}
export function resample(samples: Float32Array, fromSr: number, toSr: number): Float32Array {
  if (fromSr === toSr) return new Float32Array(samples);
  const outLen = Math.max(1, Math.round((samples.length * toSr) / fromSr));
  const out = new Float32Array(outLen);
  const ratio = fromSr / toSr;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos), i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = samples[i0]! * (1 - frac) + samples[i1]! * frac;
  }
  return out;
}
export function monoMix(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const len = Math.max(...channels.map((c) => c.length));
  const out = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < ch.length; i++) out[i] = out[i]! + ch[i]!;
  for (let i = 0; i < len; i++) out[i] = out[i]! / channels.length;
  return out;
}
const execFileAsync = promisify(execFile);
/** Decode any audio file: WAV natively, everything else (mp3/ogg/m4a…) via ffmpeg fallback. */
export async function decodeAudioFile(path: string): Promise<DecodedAudio> {
  const buf = await readFile(path);
  try { return decodeWav(buf); } catch { /* fall through to ffmpeg */ }
  const dir = await mkdtemp(join(tmpdir(), "animatic-audio-"));
  const outWav = join(dir, "decoded.wav");
  try {
    await writeFile(join(dir, "input.bin"), buf);
    await execFileAsync("ffmpeg", ["-v", "error", "-y", "-i", path, "-ac", "1", "-ar", "22050", outWav]);
    return decodeWav(await readFile(outWav));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
export async function writeWavFile(path: string, audio: { samples: Float32Array; sampleRate: number }): Promise<void> {
  await writeFile(path, encodeWav(audio));
}
/** Decode an in-memory audio buffer (mp3/ogg/m4a/wav) via WAV fast-path or ffmpeg. */
export async function decodeAudioBuffer(bytes: Buffer, extension = "bin"): Promise<DecodedAudio> {
  try { return decodeWav(bytes); } catch { /* ffmpeg fallback below */ }
  const dir = await mkdtemp(join(tmpdir(), "animatic-decode-"));
  const inPath = join(dir, `input.${extension.replace(/^\./, "")}`);
  const outWav = join(dir, "decoded.wav");
  try {
    await writeFile(inPath, bytes);
    await execFileAsync("ffmpeg", ["-v", "error", "-y", "-i", inPath, "-ac", "1", "-ar", "22050", outWav]);
    return decodeWav(await readFile(outWav));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
