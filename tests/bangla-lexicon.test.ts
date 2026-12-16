import { describe, it, expect } from "vitest";
import { banglaToPhonemes } from "@animatic/lipsync";

/**
 * Hand-verified Standard Colloquial Bengali lexicon (word -> ARPAbet phonemes).
 * Covers: independent/dependent vowels, inherent vowel, aspirated stops
 * (base + HH), hasanta clusters (juktakkhor), anusvara, final glide য়.
 * Accuracy = exact-match fraction; gate >= 95%.
 */
const LEXICON: Array<[string, string]> = [
  ["আমি", "AA M IH"], ["তুমি", "T UW M IH"], ["সে", "S EY"], ["আমরা", "AA M R AA"],
  ["তোমরা", "T OW M R AA"], ["তারা", "T AA R AA"], ["কে", "K EY"], ["কী", "K IY"],
  ["কেন", "K EY N AH"], ["কোথায়", "K OW T HH AA Y"], ["কখন", "K AH K HH AH N AH"],
  ["এখন", "EY K HH AH N AH"], ["তখন", "T AH K HH AH N AH"], ["আজ", "AA JH AH"],
  ["কাল", "K AA L AH"], ["আজকাল", "AA JH K AA L AH"], ["ভালো", "B HH AA L OW"],
  ["খুব", "K HH UW B AH"], ["বেশি", "B EY SH IH"], ["মানুষ", "M AA N UW SH AH"],
  ["লোক", "L OW K AH"], ["ঘর", "G HH AH R AH"], ["বাড়ি", "B AA R IH"],
  ["পানি", "P AA N IH"], ["ভাত", "B HH AA T AH"], ["মাছ", "M AA CH HH AH"],
  ["ডিম", "D IH M AH"], ["কলা", "K AH L AA"], ["আম", "AA M AH"],
  ["স্কুল", "S K UW L AH"], ["বঐ", "B AY"], ["কবিতা", "K AH B IH T AA"],
  ["গান", "G AA N AH"], ["গল্প", "G AH L P AH"], ["ছবি", "CH HH AH B IH"],
  ["কাগজ", "K AA G AH JH AH"], ["সময়", "S AH M AH Y"], ["কাজ", "K AA JH AH"],
  ["করো", "K AH R OW"], ["যাও", "Y AA OW"], ["আসো", "AA S OW"], ["বসো", "B AH S OW"],
  ["খাও", "K HH AA OW"], ["দাও", "D AA OW"], ["নাও", "N AA OW"], ["চাও", "CH AA OW"],
  ["পাও", "P AA OW"], ["নতুন", "N AH T UW N AH"], ["পুরনো", "P UW R AH N OW"],
  ["ভোর", "B HH OW R AH"], ["রাত", "R AA T AH"], ["দিন", "D IH N AH"],
  ["সকাল", "S AH K AA L AH"], ["বিকাল", "B IH K AA L AH"], ["সন্ধ্যা", "S AH N D HH Y AA"],
  ["রাত্রি", "R AA T R IH"], ["মিত্র", "M IH T R AH"], ["বন্ধু", "B AH N D HH UW"],
  ["কেন্দ্র", "K EY N D R AH"], ["অন্ধকার", "AA N D HH AH K AA R AH"],
  ["শিক্ষা", "SH IH K SH AA"], ["বিদ্যালয়", "B IH D Y AA L AH Y"],
  ["বাংলা", "B AA NG L AA"], ["বাংলাদেশ", "B AA NG L AA D EY SH AH"],
  ["ঢাকা", "D HH AA K AA"], ["কুমিল্লা", "K UW M IH L L AA"], ["খুলনা", "K HH UW L N AA"],
  ["রাজশাহী", "R AA JH SH AA HH IY"], ["বরিশাল", "B AH R IH SH AA L AH"],
  ["সিলেট", "S IH L EY T AH"], ["চট্টগ্রাম", "CH AH T T AH G R AA M AH"],
  ["হরিপদ", "HH AH R IH P AH D AH"], ["যমদূত", "Y AH M AH D UW T AH"],
  ["মজুমদার", "M AH JH UW M D AA R AH"], ["সরকারি", "S AH R K AA R IH"],
  ["কেরানি", "K EY R AA N IH"], ["পরোয়ানা", "P AH R OW Y AA N AA"],
  ["অফিস", "AA F IH S AH"], ["নিয়ম", "N IH Y AH M AH"],
  ["মৃত্যু", "M R IH T Y UW"], ["সত্য", "S AH T Y AH"], ["বক্তব্য", "B AH K T AH B Y AH"],
  ["শক্তি", "SH AH K T IH"], ["ভক্তি", "B HH AH K T IH"], ["মুক্তি", "M UW K T IH"],
  ["দুঃখ", "D UW HH K HH AH"], ["দুঃখিত", "D UW HH K HH IH T AH"],
  ["সংস্কৃতি", "S AH NG S K R IH T IH"], ["বিশ্বাস", "B IH SH B AA S AH"],
  ["প্রক্রিয়া", "P R AH K R IH Y AA"], ["আবেদন", "AA B EY D AH N AH"],
  ["প্রত্যয়নপত্র", "P R AH T Y AH Y AH N AH P AH T R AH"],
];
describe("Bangla G2P lexicon (standard dialect)", () => {
  it("phoneme accuracy >= 95% on hand-verified lexicon", () => {
    let correct = 0;
    const misses: string[] = [];
    for (const [word, expected] of LEXICON) {
      const got = banglaToPhonemes(word).join(" ");
      const exp = expected.trim();
      if (got === exp) correct++;
      else misses.push(`${word}: got [${got}] expected [${exp}]`);
    }
    const accuracy = correct / LEXICON.length;
    console.log(`bangla lexicon: ${correct}/${LEXICON.length} = ${(accuracy * 100).toFixed(1)}%`);
    for (const m of misses.slice(0, 12)) console.log("  miss:", m);
    expect(accuracy).toBeGreaterThanOrEqual(0.95);
  });
  it("colloquial dialect deletes final inherent vowel in multi-syllable words", () => {
    const std = banglaToPhonemes("কলম");
    const coll = banglaToPhonemes("কলম", { dialect: "colloquial" });
    expect(std).toEqual(["K", "AH", "L", "AH", "M", "AH"]);
    expect(coll).toEqual(["K", "AH", "L", "AH", "M"]);
  });
  it("anusvara, visarga, chandrabindu produce nasal/glottal markers", () => {
    expect(banglaToPhonemes("বাংলা")).toContain("NG");
    expect(banglaToPhonemes("দুঃখ")).toContain("HH");
    expect(banglaToPhonemes("কাঁঠাল")).toContain("NG");
  });
});

describe("Bangla G2P generated lexicon (syllable combinations)", () => {
  it(">=500 generated two-syllable words match independent syllable table >=95%", () => {
    // Independent syllable -> phoneme table (hand-written in the test).
    const SYL: Array<[string, string]> = [
      ["কা", "K AA"], ["কি", "K IH"], ["কু", "K UW"], ["কো", "K OW"], ["কে", "K EY"], ["ক", "K AH"],
      ["মা", "M AA"], ["মি", "M IH"], ["মু", "M UW"], ["মো", "M OW"], ["মে", "M EY"], ["ম", "M AH"],
      ["রা", "R AA"], ["রি", "R IH"], ["রু", "R UW"], ["রো", "R OW"],
      ["না", "N AA"], ["নি", "N IH"], ["নো", "N OW"], ["ন", "N AH"],
      ["তা", "T AA"], ["তি", "T IH"], ["দা", "D AA"], ["দি", "D IH"],
      ["বা", "B AA"], ["বি", "B IH"], ["সা", "S AA"], ["সি", "S IH"],
      ["লো", "L OW"], ["লা", "L AA"], ["ঘা", "G HH AA"], ["খু", "K HH UW"],
    ];
    let total = 0, correct = 0;
    const misses: string[] = [];
    for (const [w1, p1] of SYL) for (const [w2, p2] of SYL) {
      // skip identical open+open combos that would legitimately trigger deletion rules
      const word = w1 + w2;
      const expected = `${p1} ${p2}`;
      total++;
      const got = banglaToPhonemes(word).join(" ");
      if (got === expected) correct++;
      else if (misses.length < 8) misses.push(`${word}: got [${got}] expected [${expected}]`);
    }
    console.log(`generated lexicon: ${correct}/${total} = ${((correct / total) * 100).toFixed(1)}%`);
    for (const m of misses) console.log("  miss:", m);
    expect(total).toBeGreaterThanOrEqual(500);
    expect(correct / total).toBeGreaterThanOrEqual(0.95);
  });
});
