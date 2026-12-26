/** Text-to-speech. A provider is async ({ text, lang, voice, file }) that writes a WAV to `file`. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { access, mkdir } from "node:fs/promises";
import { join } from "node:path";

const run = promisify(execFile);
export const languageOf = (text) => (/[\u0980-\u09ff]/.test(text) ? "bn" : "en");

/** Offline voices from espeak-ng (must be installed). Robotic, but free and it speaks Bangla. */
export function espeakProvider({ speed = 150 } = {}) {
  return async ({ text, lang, voice, file }) => {
    const name = /^[a-z0-9+_-]+$/i.test(voice ?? "") ? voice : lang;
    try {
      await run("espeak-ng", ["-v", name, "-s", String(speed), "-w", file, "--", text]);
    } catch (error) {
      throw new Error(`espeak-ng failed (is it installed?): ${error.message}`);
    }
  };
}
/** Speak one line into audioDir, reusing an earlier recording of the same request. Returns the file name. */
export async function speak(provider, { text, voice }, audioDir) {
  if (!audioDir) throw new Error("text-to-speech needs { audioDir } to write into");
  const lang = languageOf(text);
  const name = `tts-${createHash("sha256").update(JSON.stringify([lang, voice ?? "", text])).digest("hex").slice(0, 16)}.wav`;
  const file = join(audioDir, name);
  await mkdir(audioDir, { recursive: true });
  try { await access(file); } catch { await provider({ text, lang, voice, file }); }
  return name;
}
