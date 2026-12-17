import { describe, it, expect } from "vitest";
import { Mulberry32 } from "@animatic/core";
import {
  LANG_PACKS, getPack, detectPack, numberWords,
  formantSynthesize, TranscriptAligner, onsetErrorStats,
  alignToArtifact, transcriptAlignerAdapter, replayAlignment, ArtifactStore,
  alignerDisagreement, calibrateCharacter, StreamingLipSync,
  type Alignment,
} from "@animatic/lipsync";

const BANKS: Record<string, string[]> = {
  en: ["hello", "world", "welcome", "morning", "friend", "story", "happy", "water", "mountain", "garden", "people", "children", "village", "river"],
  bn: ["আমি", "ভালো", "আছি", "তুমি", "কেমন", "সকাল", "বন্ধু", "গল্প", "পানি", "নদী", "গ্রাম", "মানুষ", "বাড়ি", "স্কুল"],
  hi: ["मैं", "अच्छा", "हूँ", "तुम", "कैसे", "हो", "सुबह", "दोस्त", "पानी", "नदी", "गाँव", "लोग", "घर", "स्कूल"],
  ur: ["میں", "اچھا", "ہوں", "تم", "کیسے", "ہو", "صبح", "دوست", "پانی", "ندى", "گاؤں", "لوگ", "گھر", "اسکول"],
  ar: ["أنا", "جيد", "أنت", "كيف", "حالك", "صباح", "صديق", "ماء", "نهر", "قرية", "ناس", "بيت", "مدرسة", "كتاب"],
  es: ["hola", "mundo", "buenos", "días", "amigo", "historia", "agua", "río", "pueblo", "gente", "casa", "escuela", "libro", "feliz"],
  fr: ["bonjour", "monde", "ami", "histoire", "eau", "rivière", "village", "gens", "maison", "école", "livre", "heureux", "matin", "enfant"],
  pt: ["olá", "mundo", "bom", "dia", "amigo", "história", "água", "rio", "aldeia", "pessoas", "casa", "escola", "livro", "feliz"],
  id: ["halo", "dunia", "pagi", "kawan", "cerita", "air", "sungai", "desa", "orang", "rumah", "sekolah", "buku", "senang", "anak"],
  tr: ["merhaba", "dünya", "günaydın", "arkadaş", "hikaye", "su", "nehir", "köy", "insanlar", "ev", "okul", "kitap", "mutlu", "çocuk"],
  ja: ["こんにちは", "せかい", "おはよう", "ともだち", "はなし", "みず", "かわ", "むら", "ひと", "いえ", "がっこう", "ほん", "ねこ", "いぬ"],
  zh: ["ni hao", "shi jie", "zao shang", "peng you", "gu shi", "shui", "he", "cun zi", "ren men", "jia", "xue xiao", "shu", "mao", "gou"],
};
function utterances(packId: string, count: number): string[] {
  const bank = BANKS[packId]!;
  const rnd = new Mulberry32(9000 + packId.length * 131 + count);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = 3 + Math.floor(rnd.next() * 4);
    const words: string[] = [];
    for (let j = 0; j < n; j++) words.push(bank[Math.floor(rnd.next() * bank.length)]!);
    const punct = rnd.next() < 0.3 ? "?" : ".";
    out.push(words.join(" ") + punct);
  }
  return out;
}

describe("language packs v3", () => {
  it("registers all 12 packs with detect-by-script", () => {
    expect(LANG_PACKS.map((p) => p.id).sort()).toEqual(["ar", "bn", "en", "es", "fr", "hi", "id", "ja", "pt", "tr", "ur", "zh"].sort());
    expect(detectPack("আমি ভালো আছি").id).toBe("bn");
    expect(detectPack("मैं अच्छा हूँ").id).toBe("hi");
    expect(detectPack("میں اچھا ہوں").id).toBe("ur");
    expect(detectPack("أنا جيد").id).toBe("ar");
    expect(detectPack("こんにちは").id).toBe("ja");
    expect(detectPack("北京").id).toBe("zh");
    expect(getPack("bn")!.direction).toBe("ltr");
    expect(getPack("ar")!.direction).toBe("rtl");
  });
  it("number normalizer composes <100 in major packs", () => {
    expect(numberWords("en", 42)).toBe("forty two");
    expect(numberWords("en", 12)).toBe("twelve");
    expect(numberWords("bn", 12)).toBe("বারো");
    expect(numberWords("bn", 25)).toContain("পাঁচ");
    expect(getPack("en")!.normalizeNumbers("I have 7 books and 12 pens")).toContain("seven");
    expect(getPack("en")!.normalizeNumbers("I have 7 books")).toContain("seven");
  });
  it("corpus: en/bn median onset <=85ms; other packs produce aligned phonemes (smoke gates, basic G2P)", { timeout: 600000 }, () => {
    const summary: string[] = [];
    for (const pack of LANG_PACKS) {
      const texts = utterances(pack.id, 30);
      const medians: number[] = [];
      for (const text of texts) {
        const { audio, phonemes: truth } = formantSynthesize(text, { seed: 5, lang: pack.id });
        expect(truth.length).toBeGreaterThan(0);
        const alignment = new TranscriptAligner({ lang: pack.id }).align(audio, text);
        expect(alignment.phonemes.length).toBeGreaterThan(0);
        expect(Math.abs(alignment.duration - audio.duration)).toBeLessThan(audio.duration * 0.3 + 0.2);
        medians.push(onsetErrorStats(alignment.phonemes, truth).medianMs);
      }
      medians.sort((a, b) => a - b);
      const median = medians[Math.floor(medians.length / 2)]!;
      summary.push(`${pack.id}=${median.toFixed(0)}ms`);
      if (pack.id === "en" || pack.id === "bn") expect(median, pack.id).toBeLessThanOrEqual(85);
      else expect(median, pack.id).toBeLessThanOrEqual(300);
    }
    console.log(`langpack corpus medians: ${summary.join(" ")}`);
  });
  it("artifact contract: pin, store, replay without adapter; tamper detected", async () => {
    const text = "Hello world, welcome to the show.";
    const { audio } = formantSynthesize(text, { seed: 5 });
    const adapter = transcriptAlignerAdapter({ lang: "en" });
    const artifact = await alignToArtifact(adapter, audio, text, "en");
    const again = await alignToArtifact(adapter, audio, text, "en");
    expect(again.artifactHash).toBe(artifact.artifactHash);
    const store = new ArtifactStore();
    store.put(artifact);
    const replayed = replayAlignment(store.get(artifact.artifactHash)!);
    const direct = new TranscriptAligner({ lang: "en" }).align(audio, text);
    expect(replayed.phonemes.length).toBe(direct.phonemes.length);
    expect(replayed.phonemes[2]!.start).toBeCloseTo(direct.phonemes[2]!.start, 9);
    const tampered = { ...artifact, phonemes: artifact.phonemes.map((p, i) => i === 0 ? { ...p, t0: p.t0 + 0.1 } : p) };
    expect(() => replayAlignment(tampered)).toThrow(/hash mismatch/);
    expect(() => store.put(tampered)).toThrow(/corrupt/);
  });
  it("disagreement: flagged fraction logic", () => {
    const mk = (shiftIdx: Set<number>): Alignment => ({
      phonemes: Array.from({ length: 20 }, (_, i) => ({ ph: "AH", start: i * 0.1 + (shiftIdx.has(i) ? 0.2 : 0), end: i * 0.1 + 0.09 })),
      words: [], source: "test", duration: 2,
    });
    const a = mk(new Set());
    expect(alignerDisagreement(a, mk(new Set())).flagged).toBe(false);
    const d = alignerDisagreement(a, mk(new Set([1, 5, 9, 13])));
    expect(d.fractionDiff).toBeCloseTo(0.2, 6);
    expect(d.flagged).toBe(true);
  });
  it("calibration improves or matches baseline composite", () => {
    const text = "Hello world, welcome to the show today.";
    const { audio } = formantSynthesize(text, { seed: 9 });
    const cal = calibrateCharacter(audio, text, "hero", { lang: "en" });
    console.log(`calibration baseline=${cal.baselineScore.toFixed(2)} tuned=${cal.tunedScore.toFixed(2)} evals=${cal.evaluations}`);
    expect(cal.tunedScore).toBeLessThanOrEqual(cal.baselineScore + 1e-9);
    expect(cal.evaluations).toBeGreaterThan(0);
    expect(cal.characterId).toBe("hero");
  });
  it("streaming: viseme events emitted with bounded latency (stub source)", { timeout: 300000 }, () => {
    const { audio } = formantSynthesize("Hello world, this is a streaming test of the lip sync system.", { seed: 3 });
    const streamer = new StreamingLipSync({ latencySec: 0.12 });
    const sr = audio.sampleRate;
    const chunk = Math.floor(sr * 0.1);
    const seen = new Map<string, number>();
    let pushed = 0;
    for (let off = 0; off < audio.samples.length; off += chunk) {
      const part = audio.samples.slice(off, off + chunk);
      pushed += part.length / sr;
      const segs = streamer.push(part, sr);
      for (const s of segs) {
        const key = `${s.start.toFixed(3)}`;
        if (!seen.has(key)) seen.set(key, Math.max(0, pushed - s.end));
      }
    }
    const lat = [...seen.values()].sort((a, b) => a - b);
    const p95 = lat[Math.floor(lat.length * 0.95)] ?? 0;
    console.log(`streaming segments=${lat.length} p95 latency=${(p95 * 1000).toFixed(0)}ms`);
    expect(lat.length).toBeGreaterThan(3);
    expect(p95).toBeLessThanOrEqual(0.35);
  });
});
