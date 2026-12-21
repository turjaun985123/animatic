/**
 * Voice adapter registry (v4 P5): every text-to-speech backend Animatic can
 * drive, with honest availability detection. `add_dialogue` resolves its
 * `engine` through this registry; `list_voices` exposes it to agents.
 * Availability checks read env presence only — secret values are never
 * printed or returned.
 *
 * Adapters:
 *  - formant: built-in DSP formant synth (12 G2P packs incl. Bangla), always
 *    available offline.
 *  - kokoro: local kokoro-onnx engine (see kokoro.ts); en/hi/es/fr/it/ja/pt/zh.
 *  - local-command: ANIMATIC_TTS_COMMAND template ({out}/{in}/{text}), e.g. piper.
 *  - http: ANIMATIC_TTS_URL endpoint returning WAV or JSON audioBase64.
 *  - elevenlabs: ELEVENLABS_API_KEY + a voice id (supports Bengali via
 *    eleven_v3, but is a paid cloud service — never used by `auto`).
 */
import { formantSynthesize } from "./synth.js";
import { LANG_PACKS } from "./langpacks.js";
import {
  HttpTTSAdapter, LocalCommandTTSAdapter, ElevenLabsTTSAdapter,
  type TTSAdapter,
} from "./tts.js";
import { createKokoroAdapter, kokoroAvailable, KOKORO_SUPPORTED_LANGS } from "./kokoro.js";

export const VOICE_ADAPTER_NAMES = ["formant", "kokoro", "local-command", "http", "elevenlabs"] as const;
export type VoiceAdapterName = (typeof VOICE_ADAPTER_NAMES)[number];

/** Voice ids shipped in kokoro voices-v1.0.bin (54), as reported by kokoro-onnx `get_voices()`. */
export const KOKORO_VOICE_NAMES: string[] = [
  "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
  "ef_dora", "em_alex", "em_santa", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi",
  "if_sara", "im_nicola", "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo",
  "pf_dora", "pm_alex", "pm_santa", "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi",
  "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang",
];

/** Built-in formant synth behind the shared TTSAdapter interface. */
export class FormantTTSAdapter implements TTSAdapter {
  name = "formant";
  async synthesize(text: string): Promise<{ audio: ReturnType<typeof formantSynthesize>["audio"] }> {
    return { audio: formantSynthesize(text).audio };
  }
}

export interface VoiceAdapterInfo {
  name: VoiceAdapterName;
  kind: "built-in" | "local-engine" | "local-command" | "http";
  available: boolean;
  langs: string[];
  voices: string[];
  detail: string;
}

export function listVoiceAdapters(env: NodeJS.ProcessEnv = process.env): VoiceAdapterInfo[] {
  const kokoro = kokoroAvailable(env);
  return [
    {
      name: "formant",
      kind: "built-in",
      available: true,
      langs: LANG_PACKS.map((p) => p.id),
      voices: [],
      detail: "Built-in DSP formant synth (offline, deterministic seed). Covers Bangla via G2P packs.",
    },
    {
      name: "kokoro",
      kind: "local-engine",
      available: kokoro.available,
      langs: [...KOKORO_SUPPORTED_LANGS],
      voices: [...KOKORO_VOICE_NAMES],
      detail: kokoro.available
        ? `Local kokoro-onnx install found (${kokoro.paths.model}).`
        : (kokoro.reason ?? "Kokoro install not found."),
    },
    {
      name: "local-command",
      kind: "local-command",
      available: Boolean(env["ANIMATIC_TTS_COMMAND"]?.trim()),
      langs: ["depends on command"],
      voices: [],
      detail: env["ANIMATIC_TTS_COMMAND"]
        ? "ANIMATIC_TTS_COMMAND is set."
        : "Set ANIMATIC_TTS_COMMAND to a CLI template with {out}/{in}, e.g. piper or espeak-ng.",
    },
    {
      name: "http",
      kind: "http",
      available: Boolean(env["ANIMATIC_TTS_URL"]?.trim()),
      langs: ["depends on endpoint"],
      voices: [],
      detail: env["ANIMATIC_TTS_URL"]
        ? "ANIMATIC_TTS_URL is set."
        : "Set ANIMATIC_TTS_URL to an http(s) TTS endpoint returning WAV or JSON {audioBase64}.",
    },
    {
      name: "elevenlabs",
      kind: "http",
      available: Boolean(env["ELEVENLABS_API_KEY"]?.trim()),
      langs: ["multi (eleven_v3 incl. bn)"],
      voices: [],
      detail: env["ELEVENLABS_API_KEY"]
        ? "ELEVENLABS_API_KEY is set (value never shown). Needs a voice id via add_dialogue voice or ANIMATIC_ELEVENLABS_VOICE_ID."
        : "Set ELEVENLABS_API_KEY (+ voice id) to use the ElevenLabs cloud adapter. Paid service; never selected by auto.",
    },
  ];
}

export interface VoiceAdapterOptions {
  voice?: string;
  lang?: string;
  speed?: number;
  seed?: number | string;
  env?: NodeJS.ProcessEnv;
}

/**
 * Build an adapter by name, or null when it is not available in `env`.
 * Throws on unknown adapter names (programmer/planner error, not availability).
 */
export function getVoiceAdapter(name: string, opts: VoiceAdapterOptions = {}): TTSAdapter | null {
  const env = opts.env ?? process.env;
  switch (name) {
    case "formant":
      return new FormantTTSAdapter();
    case "kokoro": {
      if (!kokoroAvailable(env).available) return null;
      return createKokoroAdapter({
        voice: opts.voice ?? env["ANIMATIC_KOKORO_VOICE"],
        lang: opts.lang,
        speed: opts.speed,
        env,
      });
    }
    case "local-command": {
      const cmd = env["ANIMATIC_TTS_COMMAND"]?.trim();
      return cmd ? new LocalCommandTTSAdapter(cmd) : null;
    }
    case "http": {
      const url = env["ANIMATIC_TTS_URL"]?.trim();
      return url ? new HttpTTSAdapter({ url }) : null;
    }
    case "elevenlabs": {
      const voiceId = opts.voice ?? env["ANIMATIC_ELEVENLABS_VOICE_ID"] ?? "";
      if (!voiceId || !env["ELEVENLABS_API_KEY"]?.trim()) return null;
      return new ElevenLabsTTSAdapter({ voiceId, apiKey: env["ELEVENLABS_API_KEY"] });
    }
    default:
      throw new Error(`Unknown voice adapter "${name}". Available: ${VOICE_ADAPTER_NAMES.join(", ")}`);
  }
}
