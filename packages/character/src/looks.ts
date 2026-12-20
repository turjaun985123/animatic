import type { CharacterDef } from "@animatic/core";
import { buildStudioCharacter } from "./builder.js";
import { StudioCharacterError, type StudioCharacterSpec } from "./schema.js";

export interface StudioLook {
  id: string;
  name: string;
  role: string;
  description: string;
  tags: string[];
  spec: StudioCharacterSpec;
}

/** Curated studio looks — reusable, deterministic starting points for casting. */
export const STUDIO_LOOKS: StudioLook[] = [
  {
    id: "haripada-classic", name: "Haripada Babu", role: "Retired clerk",
    description: "Elder clerk in an ivory panjabi with silver side-parted hair, glasses and a neat moustache.",
    tags: ["elder", "everyday", "bangladesh"],
    spec: { base: "haripada-babu", outfit: "panjabi", hairStyle: "side", accessories: ["glasses", "mustache"], face: { shape: "oval", ageLines: true }, build: "elder", hands: "five", height: 270 },
  },
  {
    id: "ayesha-teacher", name: "Ayesha", role: "Teacher",
    description: "Warm teacher in a teal sari with gold border, bun, bindi, earrings and a necklace.",
    tags: ["teacher", "everyday", "bangladesh"],
    spec: { base: "ayesha", outfit: "sari", hairStyle: "bun", accessories: ["bindi", "earrings", "necklace"], build: "average", hands: "five", height: 282 },
  },
  {
    id: "rafi-student", name: "Rafi", role: "Student",
    description: "Curious student in a mustard shirt and green trousers with tousled tuft, glasses and a wrist watch.",
    tags: ["student", "everyday", "bangladesh"],
    spec: { base: "rafi", outfit: "shirt", hairStyle: "tuft", accessories: ["glasses", "watch"], build: "slim", hands: "five", height: 256 },
  },
  {
    id: "nusrat-artist", name: "Nusrat", role: "Young artist",
    description: "Playful artist in a coral kurta with a lively ponytail, earrings and a patterned scarf.",
    tags: ["artist", "playful", "bangladesh"],
    spec: { base: "nusrat", outfit: "kurta", hairStyle: "ponytail", accessories: ["earrings", "scarf"], build: "slim", hands: "five", height: 224 },
  },
  {
    id: "raja-villain", name: "Raja", role: "Melodrama villain",
    description: "Theatrical villain in a crimson robe with swept side hair, curled moustache, beard and watch chain.",
    tags: ["villain", "drama"],
    spec: {
      base: "humanoid", height: 270, outfit: "robe", hairStyle: "side", accessories: ["mustache", "watch"], build: "broad", hands: "five", face: { shape: "square" },
      palette: { skin: "#b9825c", hair: "#141414", shirt: "#7f1d1d", robe: "#7f1d1d", pants: "#1f2937", shoe: "#0b0b0b", line: "#1a1111", accent: "#f59e0b", mustache: "#141414", beard: "#141414" },
    },
  },
  {
    id: "bua-elder", name: "Bua", role: "Grandmother",
    description: "Kind grandmother in a soft green sari with a bun, reading glasses, bindi and a warm shawl.",
    tags: ["elder", "family", "bangladesh"],
    spec: {
      base: "humanoid", height: 246, outfit: "sari", hairStyle: "bun", accessories: ["glasses", "bindi", "earrings", "scarf"], build: "elder", hands: "five", face: { shape: "oval", ageLines: true },
      palette: { skin: "#a06d4c", hair: "#9ca3af", shirt: "#3f6212", sari: "#3f6212", sariBorder: "#facc15", pants: "#4b5563", scarf: "#f59e0b", shoe: "#3f2a1d", line: "#2a211b" },
    },
  },
  {
    id: "chhotu-child", name: "Chhotu", role: "Schoolchild",
    description: "Bright schoolchild in a sky-blue panjabi with curly hair and a school scarf, five-finger hands.",
    tags: ["child", "family", "bangladesh"],
    spec: {
      base: "humanoid", height: 190, outfit: "panjabi", hairStyle: "curly", accessories: ["scarf"], build: "child", hands: "five", face: { shape: "round" },
      palette: { skin: "#c58a60", hair: "#231815", shirt: "#38bdf8", panjabi: "#38bdf8", pants: "#334155", scarf: "#f97316", shoe: "#1e293b", line: "#22202a" },
    },
  },
  {
    id: "nadia-street", name: "Nadia", role: "Street footballer",
    description: "Energetic street footballer in a charcoal hoodie with a long braid, cap, gloves and watch.",
    tags: ["youth", "sport", "modern"],
    spec: {
      base: "humanoid", height: 236, outfit: "hoodie", hairStyle: "long", accessories: ["watch"], gloves: true, build: "average", hands: "five", face: { shape: "oval" },
      palette: { skin: "#b97f5a", hair: "#18181b", shirt: "#1f2937", hoodie: "#1f2937", pants: "#3f3f46", shoe: "#f8fafc", accent: "#22d3ee", glove: "#0f172a", line: "#111318" },
    },
  },
];

export function getStudioLook(id: string): StudioLook | undefined {
  return STUDIO_LOOKS.find((l) => l.id === id);
}
export function requireStudioLook(id: string): StudioLook {
  const look = getStudioLook(id);
  if (!look) {
    throw new StudioCharacterError("LOOK_NOT_FOUND", `Unknown studio look "${id}". Available: ${STUDIO_LOOKS.map((l) => l.id).join(", ")}.`);
  }
  return look;
}
/** Build a curated look with optional spec overrides (validated). */
export function buildStudioLook(id: string, overrides: Partial<StudioCharacterSpec> = {}): CharacterDef {
  const look = requireStudioLook(id);
  return buildStudioCharacter({ ...look.spec, ...overrides });
}
