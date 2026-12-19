import { buildHumanoid, type CharacterOptions } from "@animatic/rig";
import type { CharacterDef } from "@animatic/core";
export { buildStickman, buildBlob, buildHumanoid, buildCharacter, CHARACTER_PRESETS, type CharacterOptions, type CharacterPreset } from "@animatic/rig";

/** Local-first character starters inspired by everyday life in Bangladesh. */
export const BANGLADESHI_CHARACTER_PRESETS = [
  { id: "haripada-babu", name: "Haripada Babu", role: "Retired clerk", description: "Gentle older clerk in an ivory panjabi, with silver side-parted hair and a neat moustache." },
  { id: "ayesha", name: "Ayesha", role: "Teacher", description: "Warm, confident teacher in a teal sari with a bright woven border." },
  { id: "rafi", name: "Rafi", role: "Student", description: "Curious teen in a sunny mustard shirt and deep green trousers." },
  { id: "nusrat", name: "Nusrat", role: "Young artist", description: "Playful young artist in a coral salwar kameez with a lively ponytail." },
] as const;
export type BangladeshiCharacterId = (typeof BANGLADESHI_CHARACTER_PRESETS)[number]["id"];

const DESIGNS: Record<BangladeshiCharacterId, { height: number; colors: Record<string, string>; params: Record<string, unknown>; options: Partial<CharacterOptions> }> = {
  "haripada-babu": {
    height: 270,
    colors: { skin: "#9b684b", shirt: "#f1e5c7", kurta: "#f1e5c7", pants: "#394653", hair: "#77776d", mustache: "#77776d", shoe: "#332c28", line: "#332a28" },
    params: { outfit: "kurta", hairStyle: "side", mustache: true, glasses: true, ageLines: true },
    options: { headScale: 1.08, shoulderScale: 1.03 },
  },
  ayesha: {
    height: 282,
    colors: { skin: "#a96e4b", shirt: "#157e80", sari: "#157e80", sariBorder: "#ffd166", pants: "#d4a45d", hair: "#29231f", shoe: "#49352b", line: "#2c2521" },
    params: { outfit: "sari", hairStyle: "side" },
    options: { headScale: 1.02, shoulderScale: 0.96, armScale: 0.96 },
  },
  rafi: {
    height: 256,
    colors: { skin: "#b9784e", shirt: "#e79a31", pants: "#315d4b", hair: "#29231f", shoe: "#49352b", line: "#2c2521" },
    params: { outfit: "shirt", hairStyle: "tuft" },
    options: { headScale: 1.03, torsoScale: 0.96, legScale: 1.04 },
  },
  nusrat: {
    height: 224,
    colors: { skin: "#bd805a", shirt: "#df735e", pants: "#496c93", hair: "#211d1d", shoe: "#49352b", line: "#2c2521" },
    params: { outfit: "kurta", hairStyle: "ponytail" },
    options: { headScale: 1.12, shoulderScale: 0.88, armScale: 0.88 },
  },
};

export class CharacterPresetError extends Error {
  readonly code = "CHARACTER_PRESET_UNKNOWN";
  constructor(id: string) {
    super(`Unknown Bangladeshi character preset "${id}". Available presets: ${Object.keys(DESIGNS).join(", ")}.`);
    this.name = "CharacterPresetError";
  }
}

export function buildBangladeshiCharacter(id: BangladeshiCharacterId, overrides: Partial<CharacterOptions> = {}): CharacterDef {
  const design = DESIGNS[id];
  if (!design) throw new CharacterPresetError(String(id));
  const def = buildHumanoid({ ...design.options, ...overrides, height: overrides.height ?? design.height, colors: { ...design.colors, ...overrides.colors } });
  def.params = { ...def.params, ...design.params };
  return def;
}
