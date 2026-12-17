/**
 * Language packs (v3 lip-sync spec 3.4): G2P + duration scale + number
 * normalizer + reading-speed threshold per language. English/Bangla/Hindi/
 * Spanish/French/Arabic reuse the hardened providers in g2p.ts/g2pLangs.ts;
 * Urdu/Portuguese/Indonesian/Turkish live in g2pLangs.ts; Japanese (kana +
 * romaji) and Mandarin (pinyin) are defined here. Hanzi input requires
 * pinyin (documented limitation — no hanzi dictionary ships in-tree).
 */
import { banglaToPhonemes, graphemeToPhonemes, isVowelPhoneme, type G2PResult } from "./g2p.js";
import { arabicToPhonemes, frenchToPhonemes, hindiToPhonemes, indonesianToPhonemes, portugueseToPhonemes, spanishToPhonemes, turkishToPhonemes, urduToPhonemes } from "./g2pLangs.js";

export interface LangPack {
  id: string;
  name: string;
  direction: "ltr" | "rtl";
  durationScale: number;
  readingCps: number;
  phonemize(text: string): G2PResult;
  normalizeNumbers(text: string): string;
}

type WordFn = (word: string) => string[];
function packPhonemize(lang: string, wordFn: WordFn, tokenRe: RegExp): (text: string) => G2PResult {
  return (text: string): G2PResult => {
    const phonemes: G2PResult["phonemes"] = [];
    const words: G2PResult["words"] = [];
    let wordIndex = 0;
    for (const m of text.matchAll(tokenRe)) {
      const tok = m[0];
      const rest = text.slice(m.index! + tok.length, m.index! + tok.length + 3);
      const pm = rest.match(/^\s*([,.!?;:])/);
      const phs = wordFn(tok);
      let stressed = false;
      const startPh = phonemes.length;
      for (const ph of phs) {
        let stress: 0 | 1 | 2 = 0;
        if (isVowelPhoneme(ph) && !stressed) { stress = 1; stressed = true; }
        phonemes.push({ ph, wordIndex, stress });
      }
      words.push({ word: tok, phonemes: phs, startPh, punctuation: pm ? pm[1]! : "", lang });
      wordIndex++;
    }
    return { phonemes, words };
  };
}
const WORD_RE = /[\p{L}][\p{L}\p{M}'’]*/gu;

// ---------- Japanese (kana + romaji) ----------
const KANA: Record<string, string[]> = {
  "あ": ["AA"], "い": ["IY"], "う": ["UW"], "え": ["EH"], "お": ["OW"],
  "か": ["K", "AA"], "き": ["K", "IY"], "く": ["K", "UW"], "け": ["K", "EH"], "こ": ["K", "OW"],
  "が": ["G", "AA"], "ぎ": ["G", "IY"], "ぐ": ["G", "UW"], "げ": ["G", "EH"], "ご": ["G", "OW"],
  "さ": ["S", "AA"], "し": ["SH", "IY"], "す": ["S", "UW"], "せ": ["S", "EH"], "そ": ["S", "OW"],
  "ざ": ["Z", "AA"], "じ": ["ZH", "IY"], "ず": ["Z", "UW"], "ぜ": ["Z", "EH"], "ぞ": ["Z", "OW"],
  "た": ["T", "AA"], "ち": ["CH", "IY"], "つ": ["T", "S", "UW"], "て": ["T", "EH"], "と": ["T", "OW"],
  "だ": ["D", "AA"], "ぢ": ["JH", "IY"], "づ": ["JH", "UW"], "で": ["D", "EH"], "ど": ["D", "OW"],
  "な": ["N", "AA"], "に": ["N", "IY"], "ぬ": ["N", "UW"], "ね": ["N", "EH"], "の": ["N", "OW"],
  "は": ["HH", "AA"], "ひ": ["HH", "IY"], "ふ": ["F", "UW"], "へ": ["HH", "EH"], "ほ": ["HH", "OW"],
  "ば": ["B", "AA"], "び": ["B", "IY"], "ぶ": ["B", "UW"], "べ": ["B", "EH"], "ぼ": ["B", "OW"],
  "ぱ": ["P", "AA"], "ぴ": ["P", "IY"], "ぷ": ["P", "UW"], "ぺ": ["P", "EH"], "ぽ": ["P", "OW"],
  "ま": ["M", "AA"], "み": ["M", "IY"], "む": ["M", "UW"], "め": ["M", "EH"], "も": ["M", "OW"],
  "や": ["Y", "AA"], "ゆ": ["Y", "UW"], "よ": ["Y", "OW"],
  "ら": ["R", "AA"], "り": ["R", "IY"], "る": ["R", "UW"], "れ": ["R", "EH"], "ろ": ["R", "OW"],
  "わ": ["W", "AA"], "を": ["OW"], "ん": ["N"],
  "ぁ": ["AA"], "ぃ": ["IY"], "ぅ": ["UW"], "ぇ": ["EH"], "ぉ": ["OW"], "ゃ": ["Y", "AA"], "ゅ": ["Y", "UW"], "ょ": ["Y", "OW"],
  "っ": [], "ー": [],
};
function kanaToKatakana(s: string): string {
  return [...s].map((ch) => {
    const c = ch.codePointAt(0)!;
    return c >= 0x3041 && c <= 0x3096 ? String.fromCodePoint(c + 0x60) : ch;
  }).join("");
}
const KATA_OFFSET: Record<string, string> = {};
for (const [hira, phs] of Object.entries(KANA)) KATA_OFFSET[kanaToKatakana(hira)] = phs.join(" ");
void KATA_OFFSET;
function japaneseToPhonemes(text: string): string[] {
  const out: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const kata = kanaToKatakana(ch);
    const two = kanaToKatakana(chars.slice(i, i + 2).join(""));
    const twoPh = KANA[chars.slice(i, i + 2).join("")] ?? (two !== ch + (chars[i + 1] ?? "") ? KANA[kanaToKatakana(chars[i]!)] : undefined);
    void twoPh;
    // yoon digraphs: second char is small ya/yu/yo
    const next = chars[i + 1] ?? "";
    if (["ゃ", "ゅ", "ょ", "ャ", "ュ", "ョ"].includes(next) && KANA[ch] && KANA[ch]!.length >= 2) {
      const base = KANA[ch]!;
      const vow = next === "ゃ" || next === "ャ" ? "AA" : next === "ゅ" || next === "ュ" ? "UW" : "OW";
      out.push(base[0]!, "Y", vow);
      i++;
      continue;
    }
    if (ch === "っ" || ch === "ッ") {
      const nPh = KANA[kanaToKatakana(chars[i + 1] ?? "")] ?? KANA[chars[i + 1] ?? ""];
      if (nPh?.length) out.push(nPh[0]!); // gemination: repeat onset
      continue;
    }
    const phs = KANA[ch] ?? KANA[kata];
    if (phs) { out.push(...phs); continue; }
    // romaji fallback for latin runs handled by caller tokenizer; single chars here are noise
    void two;
  }
  return out;
}
function romajiToPhonemes(wordRaw: string): string[] {
  const w = wordRaw.toLowerCase();
  const out: string[] = [];
  const cons: Record<string, string> = { k: "K", g: "G", s: "S", z: "Z", t: "T", d: "D", n: "N", h: "HH", b: "B", p: "P", m: "M", y: "Y", w: "W", r: "R", f: "F", v: "V", j: "JH" };
  const vow: Record<string, string> = { a: "AA", i: "IY", u: "UW", e: "EH", o: "OW" };
  for (let i = 0; i < w.length; i++) {
    const two = w.slice(i, i + 2), three = w.slice(i, i + 3);
    if (three === "shi") { out.push("SH", "IY"); i += 2; continue; }
    if (three === "chi") { out.push("CH", "IY"); i += 2; continue; }
    if (three === "tsu") { out.push("T", "S", "UW"); i += 2; continue; }
    if (three === "ji") { out.push("ZH", "IY"); i += 2; continue; }
    if (two === "ky") { out.push("K", "Y"); i++; continue; }
    if (two === "gy") { out.push("G", "Y"); i++; continue; }
    if (two === "ny") { out.push("N", "Y"); i++; continue; }
    if (two === "ry") { out.push("R", "Y"); i++; continue; }
    if (two === "my" || two === "by" || two === "py") { out.push(({ m: "M", b: "B", p: "P" })[two[0]!]!, "Y"); i++; continue; }
    const ch = w[i]!;
    if (vow[ch]) {
      // long vowels: doubled vowel -> long form of same vowel
      out.push(vow[ch]!);
      continue;
    }
    if (ch === "n" && (i === w.length - 1 || !"aiueoy".includes(w[i + 1] ?? ""))) { out.push("N"); continue; }
    const c = cons[ch];
    if (c) out.push(c);
  }
  return out;
}
function japaneseWord(word: string): string[] {
  if (/[\u3040-\u30FF]/.test(word)) return japaneseToPhonemes(word);
  return romajiToPhonemes(word);
}
// ---------- Mandarin (pinyin input; tone digits stripped) ----------
const PY_INITIALS: Array<[string, string[]]> = [
  ["zh", ["ZH"]], ["ch", ["CH"]], ["sh", ["SH"]], ["b", ["B"]], ["p", ["P"]], ["m", ["M"]], ["f", ["F"]],
  ["d", ["D"]], ["t", ["T"]], ["n", ["N"]], ["l", ["L"]], ["g", ["G"]], ["k", ["K"]], ["h", ["HH"]],
  ["j", ["JH"]], ["q", ["CH"]], ["x", ["SH"]], ["r", ["R"]], ["z", ["Z"]], ["c", ["S"]], ["s", ["S"]], ["y", ["Y"]], ["w", ["W"]],
];
const PY_FINALS: Record<string, string[]> = {
  "a": ["AA"], "o": ["OW"], "e": ["EH"], "er": ["ER"], "ai": ["AY"], "ei": ["EY"], "ao": ["AW"], "ou": ["OW"],
  "an": ["AA", "N"], "en": ["EH", "N"], "ang": ["AA", "NG"], "eng": ["EH", "NG"], "ong": ["OW", "NG"],
  "ia": ["AA"], "ie": ["EH"], "iao": ["IY", "AW"], "iu": ["IY", "UW"], "ian": ["AA", "N"], "in": ["IH", "N"], "iang": ["AA", "NG"], "ing": ["IY", "NG"], "iong": ["UW", "NG"],
  "ua": ["UW", "AA"], "uo": ["UW", "OW"], "uai": ["AW"], "ui": ["IY"], "uan": ["UW", "AA", "N"], "un": ["AH", "N"], "uang": ["UW", "AA", "NG"], "ueng": ["EH", "NG"],
  "ve": ["W", "EH"], "van": ["W", "AA", "N"], "vn": ["W", "AH", "N"],
  "i": ["IY"], "u": ["UW"], "ü": ["UW"], "v": ["UW"],
};
function mandarinToPhonemes(wordRaw: string): string[] {
  const w = wordRaw.toLowerCase().replace(/[1-5]/g, "");
  for (const [init, phs] of PY_INITIALS) {
    if (w.startsWith(init)) {
      let rest = w.slice(init.length);
      if (rest.startsWith("i") && ["zh", "ch", "sh", "r", "z", "c", "s"].includes(init)) {
        rest = rest.slice(1);
        return [...phs, "IH", ...(PY_FINALS[rest] ?? [])];
      }
      const fin = PY_FINALS[rest];
      if (fin) return [...phs, ...fin];
      return [...phs, "AA"];
    }
  }
  const fin = PY_FINALS[w];
  return fin ?? graphemeToPhonemes(wordRaw);
}

// ---------- Number normalization (basic, <100 compose where words exist) ----------
interface DigitWords { digits: string[]; tens?: string[]; teens?: string[]; hundred?: string; }
const DIGITS: Record<string, DigitWords> = {
  en: { digits: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"], tens: ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"], teens: ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], hundred: "hundred" },
  bn: { digits: ["শূন্য", "এক", "দুই", "তিন", "চার", "পাঁচ", "ছয়", "সাত", "আট", "নয়"], tens: ["", "", "বিশ", "ত্রিশ", "চল্লিশ", "পঞ্চাশ", "ষাট", "সত্তর", "আশি", "নব্বই"], teens: ["দশ", "এগারো", "বারো", "তেরো", "চৌদ্দ", "পনেরো", "ষোলো", "সতেরো", "আঠারো", "উনিশ"], hundred: "শত" },
  hi: { digits: ["शून्य", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ"], teens: ["दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस"], hundred: "सौ" },
  es: { digits: ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"], tens: ["", "", "veinte", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"], teens: ["diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve"], hundred: "cien" },
  pt: { digits: ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"], tens: ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"], teens: ["dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"], hundred: "cem" },
  id: { digits: ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"], tens: ["", "", "dua puluh", "tiga puluh", "empat puluh", "lima puluh", "enam puluh", "tujuh puluh", "delapan puluh", "sembilan puluh"], teens: ["sepuluh", "sebelas", "dua belas", "tiga belas", "empat belas", "lima belas", "enam belas", "tujuh belas", "delapan belas", "sembilan belas"], hundred: "seratus" },
  tr: { digits: ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"], tens: ["", "", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"], teens: ["on", "on bir", "on iki", "on üç", "on dört", "on beş", "on altı", "on yedi", "on sekiz", "on dokuz"], hundred: "yüz" },
  fr: { digits: ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"], tens: ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante-dix", "quatre-vingt", "quatre-vingt-dix"], teens: ["dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"], hundred: "cent" },
  ar: { digits: ["صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"], hundred: "مائة" },
  ur: { digits: ["صفر", "ایک", "دو", "تین", "چار", "پانچ", "چھ", "سات", "آٹھ", "نو"], hundred: "سو" },
  ja: { digits: ["ゼロ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"], hundred: "ひゃく" },
  zh: { digits: ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"], hundred: "百" },
};
function numberWords(lang: string, n: number): string {
  const d = DIGITS[lang] ?? DIGITS["en"]!;
  if (n < 10) return d.digits[n]!;
  if (n >= 10 && n < 20 && d.teens) return d.teens[n - 10]!;
  if (n < 100 && d.tens) {
    const t = Math.floor(n / 10), r = n % 10;
    return r === 0 ? d.tens[t]! : `${d.tens[t]} ${d.digits[r]}`;
  }
  if (n < 1000 && d.hundred) {
    const h = Math.floor(n / 100), r = n % 100;
    const head = d.digits[h] + " " + d.hundred;
    return r === 0 ? head : `${head} ${numberWords(lang, r)}`;
  }
  return [...String(n)].map((c) => d.digits[Number(c)]!).join(" ");
}
function makeNormalizer(lang: string): (text: string) => string {
  return (text: string) => text.replace(/\d+/g, (m) => numberWords(lang, parseInt(m, 10)));
}

function makePack(id: string, name: string, wordFn: WordFn, opts: { direction?: "ltr" | "rtl"; durationScale?: number; readingCps?: number; tokenRe?: RegExp } = {}): LangPack {
  return {
    id, name,
    direction: opts.direction ?? "ltr",
    durationScale: opts.durationScale ?? 1,
    readingCps: opts.readingCps ?? 16,
    phonemize: packPhonemize(id, wordFn, opts.tokenRe ?? WORD_RE),
    normalizeNumbers: makeNormalizer(id),
  };
}

export const LANG_PACKS: LangPack[] = [
  makePack("bn", "Bangla", (w) => banglaToPhonemes(w), { readingCps: 15 }),
  makePack("en", "English", (w) => graphemeToPhonemes(w), { readingCps: 17 }),
  makePack("hi", "Hindi", (w) => hindiToPhonemes(w), { readingCps: 15 }),
  makePack("ur", "Urdu", (w) => urduToPhonemes(w), { direction: "rtl", readingCps: 14 }),
  makePack("ar", "Arabic", (w) => arabicToPhonemes(w), { direction: "rtl", readingCps: 14 }),
  makePack("es", "Spanish", (w) => spanishToPhonemes(w), { readingCps: 17 }),
  makePack("fr", "French", (w) => frenchToPhonemes(w), { readingCps: 17 }),
  makePack("pt", "Portuguese", (w) => portugueseToPhonemes(w), { readingCps: 17 }),
  makePack("id", "Indonesian", (w) => indonesianToPhonemes(w), { readingCps: 16 }),
  makePack("tr", "Turkish", (w) => turkishToPhonemes(w), { readingCps: 16 }),
  makePack("ja", "Japanese", (w) => japaneseWord(w), { readingCps: 12, durationScale: 1.12 }),
  makePack("zh", "Mandarin (pinyin)", (w) => mandarinToPhonemes(w), { readingCps: 10, durationScale: 1.08 }),
];
export function getPack(id: string): LangPack | undefined {
  return LANG_PACKS.find((p) => p.id === id.toLowerCase());
}
export function detectPack(text: string): LangPack {
  if (/[\u3040-\u30FF]/.test(text)) return getPack("ja")!;
  if (/[\u4E00-\u9FFF]/.test(text)) return getPack("zh")!;
  if (/[\u0980-\u09FF]/.test(text)) return getPack("bn")!;
  if (/[\u0900-\u097F]/.test(text)) return getPack("hi")!;
  if (/[\u0600-\u06FF]/.test(text)) return /[ٹڈڑےھں]/.test(text) ? getPack("ur")! : getPack("ar")!;
  return getPack("en")!;
}
export { japaneseToPhonemes, romajiToPhonemes, mandarinToPhonemes, numberWords };
