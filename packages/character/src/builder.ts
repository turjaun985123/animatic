import type { CharacterDef } from "@animatic/core";
import type { CharacterOptions } from "@animatic/rig";
import {
  BANGLADESHI_CHARACTER_PRESETS, buildBangladeshiCharacter, buildCharacter, type BangladeshiCharacterId,
} from "@animatic/assets";
import { attachHands } from "@animatic/rig";
import {
  CharacterStylePatchSchema, StudioCharacterSpecSchema, StudioCharacterError,
  type CharacterStylePatch, type StudioCharacterSpec, type BuildId,
} from "./schema.js";

const BANGLADESHI_IDS = new Set(BANGLADESHI_CHARACTER_PRESETS.map((p) => p.id));
const STANDARD_DEFAULTS: Record<string, string> = {
  line: "#1f2430", skin: "#f2c29b", shirt: "#3b82f6", pants: "#374151", hair: "#3a2a1e", shoe: "#111827",
};
const BUILD_PROPORTIONS: Record<BuildId, Partial<CharacterOptions>> = {
  slim: { shoulderScale: 0.88, torsoScale: 0.97, armScale: 0.94 },
  average: {},
  broad: { shoulderScale: 1.16, torsoScale: 1.05, armScale: 1.06 },
  child: { headScale: 1.2, legScale: 0.88, torsoScale: 0.94, armScale: 0.88 },
  elder: { headScale: 1.04, legScale: 0.95, torsoScale: 0.97 },
};
const FINGER_BONE = /_(finger\d+(_tip)?|thumb(_tip)?)$/;

function cloneDef(def: CharacterDef): CharacterDef {
  return JSON.parse(JSON.stringify(def)) as CharacterDef;
}
function setHands(def: CharacterDef, hands: "mitten" | "five"): CharacterDef {
  def.rig.bones = def.rig.bones.filter((b) => !FINGER_BONE.test(b.name));
  if (hands === "five") attachHands(def, { variant: "five" });
  def.params = { ...def.params, hands };
  return def;
}
function outfitColor(fc: CharacterDef, outfit: string): string {
  const c = fc.colors;
  return c[outfit] ?? c["shirt"] ?? STANDARD_DEFAULTS["shirt"]!;
}
function applyStyle(def: CharacterDef, patch: CharacterStylePatch): CharacterDef {
  const p = { ...def.params };
  const colors = { ...def.colors };
  if (patch.palette) Object.assign(colors, patch.palette);
  if (patch.outfit) {
    p["outfit"] = patch.outfit;
    if (!colors[patch.outfit]) colors[patch.outfit] = outfitColor(def, patch.outfit);
    if (patch.outfit === "panjabi" && !colors["shirt"]) colors["shirt"] = colors[patch.outfit]!;
  }
  if (patch.hairStyle) p["hairStyle"] = patch.hairStyle;
  if (patch.gloves !== undefined) {
    p["gloves"] = patch.gloves;
    if (patch.gloves && !colors["glove"]) colors["glove"] = "#374151";
  }
  if (patch.accessories !== undefined) {
    const list = [...new Set(patch.accessories)];
    p["accessories"] = list;
    p["glasses"] = list.includes("glasses");
    p["mustache"] = list.includes("mustache");
    p["beard"] = list.includes("beard");
    if (list.includes("turban") && !colors["turban"]) colors["turban"] = colors["accent"] ?? "#f59e0b";
    if (list.includes("scarf") && !colors["scarf"]) colors["scarf"] = colors["accent"] ?? "#e11d48";
    if (!colors["jewelry"]) colors["jewelry"] = "#fbbf24";
  }
  if (patch.face) {
    if (patch.face.shape) p["faceShape"] = patch.face.shape;
    if (patch.face.ageLines !== undefined) p["ageLines"] = patch.face.ageLines;
    if (patch.face.eyeStyle) def.eyeStyle = patch.face.eyeStyle;
  }
  def.params = p;
  def.colors = colors;
  if (patch.hands) setHands(def, patch.hands);
  return def;
}

function baseCharacter(spec: StudioCharacterSpec): CharacterDef {
  const base = spec.base ?? "humanoid";
  const buildOpts = BUILD_PROPORTIONS[spec.build ?? "average"];
  const colors: Record<string, string> = { ...spec.palette, ...spec.colors };
  const options: CharacterOptions = {
    ...buildOpts,
    ...(spec.height !== undefined ? { height: spec.height } : {}),
    ...(spec.seed !== undefined ? { seed: spec.seed } : {}),
    ...(Object.keys(colors).length ? { colors } : {}),
  };
  if (BANGLADESHI_IDS.has(base as BangladeshiCharacterId)) return buildBangladeshiCharacter(base as BangladeshiCharacterId, options);
  if (base !== "humanoid" && base !== "stickman" && base !== "blob") {
    throw new StudioCharacterError("UNKNOWN_BASE", `Unknown character base "${base}". Use humanoid/stickman/blob or a Bangladeshi preset id.`);
  }
  return buildCharacter(base, { height: spec.height ?? 180, ...options });
}

/** Build a studio-styled character from a validated spec. Pure & deterministic. */
export function buildStudioCharacter(specInput: StudioCharacterSpec): CharacterDef {
  const parsed = StudioCharacterSpecSchema.safeParse(specInput);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StudioCharacterError("INVALID_CHARACTER_SPEC", `Invalid character spec at ${issue?.path.join(".") || "spec"}: ${issue?.message ?? "unknown error"}`);
  }
  const spec = parsed.data;
  const def = baseCharacter(spec);
  const patch: CharacterStylePatch = {
    ...(spec.outfit ? { outfit: spec.outfit } : {}),
    ...(spec.hairStyle ? { hairStyle: spec.hairStyle } : {}),
    ...(spec.accessories ? { accessories: spec.accessories } : {}),
    ...(spec.gloves !== undefined ? { gloves: spec.gloves } : {}),
    ...(spec.face ? { face: spec.face } : {}),
    ...(spec.colors || spec.palette ? { palette: { ...spec.palette, ...spec.colors } } : {}),
  };
  applyStyle(def, patch);
  setHands(def, spec.hands ?? "mitten");
  def.params = { ...def.params, studio: true };
  return def;
}

/** Restyle an existing character without changing rig identity/tracks. Returns a new definition. */
export function customizeCharacter(def: CharacterDef, patchInput: CharacterStylePatch): CharacterDef {
  const parsed = CharacterStylePatchSchema.safeParse(patchInput);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StudioCharacterError("INVALID_CHARACTER_PATCH", `Invalid style patch at ${issue?.path.join(".") || "patch"}: ${issue?.message ?? "unknown error"}`);
  }
  const next = cloneDef(def);
  applyStyle(next, parsed.data);
  next.params = { ...next.params, studio: true };
  return next;
}

export interface CharacterStyleSummary {
  kind: CharacterDef["kind"]; height: number; outfit: string | null; hairStyle: string | null;
  accessories: string[]; hands: string; gloves: boolean; faceShape: string | null;
  bones: number; springs: number; palette: string[];
}
export function summarizeCharacterStyle(def: CharacterDef): CharacterStyleSummary {
  const p = def.params as Record<string, unknown>;
  return {
    kind: def.kind, height: def.height,
    outfit: typeof p["outfit"] === "string" ? p["outfit"] : null,
    hairStyle: typeof p["hairStyle"] === "string" ? p["hairStyle"] : null,
    accessories: Array.isArray(p["accessories"]) ? [...(p["accessories"] as string[])] : [],
    hands: typeof p["hands"] === "string" ? p["hands"] : "mitten",
    gloves: p["gloves"] === true,
    faceShape: typeof p["faceShape"] === "string" ? p["faceShape"] : null,
    bones: def.rig.bones.length, springs: def.springs.length, palette: Object.keys(def.colors).sort(),
  };
}
