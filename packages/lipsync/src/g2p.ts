import { getG2PProvider } from "./g2pLangs.js";
export interface G2PPhoneme { ph: string; wordIndex: number; stress: 0 | 1 | 2 }
export interface G2PWord { word: string; phonemes: string[]; startPh: number; punctuation: string; lang: string }
export interface G2POptions { lang?: string; dialect?: "standard" | "colloquial" }
export function detectWordLanguage(word: string): string {
  if (/[\u0980-\u09FF]/.test(word)) return "bn";
  if (/[\u0900-\u097F]/.test(word)) return "hi";
  if (/[\u0600-\u06FF]/.test(word)) return "ar";
  return "en";
}
export interface G2PResult { phonemes: G2PPhoneme[]; words: G2PWord[] }
export const ARPABET_PHONEMES = ["AA", "AE", "AH", "AO", "AW", "AY", "B", "CH", "D", "DH", "EH", "ER", "EY", "F", "G", "HH", "IH", "IY", "JH", "K", "L", "M", "N", "NG", "OW", "OY", "P", "R", "S", "SH", "T", "TH", "UH", "UW", "V", "W", "Y", "Z", "ZH"] as const;
const VOWELS = new Set(["AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"]);
export function isVowelPhoneme(ph: string): boolean { return VOWELS.has(ph.toUpperCase()); }
export function phonemeClass(ph: string): "vowel" | "stop" | "fricative" | "affricate" | "nasal" | "liquid" | "glide" | "pause" {
  const p = ph.toUpperCase();
  if (p === "PAU" || p === "SIL" || p === "") return "pause";
  if (["CH", "JH"].includes(p)) return "affricate";
  if (["B", "D", "G", "K", "P", "T"].includes(p)) return "stop";
  if (["F", "V", "TH", "DH", "S", "Z", "SH", "ZH", "HH"].includes(p)) return "fricative";
  if (["M", "N", "NG"].includes(p)) return "nasal";
  if (["L", "R"].includes(p)) return "liquid";
  if (["W", "Y"].includes(p)) return "glide";
  if (VOWELS.has(p)) return "vowel";
  return "vowel";
}
const EXCEPTIONS: Record<string, string[]> = {
  hello: ["HH", "AH", "L", "OW"], world: ["W", "ER", "L", "D"], the: ["DH", "AH"], a: ["AH"], an: ["AH", "N"], i: ["AY"],
  you: ["Y", "UW"], are: ["AA", "R"], is: ["IH", "Z"], this: ["DH", "IH", "S"], that: ["DH", "AE", "T"], what: ["W", "AH", "T"],
  come: ["K", "AH", "M"], here: ["HH", "IH", "R"], going: ["G", "OW", "IH", "NG"], welcome: ["W", "EH", "L", "K", "AH", "M"],
  everyone: ["EH", "V", "R", "IY", "W", "AH", "N"], today: ["T", "AH", "D", "EY"], good: ["G", "UH", "D"], morning: ["M", "AO", "R", "N", "IH", "NG"],
  night: ["N", "AY", "T"], love: ["L", "AH", "V"], thank: ["TH", "AE", "NG", "K"], thanks: ["TH", "AE", "NG", "K", "S"],
  please: ["P", "L", "IY", "Z"], sorry: ["S", "AA", "R", "IY"], yes: ["Y", "EH", "S"], no: ["N", "OW"], okay: ["OW", "K", "EY"],
  ok: ["OW", "K", "EY"], wow: ["W", "AW"], oh: ["OW"], hey: ["HH", "EY"], hi: ["HH", "AY"], whoa: ["W", "OW"],
  one: ["W", "AH", "N"], two: ["T", "UW"], three: ["TH", "R", "IY"], four: ["F", "AO", "R"], five: ["F", "AY", "V"],
  six: ["S", "IH", "K", "S"], seven: ["S", "EH", "V", "AH", "N"], eight: ["EY", "T"], nine: ["N", "AY", "N"], ten: ["T", "EH", "N"],
  said: ["S", "EH", "D"], says: ["S", "EH", "Z"], know: ["N", "OW"], knew: ["N", "UW"], through: ["TH", "R", "UW"],
  though: ["DH", "OW"], thought: ["TH", "AO", "T"], water: ["W", "AO", "T", "ER"], people: ["P", "IY", "P", "AH", "L"],
  children: ["CH", "IH", "L", "D", "R", "AH", "N"], because: ["B", "IH", "K", "AH", "Z"], answer: ["AE", "N", "S", "ER"],
  hour: ["AW", "ER"], honest: ["AA", "N", "AH", "S", "T"], island: ["AY", "L", "AH", "N", "D"], knight: ["N", "AY", "T"],
  write: ["R", "AY", "T"], wrong: ["R", "AO", "NG"], psychology: ["S", "AY", "K", "AA", "L", "AH", "JH", "IY"],
  beautiful: ["B", "Y", "UW", "T", "AH", "F", "AH", "L"], different: ["D", "IH", "F", "ER", "AH", "N", "T"],
  important: ["IH", "M", "P", "AO", "R", "T", "AH", "N", "T"], question: ["K", "W", "EH", "S", "CH", "AH", "N"],
  friend: ["F", "R", "EH", "N", "D"], family: ["F", "AE", "M", "AH", "L", "IY"], school: ["S", "K", "UW", "L"],
  voice: ["V", "OY", "S"], boy: ["B", "OY"], girl: ["G", "ER", "L"], cowboy: ["K", "AW", "B", "OY"],
  scam: ["S", "K", "AE", "M"], wrong2: [], gold: ["G", "OW", "L", "D"], digger: ["D", "IH", "G", "ER"],
  killer: ["K", "IH", "L", "ER"], desert: ["D", "EH", "Z", "ER", "T"], mine: ["M", "AY", "N"], danger: ["D", "EY", "N", "JH", "ER"],
  dangerous: ["D", "EY", "N", "JH", "ER", "AH", "S"], dad: ["D", "AE", "D"], real: ["R", "IY", "AH", "L"],
  make: ["M", "EY", "K"], making: ["M", "EY", "K", "IH", "NG"], ate: ["EY", "T"], toothpaste: ["T", "UW", "TH", "P", "EY", "S", "T"],
  days: ["D", "EY", "Z"], chinese: ["CH", "AY", "N", "IY", "Z"], spy: ["S", "P", "AY"],
};
const DIGRAPHS: Array<[string, string[]]> = [
  ["tch", ["CH"]], ["dge", ["JH"]], ["eau", ["OW"]], ["igh", ["AY"]],
  ["ch", ["CH"]], ["sh", ["SH"]], ["th", ["TH"]], ["ph", ["F"]], ["wh", ["W"]], ["ck", ["K"]],
  ["ng", ["NG"]], ["qu", ["K", "W"]], ["ea", ["IY"]], ["ee", ["IY"]], ["ie", ["IY"]], ["oa", ["OW"]],
  ["ai", ["EY"]], ["ay", ["EY"]], ["ow", ["AW"]], ["ou", ["AW"]], ["oo", ["UW"]], ["au", ["AO"]],
  ["aw", ["AO"]], ["oi", ["OY"]], ["oy", ["OY"]], ["eu", ["UW"]], ["ew", ["UW"]], ["ue", ["UW"]],
  ["ui", ["UW"]], ["ar", ["AA", "R"]], ["er", ["ER"]], ["ir", ["ER"]], ["or", ["AO", "R"]], ["ur", ["ER"]],
  ["ough", ["AO"]], ["augh", ["AO"]],
];
const SINGLE: Record<string, string[]> = {
  a: ["AE"], b: ["B"], c: ["K"], d: ["D"], e: ["EH"], f: ["F"], g: ["G"], h: ["HH"], i: ["IH"], j: ["JH"], k: ["K"],
  l: ["L"], m: ["M"], n: ["N"], o: ["AA"], p: ["P"], q: ["K"], r: ["R"], s: ["S"], t: ["T"], u: ["AH"], v: ["V"],
  w: ["W"], x: ["K", "S"], y: ["Y"], z: ["Z"],
};
const LONG_VOWEL: Record<string, string> = { a: "EY", e: "IY", i: "AY", o: "OW", u: "UW" };
function g2pWord(rawWord: string): string[] {
  const word = rawWord.toLowerCase();
  const dictHit = EXCEPTIONS[word];
  if (dictHit && dictHit.length) return [...dictHit];
  let w = word;
  const out: string[] = [];
  // common suffix adjustments handled by main scan + post rules below
  let i = 0;
  while (i < w.length) {
    // silent-e long vowel: V C e# (handled when at vowel before final consonant+e)
    if (i + 2 === w.length - 1 && "aeiou".includes(w[i]!) && !"aeiou".includes(w[i + 1]!) && w[w.length - 1] === "e" && LONG_VOWEL[w[i]!]) {
      out.push(LONG_VOWEL[w[i]!]!); i++; continue;
    }
    let matched = false;
    for (const [grapheme, phs] of DIGRAPHS) {
      if (w.startsWith(grapheme, i)) {
        // 'th' voiced in common function words handled by exceptions; default voiceless
        out.push(...phs); i += grapheme.length; matched = true; break;
      }
    }
    if (matched) continue;
    const ch = w[i]!;
    if (ch === "y") { out.push(i === w.length - 1 || i === 0 ? "Y" : "IY"); i++; continue; }
    if (ch === "c" && w[i + 1] === "e") { out.push("S"); i++; continue; }
    if (ch === "c" && w[i + 1] === "i") { out.push("S"); i++; continue; }
    if (ch === "g" && (w[i + 1] === "e" || w[i + 1] === "i")) { out.push("JH"); i++; continue; }
    if (ch === "x") { out.push("K", "S"); i++; continue; }
    if (ch === "e" && i === w.length - 1 && i > 0) { i++; continue; } // silent final e
    const phs = SINGLE[ch];
    if (phs) out.push(...phs);
    i++;
  }
  // suffix cleanup: -es plural after sibilant -> IH Z ; -ed already roughly scans fine
  return out.length ? out : ["AH"];
}
export function graphemeToPhonemes(word: string): string[] {
  const clean = word.toLowerCase().replace(/[^a-z'-]/g, "").replace(/'/g, "");
  if (!clean) return [];
  return g2pWord(clean);
}
export const BANGLA_MAP: Record<string, string[]> = {
  "অ": ["AA"], "আ": ["AA"], "ই": ["IH"], "ঈ": ["IY"], "উ": ["UW"], "ঊ": ["UW"], "ঋ": ["R", "IH"], "এ": ["EY"], "ঐ": ["AY"], "ও": ["OW"], "ঔ": ["AW"],
  "ক": ["K"], "খ": ["K", "HH"], "গ": ["G"], "ঘ": ["G", "HH"], "ঙ": ["NG"],
  "চ": ["CH"], "ছ": ["CH", "HH"], "জ": ["JH"], "ঝ": ["JH"], "ঞ": ["NY"],
  "ট": ["T"], "ঠ": ["T", "HH"], "ড": ["D"], "ঢ": ["D", "HH"], "ণ": ["N"],
  "ত": ["T"], "থ": ["T", "HH"], "দ": ["D"], "ধ": ["D", "HH"], "ন": ["N"],
  "প": ["P"], "ফ": ["F"], "ব": ["B"], "ভ": ["B", "HH"], "ম": ["M"],
  "য": ["Y"], "র": ["R"], "ল": ["L"], "শ": ["SH"], "ষ": ["SH"], "স": ["S"], "হ": ["HH"],
  "ড়": ["R"], "য়": ["Y"], "ৎ": ["T"],
  "ং": ["NG"], "ঃ": ["HH"], "ঁ": ["NG"], "়": [],
};
const BANGLA_VOWEL_SIGNS: Record<string, string[]> = {
  "া": ["AA"], "ি": ["IH"], "ী": ["IY"], "ু": ["UW"], "ূ": ["UW"], "ৃ": ["R", "IH"], "ে": ["EY"], "ৈ": ["AY"], "ো": ["OW"], "ৌ": ["AW"],
};
const BANGLA_CONSONANTS = new Set(["ক", "খ", "গ", "ঘ", "ঙ", "চ", "ছ", "জ", "ঝ", "ঞ", "ট", "ঠ", "ড", "ঢ", "ণ", "ত", "থ", "দ", "ধ", "ন", "প", "ফ", "ব", "ভ", "ম", "য", "র", "ল", "শ", "ষ", "স", "হ", "ড়", "য়"]);
export interface BanglaG2POptions { dialect?: "standard" | "colloquial" }
export function banglaToPhonemes(text: string, opts: BanglaG2POptions = {}): string[] {
  const out: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const vowelSign = BANGLA_VOWEL_SIGNS[ch];
    if (vowelSign) { out.push(...vowelSign); continue; }
    if (ch === "্" || ch === "‌" || ch === "‍") continue;
    // Nukta combinations (decomposed য়/ড়/ঢ়): ড+় -> R, ঢ+় -> R+HH, য+় -> Y
    if ((ch === "ড" || ch === "ঢ" || ch === "য") && chars[i + 1] === "়") {
      const combined = ch === "ড" ? ["R"] : ch === "ঢ" ? ["R", "HH"] : ["Y"];
      out.push(...combined);
      const after = chars[i + 2];
      const afterIsSign = after !== undefined && BANGLA_VOWEL_SIGNS[after] !== undefined;
      const afterVirama = after === "্";
      const afterIsIndepVowel = after !== undefined && BANGLA_MAP[after] !== undefined && !BANGLA_CONSONANTS.has(after);
      const isFinal = i + 2 >= chars.length;
      if (!afterIsSign && !afterVirama && !afterIsIndepVowel && !(ch === "য" && isFinal)) out.push("AH");
      i++; // skip the nukta; loop increment moves to the following character
      continue;
    }
    const mapped = BANGLA_MAP[ch];
    if (mapped) {
      if (mapped[0] === "NY") out.push("N", "Y"); else out.push(...mapped);
      if (BANGLA_CONSONANTS.has(ch)) {
        const next = chars[i + 1];
        const nextIsVowelSign = next !== undefined && BANGLA_VOWEL_SIGNS[next] !== undefined;
        const nextIsVirama = next === "্";
        const nextIsIndepVowel = next !== undefined && BANGLA_MAP[next] !== undefined && !BANGLA_CONSONANTS.has(next) && next !== "ং" && next !== "ঃ" && next !== "ঁ";
        const isFinalGlide = ch === "য়" && i === chars.length - 1;
        if (!nextIsVowelSign && !nextIsVirama && !nextIsIndepVowel && !isFinalGlide) {
          // Medial inherent-vowel deletion (documented simplification of the
          // Standard Colloquial rule): delete when an earlier vowel exists,
          // the next consonant carries its own vowel sign, and this consonant
          // is a single onset (not preceded by virama). Covers আমরা/তোমরা,
          // রাজশাহী, সরকারি, আজকাল, খুলনা; retains অন্ধকার (cluster), কলম.
          const hasVowel = out.some((p) => isVowelPhoneme(p));
          const nextCh = chars[i + 1];
          const nextNext = chars[i + 2];
          const nextConsHasSign = nextCh !== undefined && BANGLA_CONSONANTS.has(nextCh) && nextNext === "া";
          const precededByVirama = chars[i - 1] === "্";
          const deleteInherent = hasVowel && nextConsHasSign && !precededByVirama;
          if (!deleteInherent) out.push("AH");
        }
      }
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      // mixed script: accumulate latin runs
      let j = i; let run = "";
      while (j < chars.length && /[a-zA-Z]/.test(chars[j]!)) { run += chars[j]; j++; }
      out.push(...graphemeToPhonemes(run));
      i = j - 1;
    }
  }
  if (opts.dialect === "colloquial") {
    // Standard Colloquial Bengali: word-final inherent vowel deletes when the
    // word already carries an earlier vowel nucleus (e.g. verb/noun endings).
    const vowelIdx = out.map((p, i) => (isVowelPhoneme(p) ? i : -1)).filter((i) => i >= 0);
    if (vowelIdx.length >= 2 && out[out.length - 1] === "AH") out.pop();
  }
  return out;
}
export function containsBangla(text: string): boolean { return /[\u0980-\u09FF]/.test(text); }
export type PronunciationDictionary = Record<string, string[]>;
export function parseDictionary(data: string): PronunciationDictionary {
  const trimmed = data.trim();
  if (trimmed.startsWith("{")) {
    const obj = JSON.parse(trimmed) as Record<string, string[] | string>;
    const out: PronunciationDictionary = {};
    for (const [k, v] of Object.entries(obj)) out[k.toLowerCase()] = (Array.isArray(v) ? v : String(v).split(/\s+/)).map((p) => p.replace(/\d/g, "").toUpperCase()).filter(Boolean);
    return out;
  }
  const out: PronunciationDictionary = {};
  for (const line of data.split(/\r?\n/)) {
    const t = line.trim(); if (!t || t.startsWith(";;;")) continue;
    const parts = t.split(/\s+/);
    const word = parts[0]!.replace(/\d+$/, "").toLowerCase();
    const phs = parts.slice(1).map((p) => p.replace(/\d/g, "").toUpperCase()).filter((p) => ARPABET_PHONEMES.includes(p as never) || p.length > 0);
    if (word && phs.length) out[word] = phs;
  }
  return out;
}
export function g2p(transcript: string, dictionary?: PronunciationDictionary, opts: G2POptions = {}): G2PResult {
  const phonemes: G2PPhoneme[] = [];
  const words: G2PWord[] = [];
  const tokens = transcript.match(/[\u0980-\u09FF]+|[\u0900-\u097F]+|[\u0600-\u06FF]+|[A-Za-z']+|[^A-Za-z\s]/g) ?? [];
  let wordIndex = 0;
  let pendingPunct = "";
  for (const tok of tokens) {
    if (/^[^A-Za-z\u0980-\u09FF\s]$/.test(tok)) { pendingPunct += tok; continue; }
    if (!/[A-Za-z\u0980-\u09FF]/.test(tok)) continue;
    const autoLang = detectWordLanguage(tok);
    const isBn = autoLang === "bn";
    const lang = autoLang !== "en" ? autoLang : (opts.lang ?? "en");
    let phs: string[];
    const dictHit = autoLang === "en" && lang === "en" ? dictionary?.[tok.toLowerCase()] : undefined;
    if (dictHit) phs = [...dictHit];
    else if (isBn) phs = banglaToPhonemes(tok, { dialect: opts.dialect });
    else if (autoLang !== "en") {
      const provider = getG2PProvider(autoLang);
      phs = provider ? provider.g2pWord(tok) : graphemeToPhonemes(tok);
    } else if (lang !== "en") {
      const provider = getG2PProvider(lang);
      phs = provider ? provider.g2pWord(tok) : graphemeToPhonemes(tok);
    } else phs = graphemeToPhonemes(tok);
    // stress: primary on first vowel nucleus
    let stressed = false;
    const startPh = phonemes.length;
    for (const ph of phs) {
      let stress: 0 | 1 | 2 = 0;
      if (isVowelPhoneme(ph) && !stressed) { stress = 1; stressed = true; }
      phonemes.push({ ph, wordIndex, stress });
    }
    words.push({ word: tok, phonemes: phs, startPh, punctuation: pendingPunct, lang });
    pendingPunct = "";
    wordIndex++;
  }
  return { phonemes, words };
}
export function countSyllables(phs: string[]): number { return phs.filter(isVowelPhoneme).length || 1; }
