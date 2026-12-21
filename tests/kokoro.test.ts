import { describe, it, expect, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createKokoroAdapter, detectKokoroLang, normalizeKokoroLang, defaultKokoroVoice,
  kokoroAvailable, kokoroCacheKey, kokoroPaths, KOKORO_SUPPORTED_LANGS,
  listVoiceAdapters, getVoiceAdapter, KOKORO_VOICE_NAMES,
  formantSynthesize, encodeWav,
} from "@animatic/lipsync";
import { createFullExecutor } from "@animatic/agent";

const ENV_KEYS = ["ANIMATIC_KOKORO_PYTHON", "ANIMATIC_KOKORO_MODEL", "ANIMATIC_KOKORO_VOICES", "ANIMATIC_KOKORO_VOICE", "ANIMATIC_VOICE", "ANIMATIC_TTS_COMMAND", "ANIMATIC_TTS_URL", "ELEVENLABS_API_KEY", "ANIMATIC_ELEVENLABS_VOICE_ID"] as const;
const savedEnv = new Map<string, string | undefined>();
afterEach(() => {
  for (const k of ENV_KEYS) {
    const v = savedEnv.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  savedEnv.clear();
});
function setEnv(k: string, v: string) {
  if (!savedEnv.has(k)) savedEnv.set(k, process.env[k]);
  process.env[k] = v;
}

describe("kokoro language policy", () => {
  it("detects languages from script; Bengali is unsupported (no bn voice)", () => {
    expect(detectKokoroLang("Hello world, welcome to the show.")).toEqual({ ok: true, lang: "en-us" });
    expect(detectKokoroLang("नमस्ते दुनिया")).toEqual({ ok: true, lang: "hi" });
    expect(detectKokoroLang("こんにちは世界")).toEqual({ ok: true, lang: "ja" });
    const bn = detectKokoroLang("আমি ভালো আছি, তুমি কেমন আছো?");
    expect(bn.ok).toBe(false);
    if (!bn.ok) {
      expect(bn.lang).toBe("bn");
      expect(bn.reason).toContain("no Bengali voice");
    }
  });
  it("explicit lang wins and aliases normalize; bn/en variants handled", () => {
    expect(normalizeKokoroLang("en")).toBe("en-us");
    expect(normalizeKokoroLang("EN_GB")).toBe("en-gb");
    expect(normalizeKokoroLang("bn")).toBeNull();
    expect(detectKokoroLang("Hello there.", "hi")).toEqual({ ok: true, lang: "hi" });
    expect(detectKokoroLang("Hello there.", "bn").ok).toBe(false);
    for (const lang of KOKORO_SUPPORTED_LANGS) expect(defaultKokoroVoice(lang).length).toBeGreaterThan(2);
  });
  it("availability reports missing pieces with an actionable reason", () => {
    const avail = kokoroAvailable({ ANIMATIC_KOKORO_MODEL: "/nonexistent/kokoro.onnx" } as NodeJS.ProcessEnv);
    expect(avail.available).toBe(false);
    expect(avail.reason).toContain("ANIMATIC_KOKORO_PYTHON/_MODEL/_VOICES");
    const paths = kokoroPaths({} as NodeJS.ProcessEnv);
    expect(paths.bridge.endsWith("kokoro_tts.py")).toBe(true);
    expect(existsSync(paths.bridge)).toBe(true);
  });
  it("adapter builds a bridge command with pinned voice/lang/speed; cache key is content-based", () => {
    const adapter = createKokoroAdapter({ voice: "am_adam", lang: "en-us", speed: 1.1 });
    expect(adapter.name).toBe("kokoro-onnx");
    expect(adapter.voice).toBe("am_adam");
    const template = (adapter as unknown as { commandTemplate: string }).commandTemplate;
    expect(template).toContain("kokoro_tts.py");
    expect(template).toContain("--voice 'am_adam'");
    expect(template).toContain("--lang 'en-us'");
    expect(template).toContain("--speed 1.1");
    expect(kokoroCacheKey("Hello", "af_heart", "en-us", 1)).toBe(kokoroCacheKey("Hello", "af_heart", "en-us", 1));
    expect(kokoroCacheKey("Hello", "af_heart", "en-us", 1)).not.toBe(kokoroCacheKey("Hello!", "af_heart", "en-us", 1));
  });
});

describe("voice adapter registry (P5)", () => {
  it("lists all five adapters with honest availability from env alone", () => {
    const empty = listVoiceAdapters({} as NodeJS.ProcessEnv);
    expect(empty.map((a) => a.name)).toEqual(["formant", "kokoro", "local-command", "http", "elevenlabs"]);
    const byName = Object.fromEntries(empty.map((a) => [a.name, a]));
    expect(byName["formant"]!.available).toBe(true);
    expect(byName["formant"]!.langs).toContain("bn");
    expect(byName["kokoro"]!.voices).toHaveLength(54);
    expect(KOKORO_VOICE_NAMES).toContain("af_heart");
    expect(byName["local-command"]!.available).toBe(false);
    expect(byName["http"]!.available).toBe(false);
    expect(byName["elevenlabs"]!.available).toBe(false);
    const withKeys = listVoiceAdapters({
      ANIMATIC_TTS_COMMAND: "piper --model x --output_file {out} --input_file {in}",
      ANIMATIC_TTS_URL: "https://example.invalid/tts",
      ELEVENLABS_API_KEY: "test-key-not-real",
    } as NodeJS.ProcessEnv);
    const byName2 = Object.fromEntries(withKeys.map((a) => [a.name, a]));
    expect(byName2["local-command"]!.available).toBe(true);
    expect(byName2["http"]!.available).toBe(true);
    expect(byName2["elevenlabs"]!.available).toBe(true);
    // Secret values never leak into adapter info.
    expect(JSON.stringify(withKeys)).not.toContain("test-key-not-real");
  });
  it("getVoiceAdapter builds adapters or null when unavailable; unknown names throw", () => {
    expect(getVoiceAdapter("formant", { env: {} as NodeJS.ProcessEnv })).not.toBeNull();
    expect(getVoiceAdapter("local-command", { env: {} as NodeJS.ProcessEnv })).toBeNull();
    expect(getVoiceAdapter("elevenlabs", { env: { ELEVENLABS_API_KEY: "k" } as NodeJS.ProcessEnv })).toBeNull(); // no voice id
    expect(getVoiceAdapter("elevenlabs", { env: { ELEVENLABS_API_KEY: "k", ANIMATIC_ELEVENLABS_VOICE_ID: "v1" } as NodeJS.ProcessEnv })?.name).toBe("elevenlabs");
    expect(() => getVoiceAdapter("carrier-pigeon")).toThrow(/Unknown voice adapter/);
  });
  it("list_voices tool returns the registry and validates engine", async () => {
    const { exec } = await (async () => {
      const workDir = await mkdtemp(join(tmpdir(), "animatic-voices-tool-"));
      return { exec: createFullExecutor(workDir), workDir };
    })();
    const res = await exec.execute("list_voices", {});
    expect(res.ok).toBe(true);
    if (res.ok) {
      const r = res.result as { adapters: Array<{ name: string; available: boolean }>; recommended: string };
      expect(r.adapters.map((a) => a.name)).toContain("formant");
      expect(r.adapters.find((a) => a.name === "formant")!.available).toBe(true);
      expect(r.recommended).toBe(kokoroAvailable().available ? "kokoro" : "formant");
    }
    const filtered = await exec.execute("list_voices", { engine: "kokoro" });
    expect(filtered.ok).toBe(true);
    if (filtered.ok) expect((filtered.result as { adapters: unknown[] }).adapters).toHaveLength(1);
    const bad = await exec.execute("list_voices", { engine: "carrier-pigeon" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("VALIDATION");
  });
  it("add_dialogue engine=local-command: unavailable structured error, then works via ANIMATIC_TTS_COMMAND", async () => {
    const { exec, workDir } = await (async () => {
      const wd = await mkdtemp(join(tmpdir(), "animatic-voices-lc-"));
      const e = createFullExecutor(wd);
      expect((await e.execute("create_project", { name: "lc", width: 640, height: 360, fps: 30 })).ok).toBe(true);
      expect((await e.execute("add_character", { id: "mia", kind: "humanoid", x: 320, y: 320, height: 170 })).ok).toBe(true);
      return { exec: e, workDir: wd };
    })();
    const missing = await exec.execute("add_dialogue", { character: "mia", text: "Hello from a piper voice.", engine: "local-command" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("VOICE_ADAPTER_UNAVAILABLE");
    // Fake local engine: copy a pre-rendered formant wav to {out}.
    const { writeFile } = await import("node:fs/promises");
    const srcWav = join(workDir, "fake-voice.wav");
    await writeFile(srcWav, encodeWav(formantSynthesize("Hello from a piper voice.").audio));
    setEnv("ANIMATIC_TTS_COMMAND", `cp '${srcWav.replace(/'/g, "'\\''")}' {out}`);
    const res = await exec.execute("add_dialogue", { character: "mia", text: "Hello from a piper voice.", engine: "local-command" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const r = res.result as { engine: string; audio: string };
      expect(r.engine).toBe("local-command");
      expect(existsSync(join(workDir, r.audio))).toBe(true);
    }
  });
});

describe("kokoro synthesis (real engine, skipped when not installed)", () => {
  const available = kokoroAvailable().available;
  it.skipIf(!available)("synthesizes a short English line to audio", async () => {
    const adapter = createKokoroAdapter({ voice: "af_heart", lang: "en-us", speed: 1 });
    const result = await adapter.synthesize("Hello world, welcome to the show.");
    expect(result.audio.duration).toBeGreaterThan(0.5);
    expect(result.audio.samples.length).toBeGreaterThan(8000);
  }, 300000);
});

describe("add_dialogue kokoro linking (tool surface)", () => {
  async function setup() {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-kokoro-tool-"));
    const exec = createFullExecutor(workDir);
    expect((await exec.execute("create_project", { name: "kokoro-tool", width: 640, height: 360, fps: 30, background: "#22304a" })).ok).toBe(true);
    expect((await exec.execute("add_character", { id: "mia", kind: "humanoid", x: 320, y: 320, height: 170 })).ok).toBe(true);
    return { exec, workDir };
  }
  it("forced kokoro on Bangla text fails structured (KOKORO_UNSUPPORTED_LANG)", async () => {
    const { exec } = await setup();
    const res = await exec.execute("add_dialogue", { character: "mia", text: "আমি ভাত খাই আর পানি খাই।", engine: "kokoro" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("KOKORO_UNSUPPORTED_LANG");
  });
  it("auto engine falls back to formant for Bangla with a recorded reason", async () => {
    const { exec } = await setup();
    const res = await exec.execute("add_dialogue", { character: "mia", text: "আমি ভালো আছি, তুমি কেমন আছো?", emotion: "happy" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const r = res.result as { engine: string; fallbackReason?: string };
      expect(r.engine).toBe("formant");
      expect(r.fallbackReason).toContain("no Bengali voice");
    }
  });
  it("forced kokoro with a broken install fails structured (KOKORO_UNAVAILABLE)", async () => {
    setEnv("ANIMATIC_KOKORO_MODEL", "/nonexistent/kokoro-v1.0.onnx");
    const { exec } = await setup();
    const res = await exec.execute("add_dialogue", { character: "mia", text: "Hello world.", engine: "kokoro" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("KOKORO_UNAVAILABLE");
  });
  it.skipIf(!kokoroAvailable().available)("auto engine uses Kokoro for English and caches the wav", async () => {
    const { exec, workDir } = await setup();
    const res = await exec.execute("add_dialogue", { character: "mia", text: "Hello world, welcome to the show.", emotion: "proud" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const r = res.result as { engine: string; voice: string; lang: string; audio: string; duration: number };
      expect(r.engine).toBe("kokoro");
      expect(r.voice).toBe("af_heart");
      expect(r.lang).toBe("en-us");
      expect(r.duration).toBeGreaterThan(0.5);
      expect(existsSync(join(workDir, r.audio))).toBe(true);
    }
    expect(exec.project.scene.audioTracks).toHaveLength(1);
    expect(exec.project.scene.dialogue).toHaveLength(1);
    // Second identical line reuses the content cache (same audio path).
    const again = await exec.execute("add_dialogue", { character: "mia", text: "Hello world, welcome to the show." });
    expect(again.ok).toBe(true);
    if (again.ok && res.ok) {
      expect((again.result as { audio: string }).audio).toBe((res.result as { audio: string }).audio);
    }
  }, 300000);
});
