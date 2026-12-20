import { z } from "zod";

/** Outfit families the renderer knows how to dress. */
export const OUTFITS = ["shirt", "kurta", "panjabi", "sari", "robe", "jacket", "hoodie", "dress"] as const;
export type OutfitId = (typeof OUTFITS)[number];

/** Hair styles: 4 legacy styles plus studio additions. */
export const HAIR_STYLES = ["side", "tuft", "ponytail", "bald", "hood", "bun", "curly", "long", "cap"] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

/** Accessories with renderer support. */
export const ACCESSORIES = [
  "glasses", "mustache", "beard", "earrings", "bindi", "necklace",
  "scarf", "turban", "watch", "apron",
] as const;
export type AccessoryId = (typeof ACCESSORIES)[number];

export const HANDS = ["mitten", "five"] as const;
export type HandsId = (typeof HANDS)[number];
export const BUILDS = ["slim", "average", "broad", "child", "elder"] as const;
export type BuildId = (typeof BUILDS)[number];
export const FACE_SHAPES = ["round", "oval", "square"] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];

export const PaletteSchema = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/, "palette keys must be identifiers"),
  z.string().regex(/^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\))$/, "palette values must be hex or rgb()/rgba() colors"),
);

export const FaceSpecSchema = z.object({
  shape: z.enum(FACE_SHAPES).optional(),
  ageLines: z.boolean().optional(),
  eyeStyle: z.enum(["dot", "oval"]).optional(),
}).strict();

export const StudioCharacterSpecSchema = z.object({
  base: z.string().min(1).optional(),
  height: z.number().positive().min(40).max(2000).optional(),
  outfit: z.enum(OUTFITS).optional(),
  hairStyle: z.enum(HAIR_STYLES).optional(),
  accessories: z.array(z.enum(ACCESSORIES)).max(12).optional(),
  hands: z.enum(HANDS).optional(),
  gloves: z.boolean().optional(),
  build: z.enum(BUILDS).optional(),
  face: FaceSpecSchema.optional(),
  palette: PaletteSchema.optional(),
  colors: PaletteSchema.optional(),
  seed: z.union([z.number(), z.string()]).optional(),
}).strict();
export type StudioCharacterSpec = z.infer<typeof StudioCharacterSpecSchema>;

/** Partial restyle patch applied onto an existing character definition. */
export const CharacterStylePatchSchema = z.object({
  outfit: z.enum(OUTFITS).optional(),
  hairStyle: z.enum(HAIR_STYLES).optional(),
  accessories: z.array(z.enum(ACCESSORIES)).max(12).optional(),
  hands: z.enum(HANDS).optional(),
  gloves: z.boolean().optional(),
  face: FaceSpecSchema.optional(),
  palette: PaletteSchema.optional(),
}).strict();
export type CharacterStylePatch = z.infer<typeof CharacterStylePatchSchema>;

export class StudioCharacterError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "StudioCharacterError";
    this.code = code;
  }
}
