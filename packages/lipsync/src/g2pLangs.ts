import { graphemeToPhonemes, isVowelPhoneme } from "./g2p.js";

export interface G2PProvider { lang: string; label: string; g2pWord(word: string): string[] }
const providers = new Map<string, G2PProvider>();
export function registerG2PProvider(provider: G2PProvider): void { providers.set(provider.lang.toLowerCase(), provider); }
export function getG2PProvider(lang: string): G2PProvider | undefined { return providers.get(lang.toLowerCase()); }
export function listG2PLanguages(): string[] { return [...providers.keys()]; }
// ---------- Hindi (Devanagari), same Indic structure as Bangla ----------
const HI_VOWELS: Record<string, string[]> = {
  "अ": ["AH"], "आ": ["AA"], "इ": ["IH"], "ई": ["IY"], "उ": ["UW"], "ऊ": ["UW"], "ऋ": ["R", "IH"], "ए": ["EY"], "ऐ": ["AY"], "ओ": ["OW"], "औ": ["AW"],
};
const HI_SIGNS: Record<string, string[]> = {
  "ा": ["AA"], "ि": ["IH"], "ी": ["IY"], "ु": ["UW"], "ू": ["UW"], "ृ": ["R", "IH"], "े": ["EY"], "ै": ["AY"], "ो": ["OW"], "ौ": ["AW"],
};
const HI_CONS: Record<string, string[]> = {
  "क": ["K"], "ख": ["K", "HH"], "ग": ["G"], "घ": ["G", "HH"], "ङ": ["NG"],
  "च": ["CH"], "छ": ["CH", "HH"], "ज": ["JH"], "झ": ["JH", "HH"], "ञ": ["N", "Y"],
  "ट": ["T"], "ठ": ["T", "HH"], "ड": ["D"], "ढ": ["D", "HH"], "ण": ["N"],
  "त": ["T"], "थ": ["T", "HH"], "द": ["D"], "ध": ["D", "HH"], "न": ["N"],
  "प": ["P"], "फ": ["F"], "ब": ["B"], "भ": ["B", "HH"], "म": ["M"],
  "य": ["Y"], "र": ["R"], "ल": ["L"], "व": ["V"], "श": ["SH"], "ष": ["SH"], "स": ["S"], "ह": ["HH"],
  "ड़": ["R"], "ढ़": ["R", "HH"],
};
const HI_SET = new Set(Object.keys(HI_CONS));
export function hindiToPhonemes(text: string): string[] {
  const out: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const sign = HI_SIGNS[ch];
    if (sign) { out.push(...sign); continue; }
    if (ch === "्" || ch === "‌" || ch === "‍") continue;
    if (ch === "ं" || ch === "ँ") { out.push("NG"); continue; }
    if (ch === "ः") { out.push("HH"); continue; }
    const v = HI_VOWELS[ch];
    if (v) { out.push(...v); continue; }
    const c = HI_CONS[ch];
    if (c) {
      out.push(...c);
      const next = chars[i + 1];
      const nextIsSign = next !== undefined && HI_SIGNS[next] !== undefined;
      const nextVirama = next === "्";
      if (HI_SET.has(ch) && !nextIsSign && !nextVirama) out.push("AH");
    }
  }
  return out;
}
// ---------- Spanish (regular orthography; seseo, yeísimo) ----------
export function spanishToPhonemes(word: string): string[] {
  const w = word.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const out: string[] = [];
  let i = 0;
  while (i < w.length) {
    const ch = w[i]!;
    const next = w[i + 1] ?? "";
    if (w.startsWith("ll", i)) { out.push("Y"); i += 2; continue; }
    if (w.startsWith("rr", i)) { out.push("R"); i += 2; continue; }
    if (w.startsWith("ch", i)) { out.push("CH"); i += 2; continue; }
    if (w.startsWith("qu", i) && "ei".includes(w[i + 2] ?? "")) { out.push("K"); i += 2; continue; }
    if (ch === "ñ") { out.push("N", "Y"); i++; continue; }
    if (ch === "h") { i++; continue; }
    if (ch === "c") { out.push("ei".includes(next) ? "S" : "K"); i++; continue; }
    if (ch === "g") { out.push("ei".includes(next) ? "HH" : "G"); i++; continue; }
    if (ch === "z" || ch === "v") { out.push(ch === "z" ? "S" : "B"); i++; continue; }
    if (ch === "y") { out.push(next && "aeiou".includes(next) ? "Y" : "IY"); i++; continue; }
    const map: Record<string, string> = { a: "AA", e: "EH", i: "IH", o: "OW", u: "UW", b: "B", d: "D", f: "F", j: "HH", k: "K", l: "L", m: "M", n: "N", p: "P", q: "K", r: "R", s: "S", t: "T", w: "W", x: "K", y: "Y" };
    const ph = map[ch];
    if (ph) out.push(ph);
    i++;
  }
  return out.filter(Boolean);
}
// ---------- French (basic digraph rules; documented subset) ----------
export function frenchToPhonemes(word: string): string[] {
  let w = word.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’-]/g, "");
  // silent final consonants (except c, r, f, l in many words — keep those)
  if (w.length > 2 && /[^crlf]$/.test(w) && !/[aeiouy]$/.test(w)) w = w.slice(0, -1);
  const out: string[] = [];
  let i = 0;
  const digraphs: Array<[string, string[]]> = [
    ["eau", ["OW"]], ["ou", ["UW"]], ["oi", ["W", "AA"]], ["ai", ["EH"]], ["ei", ["EH"]],
    ["au", ["OW"]], ["eu", ["UH"]], ["ch", ["SH"]], ["ph", ["F"]], ["gn", ["N", "Y"]],
    ["an", ["AA", "N"]], ["en", ["AA", "N"]], ["in", ["EH", "N"]], ["on", ["AO", "N"]], ["un", ["UH", "N"]],
    ["qu", ["K"]], ["ill", ["IY"]],
  ];
  while (i < w.length) {
    let matched = false;
    for (const [g, phs] of digraphs) {
      if (w.startsWith(g, i)) { out.push(...phs); i += g.length; matched = true; break; }
    }
    if (matched) continue;
    const ch = w[i]!;
    const next = w[i + 1] ?? "";
    if (ch === "c") { out.push("ei y".includes(next) || next === "e" || next === "i" || next === "y" ? "S" : "K"); i++; continue; }
    if (ch === "g") { out.push(next === "e" || next === "i" || next === "y" ? "ZH" : "G"); i++; continue; }
    if (ch === "h") { i++; continue; }
    if (ch === "y") { out.push("IY"); i++; continue; }
    const map: Record<string, string> = { a: "AA", e: "EH", i: "IH", o: "OW", u: "UW", b: "B", d: "D", f: "F", j: "ZH", k: "K", l: "L", m: "M", n: "N", p: "P", r: "R", s: "S", t: "T", v: "V", w: "W", z: "Z", x: "K", "ç": "S" };
    const ph = map[ch];
    if (ph) out.push(ph);
    i++;
  }
  return out;
}
// ---------- Arabic (consonantal skeleton; short vowels mostly unwritten) ----------
const AR_MAP: Record<string, string[]> = {
  "ا": ["AA"], "ب": ["B"], "ت": ["T"], "ث": ["TH"], "ج": ["JH"], "ح": ["HH"], "خ": ["K", "HH"],
  "د": ["D"], "ذ": ["DH"], "ر": ["R"], "ز": ["Z"], "س": ["S"], "ش": ["SH"], "ص": ["S"], "ض": ["D"],
  "ط": ["T"], "ظ": ["DH"], "ع": ["AA"], "غ": ["G"], "ف": ["F"], "ق": ["K"], "ك": ["K"], "ل": ["L"],
  "م": ["M"], "ن": ["N"], "ه": ["HH"], "و": ["UW"], "ي": ["IY"], "ة": ["AH"], "آ": ["AA"], "ى": ["AA"],
};
export function arabicToPhonemes(text: string): string[] {
  const out: string[] = [];
  for (const ch of [...text]) {
    if (/[\u064B-\u0652]/.test(ch)) {
      // optional short vowel signs when written
      const map: Record<string, string> = { "َ": "AH", "ُ": "UH", "ِ": "IH" };
      const v = map[ch];
      if (v) out.push(v);
      continue;
    }
    const ph = AR_MAP[ch];
    if (ph) out.push(...ph);
    else if (/[a-zA-Z]/.test(ch)) { /* mixed script handled by caller tokenization */ }
  }
  return out;
}
export function registerBuiltInG2PProviders(): void {
  registerG2PProvider({ lang: "hi", label: "Hindi (Devanagari)", g2pWord: hindiToPhonemes });
  registerG2PProvider({ lang: "es", label: "Spanish", g2pWord: spanishToPhonemes });
  registerG2PProvider({ lang: "fr", label: "French (basic)", g2pWord: frenchToPhonemes });
  registerG2PProvider({ lang: "ar", label: "Arabic", g2pWord: arabicToPhonemes });
}
registerBuiltInG2PProviders();
/** Per-word language-aware G2P using registered providers (en/bn handled by caller core). */
export function g2pWordForLanguage(word: string, lang: string): string[] {
  const provider = getG2PProvider(lang);
  if (provider) return provider.g2pWord(word);
  if (lang === "bn") return []; // handled by Bangla G2P in core
  return graphemeToPhonemes(word);
}
export { isVowelPhoneme };
