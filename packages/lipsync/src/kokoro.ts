/**
 * Kokoro (kokoro-onnx) local voice engine link.
 *
 * Animatic's neural-voice path: text -> kokoro-onnx subprocess (the Python
 * bridge in ./kokoro_tts.py) -> WAV -> the existing lip-sync-from-audio
 * pipeline. The engine is the user's local install (default:
 * ~/.faceless-shorts/venv python + ~/.faceless-shorts/kokoro model/voices);
 * everything is overridable via ANIMATIC_KOKORO_PYTHON / _MODEL / _VOICES /
 * _BRIDGE / _VOICE. No network or API key is involved.
 *
 * Language policy is honest about coverage: Kokoro v1.0 ships en-us, en-gb,
 * es, fr, hi, it, ja, pt, zh voices — there is NO Bengali voice, so Bangla
 * text always falls back to the formant synth (which has real Bangla G2P
 * packs) unless a caller forces an explicit supported language.
 */
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LocalCommandTTSAdapter } from "./tts.js";

export const KOKORO_DEFAULT_VOICE_BY_LANG: Record<string, string> = {
  "en-us": "af_heart",
  "en-gb": "bf_emma",
  es: "ef_dora",
  fr: "ff_siwis",
  hi: "hf_alpha",
  it: "if_sara",
  ja: "jf_alpha",
  pt: "pf_dora",
  zh: "zf_xiaobei",
};
export const KOKORO_SUPPORTED_LANGS = Object.keys(KOKORO_DEFAULT_VOICE_BY_LANG);

export type KokoroLangDetection =
  | { ok: true; lang: string }
  | { ok: false; lang: string | null; reason: string };

const BENGALI_RE = /[\u0980-\u09FF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const KANA_RE = /[\u3040-\u30FF]/;
const HAN_RE = /[\u4E00-\u9FFF]/;

/** Normalize common language aliases to Kokoro lang codes; null when unsupported. */
export function normalizeKokoroLang(lang: string): string | null {
  const l = lang.trim().toLowerCase().replace("_", "-");
  if (l === "en" || l === "en-us" || l === "english") return "en-us";
  if (l === "en-gb" || l === "british") return "en-gb";
  if (KOKORO_SUPPORTED_LANGS.includes(l)) return l;
  return null;
}

/**
 * Pick a Kokoro language for text. Explicit `lang` wins (aliases normalized);
 * otherwise the script decides. Bengali script is unsupported (no bn voice)
 * and returns a typed failure so callers can fall back to the formant synth.
 */
export function detectKokoroLang(text: string, explicitLang?: string): KokoroLangDetection {
  if (explicitLang) {
    const lang = normalizeKokoroLang(explicitLang);
    if (lang) return { ok: true, lang };
    return {
      ok: false,
      lang: explicitLang,
      reason: `Kokoro has no voice for language "${explicitLang}" (supported: ${KOKORO_SUPPORTED_LANGS.join(", ")}); Bengali dialogue uses the formant synth.`,
    };
  }
  if (BENGALI_RE.test(text)) {
    return { ok: false, lang: "bn", reason: "Kokoro v1.0 has no Bengali voice; Bangla text falls back to the formant synth (Bangla G2P packs)." };
  }
  if (DEVANAGARI_RE.test(text)) return { ok: true, lang: "hi" };
  if (KANA_RE.test(text)) return { ok: true, lang: "ja" };
  if (HAN_RE.test(text)) return { ok: true, lang: "zh" };
  return { ok: true, lang: "en-us" };
}

export function defaultKokoroVoice(lang: string): string {
  return KOKORO_DEFAULT_VOICE_BY_LANG[lang] ?? "af_heart";
}

export interface KokoroPaths { python: string; model: string; voices: string; bridge: string }

function defaultBridgePath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "kokoro_tts.py");
}

export function kokoroPaths(env: NodeJS.ProcessEnv = process.env): KokoroPaths {
  const home = homedir();
  return {
    python: env["ANIMATIC_KOKORO_PYTHON"] ?? join(home, ".faceless-shorts", "venv", "bin", "python"),
    model: env["ANIMATIC_KOKORO_MODEL"] ?? join(home, ".faceless-shorts", "kokoro", "kokoro-v1.0.onnx"),
    voices: env["ANIMATIC_KOKORO_VOICES"] ?? join(home, ".faceless-shorts", "kokoro", "voices-v1.0.bin"),
    bridge: env["ANIMATIC_KOKORO_BRIDGE"] ?? defaultBridgePath(),
  };
}

export interface KokoroAvailability { available: boolean; paths: KokoroPaths; reason?: string }

export function kokoroAvailable(env: NodeJS.ProcessEnv = process.env): KokoroAvailability {
  const paths = kokoroPaths(env);
  const missing: string[] = [];
  if (!existsSync(paths.python)) missing.push(`python (${paths.python})`);
  if (!existsSync(paths.model)) missing.push(`model (${paths.model})`);
  if (!existsSync(paths.voices)) missing.push(`voices (${paths.voices})`);
  if (!existsSync(paths.bridge)) missing.push(`bridge (${paths.bridge})`);
  if (missing.length) {
    return {
      available: false,
      paths,
      reason: `Kokoro install not found — missing ${missing.join(", ")}. Install kokoro-onnx in a venv and download kokoro-v1.0.onnx + voices-v1.0.bin, or set ANIMATIC_KOKORO_PYTHON/_MODEL/_VOICES.`,
    };
  }
  return { available: true, paths };
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Kokoro TTS through the shared LocalCommandTTSAdapter: spawns the python
 * bridge with a pinned voice/lang/speed. Spawn or model errors surface as
 * the adapter's exec error (callers wrap them as structured tool errors).
 */
export class KokoroTTSAdapter extends LocalCommandTTSAdapter {
  override name = "kokoro-onnx";
  constructor(opts: { voice?: string; lang?: string; speed?: number; env?: NodeJS.ProcessEnv } = {}) {
    const paths = kokoroPaths(opts.env);
    const voice = opts.voice ?? "af_heart";
    const lang = opts.lang ?? "en-us";
    const speed = opts.speed ?? 1;
    const template = [
      shellQuote(paths.python),
      shellQuote(paths.bridge),
      "--in {in}",
      "--out {out}",
      `--voice ${shellQuote(voice)}`,
      `--lang ${shellQuote(lang)}`,
      `--speed ${speed}`,
      `--model ${shellQuote(paths.model)}`,
      `--voices ${shellQuote(paths.voices)}`,
    ].join(" ");
    super(template);
    this.voice = voice;
    this.lang = lang;
  }
  readonly voice: string;
  readonly lang: string;
}

export function createKokoroAdapter(opts: { voice?: string; lang?: string; speed?: number; env?: NodeJS.ProcessEnv } = {}): KokoroTTSAdapter {
  return new KokoroTTSAdapter(opts);
}

/** Content-addressed cache key for a synthesized line (text+voice+lang+speed). */
export function kokoroCacheKey(text: string, voice: string, lang: string, speed: number): string {
  return createHash("sha256").update(`${voice}|${lang}|${speed}|${text}`).digest("hex").slice(0, 24);
}
