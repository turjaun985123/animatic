import { describe, it, expect } from "vitest";
import {
  fft, ifft, analyzeAudio, vadSegments, estimatePitch,
  decodeWav, encodeWav, resample,
  g2p, banglaToPhonemes, parseDictionary, ARPABET_PHONEMES,
  VISEME_9, VISEME_15, validateVisemeSet, phonemeToViseme, ipaToViseme,
  formantSynthesize,
  TranscriptAligner, AcousticAligner, parseRhubarb, parseWhisper, parseTextGrid, parseTtsVisemeEvents,
  coarticulate, visemeAt,
  lipSyncFromAudio, lipSyncQA, autoTuneLipSync, detectPerformance,
  ElevenLabsTTSAdapter,
} from "@animatic/lipsync";

describe("DSP", () => {
  it("FFT matches naive DFT and inverts", () => {
    const x = new Float32Array([1, 2, 3, 4, 0.5, -1, 2, 0]);
    const { re, im } = fft(x);
    for (let k = 0; k < 8; k++) {
      let sr = 0, si = 0;
      for (let n = 0; n < 8; n++) { const a = (-2 * Math.PI * k * n) / 8; sr += x[n]! * Math.cos(a); si += x[n]! * Math.sin(a); }
      expect(re[k]).toBeCloseTo(sr, 6); expect(im[k]).toBeCloseTo(si, 6);
    }
    const inv = ifft(re, im);
    for (let i = 0; i < 8; i++) expect(inv.re[i]).toBeCloseTo(x[i]!, 6);
  });
  it("pitch estimation finds a known tone", () => {
    const sr = 22050;
    const s = new Float32Array(sr / 2);
    for (let i = 0; i < s.length; i++) s[i] = Math.sin(2 * Math.PI * 180 * i / sr) * 0.8 + 0.3 * Math.sin(2 * Math.PI * 360 * i / sr);
    const p = estimatePitch(s, sr);
    expect(p.voiced).toBe(true);
    expect(p.f0).toBeGreaterThan(165); expect(p.f0).toBeLessThan(195);
  });
  it("analysis of synth speech finds speech segments", () => {
    const { audio } = formantSynthesize("Hello world, this is a test of the lip sync system.", { seed: 3 });
    const frames = analyzeAudio(audio);
    const vad = vadSegments(frames);
    expect(vad.segments.length).toBeGreaterThanOrEqual(1);
    expect(frames.some((f) => f.pitchVoiced && f.pitch > 60)).toBe(true);
    expect(frames.some((f) => f.mfcc.length === 12)).toBe(true);
  });
});

describe("WAV io", () => {
  it("16-bit and float roundtrip", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.99, -0.99, 0.001]);
    const a = decodeWav(encodeWav({ samples, sampleRate: 16000 }, 16));
    expect(a.sampleRate).toBe(16000);
    expect(a.samples[1]).toBeCloseTo(0.5, 3);
    const b = decodeWav(encodeWav({ samples, sampleRate: 22050 }, 32));
    expect(b.samples[3]).toBeCloseTo(0.99, 6);
  });
  it("24-bit PCM decodes", () => {
    // build minimal 24-bit wav manually
    const data = Buffer.alloc(6);
    const write24 = (off: number, v: number) => { data[off] = v & 0xff; data[off + 1] = (v >> 8) & 0xff; data[off + 2] = (v >> 16) & 0xff; };
    write24(0, 0x400000); write24(3, -0x400000 & 0xffffff);
    const header = Buffer.alloc(44);
    header.write("RIFF", 0); header.writeUInt32LE(36 + 6, 4); header.write("WAVE", 8);
    header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(22050, 24); header.writeUInt32LE(22050 * 3, 28); header.writeUInt16LE(3, 32); header.writeUInt16LE(24, 34);
    header.write("data", 36); header.writeUInt32LE(6, 40);
    const a = decodeWav(Buffer.concat([header, data]));
    expect(a.samples[0]).toBeCloseTo(0.5, 5);
    expect(a.samples[1]).toBeCloseTo(-0.5, 5);
  });
  it("resample preserves duration", () => {
    const s = new Float32Array(22050);
    expect(resample(s, 22050, 11025).length).toBe(11025);
  });
});

describe("G2P", () => {
  it("covers common words with valid ARPAbet", () => {
    const text = "Hello world, the quick brown fox jumps over the lazy dog. Beautiful people speaking clearly.";
    const r = g2p(text);
    expect(r.words.length).toBeGreaterThan(10);
    for (const p of r.phonemes) expect(ARPABET_PHONEMES).toContain(p.ph as never);
    const hello = r.words.find((w) => w.word === "Hello")!;
    expect(hello.phonemes).toEqual(["HH", "AH", "L", "OW"]);
  });
  it("dictionary loader (CMU text + JSON)", () => {
    const dict = parseDictionary("HELLO HH AH L OW\nWORLD1 W ER L D1\n");
    expect(dict["hello"]).toEqual(["HH", "AH", "L", "OW"]);
    expect(dict["world1"] ?? dict["world"]).toBeDefined();
    const json = parseDictionary(JSON.stringify({ foo: ["F", "UW1"] }));
    expect(json["foo"]).toEqual(["F", "UW"]);
    const r = g2p("hello foo", dict);
    expect(r.words[1]!.phonemes).toContain("F");
  });
  it("Bangla fallback produces phonemes", () => {
    const phs = banglaToPhonemes("আমি ভালো");
    expect(phs.length).toBeGreaterThan(3);
    expect(phs).toContain("M");
    const r = g2p("আমি hello");
    expect(r.phonemes.length).toBeGreaterThan(4);
  });
});

describe("visemes", () => {
  it("9 and 15 sets complete + valid", () => {
    expect(VISEME_9.visemes.length).toBe(9);
    expect(VISEME_15.visemes.length).toBe(15);
    expect(validateVisemeSet(VISEME_9)).toMatchObject({ ok: true });
    expect(validateVisemeSet(VISEME_15)).toMatchObject({ ok: true });
    expect(phonemeToViseme("M", VISEME_9)).toBe("MBP");
    expect(ipaToViseme("m", VISEME_9)).toBe("MBP");
    expect(ipaToViseme("aɪ", VISEME_9)).toBe("AI");
  });
});

describe("synth + alignment", () => {
  it("formant synth deterministic with ground-truth timings", () => {
    const a = formantSynthesize("Hello world.", { seed: 9 });
    const b = formantSynthesize("Hello world.", { seed: 9 });
    expect(a.audio.samples).toEqual(b.audio.samples);
    expect(a.phonemes.length).toBeGreaterThan(3);
    expect(a.phonemes[0]!.start).toBeGreaterThanOrEqual(0);
  });
  it("transcript aligner: monotonic, within speech, word times near synth truth", async () => {
    const text = "Hello world, this is a simple test.";
    const { audio, phonemes: truth } = formantSynthesize(text, { seed: 11 });
    const alignment = new TranscriptAligner().align(audio, text);
    expect(alignment.phonemes.length).toBeGreaterThan(5);
    for (let i = 1; i < alignment.phonemes.length; i++) expect(alignment.phonemes[i]!.start).toBeGreaterThanOrEqual(alignment.phonemes[i - 1]!.end - 1e-9);
    // first word "Hello" should start near synth start (within 0.35s)
    const firstTruth = truth.find((p) => p.wordIndex === 0)!;
    expect(Math.abs(alignment.words[0]!.start - firstTruth.start)).toBeLessThan(0.35);
    // average phoneme boundary error vs truth for same-index phonemes (excluding pauses)
    const truthNoPause = truth.filter((p) => p.ph !== "PAU");
    const oursNoPause = alignment.phonemes.filter((p) => p.ph !== "PAU");
    const n = Math.min(truthNoPause.length, oursNoPause.length);
    let err = 0;
    for (let i = 0; i < n; i++) err += Math.abs(oursNoPause[i]!.start - truthNoPause[i]!.start);
    expect(err / n).toBeLessThan(0.22);
  });
  it("acoustic aligner: rest in silence, open shapes in speech", () => {
    const { audio } = formantSynthesize("Hello world hello world.", { seed: 12 });
    // prepend 0.5s silence
    const silent = new Float32Array(Math.floor(0.5 * audio.sampleRate));
    const merged = new Float32Array(silent.length + audio.samples.length);
    merged.set(audio.samples, silent.length);
    const a2 = { samples: merged, sampleRate: audio.sampleRate, channelCount: 1, duration: merged.length / audio.sampleRate };
    const al = new AcousticAligner().align(a2);
    expect(al.phonemes.length).toBeGreaterThan(3);
    expect(al.phonemes[0]!.visemeOverride).toBe("REST");
    expect(al.phonemes.some((p) => p.visemeOverride !== "REST")).toBe(true);
    expect(al.phonemes.some((p) => p.visemeOverride === "AI" || p.visemeOverride === "O" || p.visemeOverride === "E")).toBe(true);
  });
});

describe("coarticulation + pipeline QA", () => {
  it("anticipation, min-hold, bilabial guarantee", async () => {
    const text = "Mama made banana pancakes. Purple people happy.";
    const { audio } = formantSynthesize(text, { seed: 21 });
    const res = await lipSyncFromAudio(audio, text, "hero", { fps: 30 });
    expect(res.tracks.some((t) => t.target === "hero.mouth")).toBe(true);
    expect(res.tracks.some((t) => t.target === "hero.jaw")).toBe(true);
    const mouthTrack = res.tracks.find((t) => t.target === "hero.mouth")!;
    const keys = mouthTrack.keys as Array<{ t: number; v: string }>;
    expect(keys.some((k) => k.v === "MBP")).toBe(true);
    // min hold ~2 frames: no segment shorter than ~1.5 frames except MBP closures
    for (let i = 1; i < keys.length - 1; i++) {
      const d = keys[i + 1]!.t - keys[i]!.t;
      if (keys[i]!.v !== "MBP") expect(d).toBeGreaterThanOrEqual(1.4 / 30);
    }
    // anticipation: MBP for "Mama" starts before the acoustic onset approx (first viseme time <= 0.2s)
    expect(keys[0]!.t).toBeLessThan(0.3);
  });
  it("lip-sync QA passes on synth speech and autotune improves", async () => {
    const text = "Hello world, welcome everyone. The quick brown fox says hello.";
    const { audio } = formantSynthesize(text, { seed: 31 });
    const alignment = new TranscriptAligner().align(audio, text);
    const report0 = lipSyncQA(audio, coarticulate(alignment, { fps: 30 }).segments, undefined, { fps: 30 });
    expect(report0.flickerPerSec).toBeLessThan(20); // sanity bound; autotune should do better
    const tuned = autoTuneLipSync(audio, alignment, { fps: 30 });
    expect(tuned.report.flickerPerSec).toBeLessThanOrEqual(12.5);
    expect(tuned.report.closedOnSpeechPct).toBeLessThan(45);
    const res = await lipSyncFromAudio(audio, text, "hero", { fps: 30, autoTune: true });
    expect(res.qa.flickerPerSec).toBeLessThanOrEqual(13);
  });
  it("performance layer: emphasis/breath events and tracks", async () => {
    const text = "Hello world! This is AMAZING, really amazing stuff. Are you sure?";
    const { audio } = formantSynthesize(text, { seed: 41 });
    const events = detectPerformance(audio, new TranscriptAligner().align(audio, text), text);
    expect(events.some((e) => e.type === "emphasis")).toBe(true);
    expect(events.some((e) => e.type === "breath" || e.type === "questionTilt")).toBe(true);
    const res = await lipSyncFromAudio(audio, text, "hero", { fps: 30 });
    expect(res.tracks.some((t) => t.target === "hero.brow")).toBe(true);
    expect(res.tracks.some((t) => t.target === "hero.head.rot")).toBe(true);
  });
  it("multi-speaker overlapping produces per-character tracks", async () => {
    const { lipSyncMultiSpeaker } = await import("@animatic/lipsync");
    const a1 = formantSynthesize("Hello there friend.", { seed: 51 }).audio;
    const a2 = formantSynthesize("Hi back at you.", { seed: 52 }).audio;
    const multi = await lipSyncMultiSpeaker([
      { charId: "alice", audio: a1, transcript: "Hello there friend." },
      { charId: "bob", audio: a2, transcript: "Hi back at you.", offset: 0.4 },
    ], { fps: 30 });
    expect(multi.tracks.some((t) => t.target === "alice.mouth")).toBe(true);
    expect(multi.tracks.some((t) => t.target === "bob.mouth")).toBe(true);
    const bobMouth = multi.tracks.find((t) => t.target === "bob.mouth")!;
    expect((bobMouth.keys as Array<{ t: number }>)[0]!.t).toBeGreaterThan(0.3);
  });
});

describe("elevenlabs adapter", () => {
  it("posts multilingual request with xi-api-key and decodes PCM audio", async () => {
    const pcm = Buffer.alloc(44100 * 2);
    for (let i = 0; i < 44100; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 10) * 12000), i * 2);
    let seenUrl = "", seenKey = "", seenBody = "";
    const fetchFn = (async (url: string, init?: RequestInit) => {
      seenUrl = String(url);
      seenKey = String((init?.headers as Record<string, string> | undefined)?.["xi-api-key"] ?? "");
      seenBody = String(init?.body ?? "");
      return new Response(pcm, { status: 200, headers: { "content-type": "audio/pcm" } });
    }) as unknown as typeof fetch;
    const adapter = new ElevenLabsTTSAdapter({ voiceId: "voiceYam", apiKey: "test-key", outputFormat: "pcm_44100", fetchFn });
    const r = await adapter.synthesize("হরিপদ মজুমদার!");
    expect(seenUrl).toContain("voiceYam");
    expect(seenKey).toBe("test-key");
    expect(JSON.parse(seenBody).model_id).toBe("eleven_v3");
    expect(r.audio.sampleRate).toBe(44100);
    expect(r.audio.duration).toBeCloseTo(1, 2);
  });
  it("missing key gives actionable error", async () => {
    const adapter = new ElevenLabsTTSAdapter({ voiceId: "v", apiKey: "", fetchFn: (async () => { throw new Error("should not be called"); }) as unknown as typeof fetch });
    // env may or may not have a key in CI: force empty via explicit empty string fallback path
    const saved = process.env["ELEVENLABS_API_KEY"];
    delete process.env["ELEVENLABS_API_KEY"];
    try {
      await expect(adapter.synthesize("hi")).rejects.toThrow(/ELEVENLABS_API_KEY/);
    } finally { if (saved !== undefined) process.env["ELEVENLABS_API_KEY"] = saved; }
  });
});

describe("external formats", () => {
  it("rhubarb, whisper, textgrid, tts events parse", () => {
    const r = parseRhubarb(JSON.stringify({ mouthCues: [{ start: 0, end: 0.1, value: "X" }, { start: 0.1, end: 0.3, value: "A" }] }));
    expect(r.phonemes[1]!.visemeOverride).toBe("A");
    const w = parseWhisper(JSON.stringify({ segments: [{ words: [{ word: " Hello", start: 0, end: 0.4 }, { word: " world", start: 0.45, end: 0.9 }] }] }));
    expect(w.words.length).toBe(2);
    expect(w.phonemes.length).toBeGreaterThan(4);
    const tg = `File type = "ooTextFile"
item [1]:
    class = "IntervalTier"
    name = "phones"
    []:
        intervals: size = 2
    intervals [1]:
        xmin = 0
        xmax = 0.2
        text = "HH"
    intervals [2]:
        xmin = 0.2
        xmax = 0.5
        text = "AH0"`;
    const m = parseTextGrid(tg);
    expect(m.phonemes.map((p) => p.ph)).toEqual(["HH", "AH"]);
    const ev = parseTtsVisemeEvents([{ time: 0, duration: 0.2, viseme: "MBP" }]);
    expect(ev.phonemes[0]!.visemeOverride).toBe("MBP");
    expect(visemeAt([{ viseme: "AI", start: 0, end: 1 }], 0.5)).toBe("AI");
  });
});
