import { ARPABET_PHONEMES } from "./g2p.js";

export interface MouthArt { jawOpen: number; lipWidth: number; lipRound: number; teethShow: number; tongueShow?: number }
export interface VisemeSetDef {
  name: string; visemes: string[];
  phonemeToViseme: Record<string, string>;
  art: Record<string, MouthArt>;
}
export const VISEME_9: VisemeSetDef = {
  name: "vis9",
  visemes: ["REST", "MBP", "AI", "E", "O", "U", "FV", "L", "DTS"],
  phonemeToViseme: {
    AA: "AI", AE: "AI", AH: "AI", AO: "O", AW: "O", AY: "AI", EH: "E", ER: "E", EY: "AI", IH: "E", IY: "E", OW: "O", OY: "O", UH: "U", UW: "U",
    B: "MBP", M: "MBP", P: "MBP", D: "DTS", T: "DTS", N: "DTS", S: "DTS", Z: "DTS", SH: "E", ZH: "E", CH: "E", JH: "DTS",
    F: "FV", V: "FV", TH: "FV", DH: "DTS", L: "L", R: "E", W: "U", Y: "E", HH: "E", K: "E", G: "E", NG: "DTS",
    PAU: "REST", SIL: "REST", "": "REST",
  },
  art: {
    REST: { jawOpen: 0.05, lipWidth: 0.5, lipRound: 0, teethShow: 0 },
    MBP: { jawOpen: 0, lipWidth: 0.55, lipRound: 0, teethShow: 0 },
    AI: { jawOpen: 0.85, lipWidth: 0.45, lipRound: 0.1, teethShow: 0.3 },
    E: { jawOpen: 0.35, lipWidth: 1, lipRound: 0, teethShow: 0.7 },
    O: { jawOpen: 0.55, lipWidth: 0.35, lipRound: 0.9, teethShow: 0.1 },
    U: { jawOpen: 0.3, lipWidth: 0.2, lipRound: 1, teethShow: 0 },
    FV: { jawOpen: 0.25, lipWidth: 0.7, lipRound: 0, teethShow: 0.8 },
    L: { jawOpen: 0.45, lipWidth: 0.6, lipRound: 0.1, teethShow: 0.6, tongueShow: 0.5 },
    DTS: { jawOpen: 0.3, lipWidth: 0.75, lipRound: 0, teethShow: 0.9 },
  },
};
export const VISEME_15: VisemeSetDef = {
  name: "vis15",
  visemes: ["REST", "MBP", "AI", "E", "I", "O", "OU", "U", "W", "FV", "L", "TH", "SZ", "R", "DTS"],
  phonemeToViseme: {
    AA: "AI", AE: "AI", AH: "AI", AO: "O", AW: "OU", AY: "AI", EH: "E", ER: "R", EY: "E", IH: "I", IY: "I", OW: "O", OY: "OU", UH: "U", UW: "U",
    B: "MBP", M: "MBP", P: "MBP", D: "DTS", T: "DTS", N: "DTS", S: "SZ", Z: "SZ", SH: "E", ZH: "R", CH: "E", JH: "DTS",
    F: "FV", V: "FV", TH: "TH", DH: "TH", L: "L", R: "R", W: "W", Y: "I", HH: "REST", K: "E", G: "E", NG: "DTS",
    PAU: "REST", SIL: "REST", "": "REST",
  },
  art: {
    REST: { jawOpen: 0.05, lipWidth: 0.5, lipRound: 0, teethShow: 0 },
    MBP: { jawOpen: 0, lipWidth: 0.55, lipRound: 0, teethShow: 0 },
    AI: { jawOpen: 0.9, lipWidth: 0.45, lipRound: 0.1, teethShow: 0.3 },
    E: { jawOpen: 0.35, lipWidth: 1, lipRound: 0, teethShow: 0.7 },
    I: { jawOpen: 0.22, lipWidth: 0.95, lipRound: 0, teethShow: 0.85 },
    O: { jawOpen: 0.55, lipWidth: 0.35, lipRound: 0.9, teethShow: 0.1 },
    OU: { jawOpen: 0.6, lipWidth: 0.3, lipRound: 0.95, teethShow: 0.15 },
    U: { jawOpen: 0.28, lipWidth: 0.2, lipRound: 1, teethShow: 0 },
    W: { jawOpen: 0.25, lipWidth: 0.25, lipRound: 0.95, teethShow: 0 },
    FV: { jawOpen: 0.25, lipWidth: 0.7, lipRound: 0, teethShow: 0.8 },
    L: { jawOpen: 0.45, lipWidth: 0.6, lipRound: 0.1, teethShow: 0.6, tongueShow: 0.6 },
    TH: { jawOpen: 0.35, lipWidth: 0.55, lipRound: 0, teethShow: 0.5, tongueShow: 0.7 },
    SZ: { jawOpen: 0.2, lipWidth: 0.8, lipRound: 0, teethShow: 0.95 },
    R: { jawOpen: 0.4, lipWidth: 0.4, lipRound: 0.6, teethShow: 0.2 },
    DTS: { jawOpen: 0.3, lipWidth: 0.75, lipRound: 0, teethShow: 0.9 },
  },
};
export function getVisemeSet(name: string): VisemeSetDef {
  if (name === "vis9" || name === "9" || name === "preston-blair" || name === "blair") return VISEME_9;
  if (name === "vis15" || name === "15" || name === "extended") return VISEME_15;
  throw new Error(`Unknown viseme set "${name}". Built-ins: vis9, vis15`);
}
export const VISEME_SETS: VisemeSetDef[] = [VISEME_9, VISEME_15];
export function phonemeToViseme(ph: string, set: VisemeSetDef): string {
  const key = ph.toUpperCase().replace(/\d/g, "");
  return set.phonemeToViseme[key] ?? "E";
}
export const IPA_TO_ARPA: Record<string, string> = {
  "a": "AA", "æ": "AE", "ɐ": "AH", "ɑ": "AA", "ɒ": "AA", "ɔ": "AO", "ʊ": "UH", "u": "UW", "ʉ": "UW", "ɨ": "IH", "ɪ": "IH", "i": "IY", "y": "IY",
  "e": "EH", "ɛ": "EH", "œ": "EH", "ɜ": "ER", "ə": "AH", "ɚ": "ER", "ɝ": "ER", "o": "OW",
  "p": "P", "b": "B", "t": "T", "d": "D", "k": "K", "ɡ": "G", "g": "G", "ʔ": "AH",
  "m": "M", "ŋ": "NG", "n": "N", "ɲ": "N", "ɴ": "NG",
  "f": "F", "v": "V", "θ": "TH", "ð": "DH", "s": "S", "z": "Z", "ʃ": "SH", "ʒ": "ZH", "ʂ": "SH", "ʐ": "ZH",
  "ç": "SH", "x": "K", "ɣ": "G", "h": "HH", "ɦ": "HH",
  "tʃ": "CH", "dʒ": "JH", "ts": "S", "dz": "Z",
  "l": "L", "r": "R", "ɾ": "R", "ɹ": "R", "ʁ": "R", "ɻ": "R",
  "w": "W", "j": "Y", "ʍ": "W",
  "aɪ": "AY", "aʊ": "AW", "ɔɪ": "OY", "eɪ": "EY", "oʊ": "OW",
};
const IPA_BILABIAL = new Set(["p", "b", "m", "ɸ", "β"]);
const IPA_LABIODENTAL = new Set(["f", "v"]);
const IPA_DENTAL = new Set(["θ", "ð"]);
const IPA_ALVEOLAR_SIB = new Set(["s", "z"]);
const IPA_ALVEOLAR = new Set(["t", "d", "n", "l", "r", "ɾ", "ɹ"]);
const IPA_POSTALV = new Set(["ʃ", "ʒ", "tʃ", "dʒ", "ʂ", "ʐ"]);
const IPA_VELAR = new Set(["k", "ɡ", "g", "ŋ", "x", "ɣ"]);
const IPA_VOWEL_CLASS: Record<string, string> = {
  i: "I", "ɪ": "I", "e": "E", "ɛ": "E", "æ": "AI", "a": "AI", "ɑ": "AI", "ɐ": "AI", "ə": "E", "ɜ": "R",
  "ʊ": "U", "u": "U", "ʉ": "U", "o": "O", "ɔ": "O", "ɒ": "O", "y": "I", "ø": "E", "œ": "E",
};
/** Language-agnostic fallback: map IPA place/manner features to a viseme class. */
export function ipaFeatureToViseme(ipa: string, set: VisemeSetDef): string {
  const seg = ipa.trim();
  const vowel = IPA_VOWEL_CLASS[seg];
  if (vowel) return set.visemes.includes(vowel) ? vowel : (vowel === "I" ? "E" : vowel);
  if (IPA_BILABIAL.has(seg)) return "MBP";
  if (IPA_LABIODENTAL.has(seg)) return "FV";
  if (IPA_DENTAL.has(seg)) return set.name === "vis15" ? "TH" : "FV";
  if (IPA_ALVEOLAR_SIB.has(seg)) return set.name === "vis15" ? "SZ" : "DTS";
  if (IPA_ALVEOLAR.has(seg)) return seg === "l" ? "L" : "DTS";
  if (IPA_POSTALV.has(seg)) return set.name === "vis15" ? "E" : "E";
  if (IPA_VELAR.has(seg)) return "E";
  if (seg === "w") return set.name === "vis15" ? "W" : "U";
  if (seg === "j" || seg === "ç" || seg === "ɲ") return set.name === "vis15" ? "I" : "E";
  if (seg === "h" || seg === "ɦ" || seg === "ʔ") return "REST";
  return "E";
}
export function ipaToViseme(ipa: string, set: VisemeSetDef): string {
  const key = ipa.trim();
  const direct = set.phonemeToViseme[key];
  if (direct) return direct;
  const arpa = IPA_TO_ARPA[key] ?? IPA_TO_ARPA[key.normalize("NFC")];
  if (arpa) return phonemeToViseme(arpa, set);
  // try longest-prefix diphthong/affricate match
  const keys = Object.keys(IPA_TO_ARPA).sort((a, b) => b.length - a.length);
  for (const k of keys) if (key.startsWith(k)) return phonemeToViseme(IPA_TO_ARPA[k]!, set);
  return ipaFeatureToViseme(key, set);
}
export function validateVisemeSet(set: VisemeSetDef): { ok: boolean; missing: string[]; problems: string[] } {
  const problems: string[] = []; const missing: string[] = [];
  for (const ph of ARPABET_PHONEMES) if (!set.phonemeToViseme[ph]) missing.push(ph);
  for (const v of set.visemes) if (!set.art[v]) problems.push(`viseme ${v} has no art`);
  for (const [ph, v] of Object.entries(set.phonemeToViseme)) if (!set.visemes.includes(v)) problems.push(`phoneme ${ph} maps to unknown viseme ${v}`);
  if (missing.length) problems.push(`missing ARPAbet coverage: ${missing.join(",")}`);
  return { ok: problems.length === 0, missing, problems };
}
export function defineVisemeSet(def: VisemeSetDef): VisemeSetDef {
  const v = validateVisemeSet(def);
  if (!v.ok) throw new Error(`Invalid viseme set "${def.name}": ${v.problems.join("; ")}`);
  return def;
}
export function visemeArt(viseme: string, set: VisemeSetDef): MouthArt {
  return set.art[viseme] ?? set.art["REST"] ?? { jawOpen: 0.05, lipWidth: 0.5, lipRound: 0, teethShow: 0 };
}
export function representativePhoneme(viseme: string): string {
  const map: Record<string, string> = { REST: "PAU", MBP: "M", AI: "AA", E: "EH", I: "IY", O: "OW", OU: "AW", U: "UW", W: "W", FV: "F", L: "L", TH: "TH", SZ: "S", R: "R", DTS: "T" };
  return map[viseme] ?? "EH";
}
export function mouthArtForViseme(viseme: string, setName = "vis9"): MouthArt { return visemeArt(viseme, getVisemeSet(setName)); }
