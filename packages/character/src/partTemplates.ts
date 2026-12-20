import type { CharacterDef } from "@animatic/core";
import { buildPartCharacter } from "./partBuilder.js";
import { PartCharacterSpecSchema, type PartCharacterSpec } from "./partSchema.js";

export interface CharacterTemplate {
  id: string;
  name: string;
  role: string;
  description: string;
  tags: string[];
  pitch: number;
  spec: PartCharacterSpec;
}

/** 12 rich Part-Kit character templates — each explicitly designs head, mouth, hand and leg parts. */
export const CHARACTER_TEMPLATES: CharacterTemplate[] = [
  {
    id: "haripada-babu-pro", name: "Haripada Babu (Pro)", role: "Retired head clerk",
    description: "Ivory panjabi with buttoned cuffs and placket, silver side hair, oval glasses, soft moustache, leather loafers and five-finger expressive hands.",
    tags: ["elder", "bangladesh", "clerk", "official"],
    pitch: 104,
    spec: {
      base: "haripada-babu", height: 270, outfit: "panjabi", build: "elder",
      accessories: ["glasses", "mustache"],
      head: { shape: "oval", nose: "bridge", hairStyle: "side", ageLines: true, ears: "round", jawWidth: 0.98 },
      mouth: { set: "vis15", style: "soft", width: 0.96, corner: "smile", lipColor: "#7d3b3b" },
      hand: { variant: "five", pose: "relaxed", cuff: "buttoned", sleeve: "long", palmWidth: 1.05 },
      leg: { footStyle: "loafer", trouserFit: "regular", footScale: 1.02 },
      palette: { panjabi: "#f1e5c7", shirt: "#f1e5c7", pants: "#e3d7ba", hair: "#7c7b72", shoe: "#4a3528", accent: "#c9973b" },
    },
  },
  {
    id: "ayesha-sari-pro", name: "Ayesha (Pro)", role: "School teacher",
    description: "Deep teal sari with golden woven pallu border, neat bun, bindi, gold earrings, five-finger grace hands and matching sandals.",
    tags: ["teacher", "sari", "bangladesh"],
    pitch: 168,
    spec: {
      base: "ayesha", height: 282, outfit: "sari", build: "average",
      accessories: ["bindi", "earrings", "necklace"],
      head: { shape: "oval", nose: "soft", hairStyle: "bun", hairVolume: 1.1, cheek: 0.45 },
      mouth: { set: "vis15", style: "soft", width: 1.04, corner: "smile", thickness: 0.45, lipColor: "#a83b4b" },
      hand: { variant: "five", pose: "open", cuff: "none", sleeve: "short", fingerLength: 1.05 },
      leg: { footStyle: "sandal", trouserFit: "slim", stance: "neutral" },
      palette: { sari: "#157e80", shirt: "#157e80", sariBorder: "#ffd166", pants: "#d4a45d", accent: "#ffd166", jewelry: "#fbbf24" },
    },
  },
  {
    id: "rafi-street-student", name: "Rafi (Pro)", role: "College student",
    description: "Sunny mustard shirt with rolled-up sleeves, deep green tapered trousers, fresh white-sole sneakers and lively hair tuft.",
    tags: ["student", "youth", "casual"],
    pitch: 184,
    spec: {
      base: "rafi", height: 258, outfit: "shirt", build: "slim",
      accessories: ["watch"],
      head: { shape: "round", nose: "small", hairStyle: "tuft", hairVolume: 1.2, cheek: 0.4 },
      mouth: { set: "vis9", style: "wide", width: 1.12, corner: "smile", lipColor: "#8b433c" },
      hand: { variant: "five", pose: "relaxed", cuff: "rolled", sleeve: "threeQuarter" },
      leg: { footStyle: "sneaker", trouserFit: "slim", stance: "wide" },
      palette: { shirt: "#e79a31", pants: "#315d4b", shoe: "#f8fafc", accent: "#315d4b" },
    },
  },
  {
    id: "nusrat-artist-coral", name: "Nusrat (Pro)", role: "Young illustrator",
    description: "Coral kurta with golden hem trim, blue churidar slim pants, strappy sandals, flowing ponytail with spring bones and open sketching hands.",
    tags: ["artist", "creative", "bangladesh"],
    pitch: 202,
    spec: {
      base: "nusrat", height: 228, outfit: "kurta", build: "slim",
      accessories: ["earrings", "scarf"],
      head: { shape: "heart", nose: "button", hairStyle: "ponytail", cheek: 0.55 },
      mouth: { set: "vis9", style: "pout", width: 1.0, corner: "smile", thickness: 0.52, lipColor: "#b44350" },
      hand: { variant: "five", pose: "open", cuff: "buttoned", sleeve: "threeQuarter", fingerLength: 1.06 },
      leg: { footStyle: "sandal", trouserFit: "slim" },
      palette: { kurta: "#df735e", shirt: "#df735e", pants: "#496c93", accent: "#ffd166", scarf: "#ffd166" },
    },
  },
  {
    id: "yamraj-commander", name: "Yamraj Commander", role: "Lord of reckoning",
    description: "Dramatic obsidian-crimson robe with golden collar, strong square jaw, hooked nose, imposing brow, horned crown silhouette and tall boots.",
    tags: ["mythology", "yamdoot", "commander", "villain"],
    pitch: 82,
    spec: {
      base: "humanoid", height: 292, outfit: "robe", build: "broad",
      accessories: ["mustache"],
      head: { shape: "square", nose: "hook", hairStyle: "hood", jawWidth: 1.12, cheek: 0.15 },
      mouth: { set: "vis15", style: "bold", width: 1.05, corner: "smirk", lipColor: "#4a2024" },
      hand: { variant: "five", pose: "grip", cuff: "cuff", sleeve: "long", palmWidth: 1.18 },
      leg: { footStyle: "boot", trouserFit: "loose", footScale: 1.15, stance: "wide" },
      palette: {
        skin: "#6b4c6e", hair: "#1a1022", robe: "#5c1028", shirt: "#7f1d1d", pants: "#221024", shoe: "#140d16",
        line: "#140a12", accent: "#f59e0b", hood: "#4c0d22", mustache: "#1a1022",
      },
    },
  },
  {
    id: "yamdoot-emissary", name: "Yamdoot Emissary", role: "Afterlife messenger",
    description: "Midnight blue emissary cloak with crimson sash, shaved/bald head with horns, dark intense brows, boots and heavy gauntlet hands.",
    tags: ["mythology", "yamdoot", "dark"],
    pitch: 96,
    spec: {
      base: "humanoid", height: 276, outfit: "robe", build: "broad",
      accessories: [],
      head: { shape: "broad", nose: "bridge", hairStyle: "bald", jawWidth: 1.18, ears: "pointed" },
      mouth: { set: "vis9", style: "bold", width: 1.0, corner: "frown", lipColor: "#351d28" },
      hand: { variant: "mitten", pose: "grip", cuff: "wristband", sleeve: "long", palmWidth: 1.3 },
      leg: { footStyle: "boot", trouserFit: "regular", footScale: 1.12 },
      palette: {
        skin: "#4f5d7c", robe: "#1d3557", shirt: "#1d3557", pants: "#15243b", shoe: "#0f172a",
        hair: "#0f172a", line: "#0b1220", accent: "#ef4444", cuff: "#ef4444",
      },
    },
  },
  {
    id: "modern-office-kerani", name: "Office Kerani", role: "Government desk officer",
    description: "Crisp sky-blue collared shirt, dark trousers with crease line, polished oxford shoes, glasses, side-part hair and pen-ready hands.",
    tags: ["office", "modern", "desk"],
    pitch: 132,
    spec: {
      base: "humanoid", height: 264, outfit: "shirt", build: "average",
      accessories: ["glasses"],
      head: { shape: "square", nose: "bridge", hairStyle: "side", jawWidth: 1.02 },
      mouth: { set: "vis15", style: "thin", width: 0.92, corner: "neutral", thickness: 0.2 },
      hand: { variant: "five", pose: "pinch", cuff: "buttoned", sleeve: "long" },
      leg: { footStyle: "shoe", trouserFit: "slim", crease: true },
      palette: { shirt: "#60a5fa", pants: "#1e293b", shoe: "#1f1712", hair: "#1c1917", skin: "#c18c66", accent: "#1d4ed8" },
    },
  },
  {
    id: "rickshaw-puller-rustam", name: "Rustam (Rickshaw Puller)", role: "Strong street puller",
    description: "Rolled-sleeve mint shirt, short brown lungi/rolled trousers, open sandals, sun-tanned skin, cheerful wide grin and strong open hands.",
    tags: ["street", "dhaka", "worker"],
    pitch: 118,
    spec: {
      base: "humanoid", height: 266, outfit: "kurta", build: "broad",
      accessories: ["scarf", "mustache"],
      head: { shape: "broad", nose: "broad", hairStyle: "tuft", jawWidth: 1.1, cheek: 0.5 },
      mouth: { set: "vis9", style: "wide", width: 1.18, corner: "smile", lipColor: "#6f3531" },
      hand: { variant: "five", pose: "grip", cuff: "rolled", sleeve: "short", palmWidth: 1.2, fingerLength: 0.95 },
      leg: { footStyle: "sandal", trouserFit: "loose", footScale: 1.08 },
      palette: { kurta: "#99f6e4", shirt: "#99f6e4", pants: "#78350f", skin: "#9c643f", hair: "#1c1917", scarf: "#ef4444", shoe: "#5c3a21" },
    },
  },
  {
    id: "bua-grandmother", name: "Bua (Grandmother)", role: "Loving grandmother",
    description: "Sage green cotton sari with yellow border, warm grey bun, round glasses, soft smile lines and gentle mitten-soft hands.",
    tags: ["elder", "family", "sari"],
    pitch: 152,
    spec: {
      base: "humanoid", height: 246, outfit: "sari", build: "elder",
      accessories: ["glasses", "bindi"],
      head: { shape: "round", nose: "button", hairStyle: "bun", ageLines: true, cheek: 0.65 },
      mouth: { set: "vis9", style: "soft", width: 0.96, corner: "smile", lipColor: "#8d4a4f" },
      hand: { variant: "mitten", pose: "relaxed", cuff: "none", sleeve: "short", palmWidth: 1.05 },
      leg: { footStyle: "sandal", trouserFit: "regular", footScale: 0.96 },
      palette: { sari: "#4d7c4d", shirt: "#4d7c4d", sariBorder: "#facc15", pants: "#4b5563", hair: "#b5b3ad", skin: "#a87352", bindi: "#dc2626" },
    },
  },
  {
    id: "chhotu-schoolkid", name: "Chhotu (Schoolkid)", role: "Lively schoolchild",
    description: "Chibi proportions with oversized round head, curly dark hair, button nose, bright sky-blue panjabi tunic and chunky star sneakers.",
    tags: ["child", "kid", "cute"],
    pitch: 240,
    spec: {
      base: "humanoid", height: 188, outfit: "shirt", build: "child",
      accessories: [],
      head: { shape: "chibi", size: 1.28, nose: "button", hairStyle: "curly", cheek: 0.85, jawWidth: 0.92 },
      mouth: { set: "vis9", style: "soft", width: 1.1, corner: "smile", lipColor: "#b84d52" },
      hand: { variant: "five", pose: "open", cuff: "rolled", sleeve: "long", fingerLength: 0.88, palmWidth: 0.95 },
      leg: { footStyle: "sneaker", trouserFit: "regular", footScale: 1.14 },
      palette: { shirt: "#38bdf8", pants: "#1e3a8a", shoe: "#ef4444", hair: "#1f1612", accent: "#facc15" },
    },
  },
  {
    id: "raja-velvet-villain", name: "Raja (Velvet Villain)", role: "Stage melodrama antagonist",
    description: "Deep crimson velvet robe, swept dark locks, dramatic curled moustache, pointed beard shadow, ruby boots and pinching monologue hands.",
    tags: ["villain", "drama", "theater"],
    pitch: 110,
    spec: {
      base: "humanoid", height: 278, outfit: "robe", build: "broad",
      accessories: ["mustache", "beard"],
      head: { shape: "square", nose: "hook", hairStyle: "curtain", hairVolume: 1.2, jawWidth: 1.05 },
      mouth: { set: "vis15", style: "bold", width: 1.06, corner: "smirk", lipColor: "#5b1d2a" },
      hand: { variant: "five", pose: "pinch", cuff: "cuff", sleeve: "long", fingerLength: 1.15 },
      leg: { footStyle: "boot", trouserFit: "slim", footScale: 1.12 },
      palette: { robe: "#7f1d1d", shirt: "#7f1d1d", pants: "#18181b", hair: "#141010", skin: "#bd8761", accent: "#fbbf24", shoe: "#2a0a12" },
    },
  },
  {
    id: "nadia-hoodie-sprinter", name: "Nadia (Hoodie Sprinter)", role: "Street parkour athlete",
    description: "Charcoal pullover hoodie with cyan strings, fingerless-look skin palms with wristbands, slim joggers and high-contrast running sneakers.",
    tags: ["sport", "modern", "parkour"],
    pitch: 190,
    spec: {
      base: "humanoid", height: 238, outfit: "hoodie", build: "average",
      accessories: [],
      head: { shape: "oval", nose: "small", hairStyle: "cap", jawWidth: 0.96 },
      mouth: { set: "vis15", style: "thin", width: 1.05, corner: "smirk", lipColor: "#9c474e" },
      hand: { variant: "five", pose: "thumbsUp", cuff: "wristband", sleeve: "long", palmWidth: 0.94 },
      leg: { footStyle: "sneaker", trouserFit: "slim", stance: "wide" },
      palette: { hoodie: "#27272a", shirt: "#27272a", cap: "#22d3ee", pants: "#3f3f46", shoe: "#22d3ee", accent: "#22d3ee", hair: "#18181b" },
    },
  },
];

export function getCharacterTemplate(id: string): CharacterTemplate | undefined {
  return CHARACTER_TEMPLATES.find((t) => t.id === id);
}

export function requireCharacterTemplate(id: string): CharacterTemplate {
  const hit = getCharacterTemplate(id);
  if (!hit) {
    throw new Error(`Unknown character template "${id}". Available: ${CHARACTER_TEMPLATES.map((t) => t.id).join(", ")}`);
  }
  return hit;
}

/** Build a character def from a template id with optional spec overrides (validated). */
export function buildCharacterFromTemplate(id: string, overrides: Partial<PartCharacterSpec> = {}): CharacterDef {
  const t = requireCharacterTemplate(id);
  const merged: PartCharacterSpec = PartCharacterSpecSchema.parse({ ...t.spec, ...overrides });
  return buildPartCharacter(merged);
}
