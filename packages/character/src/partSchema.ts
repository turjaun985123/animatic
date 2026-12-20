import { z } from "zod";

/** Deep Part-Kit Character Builder schema — hands, heads, mouths, legs + template identity. */

export const PART_HEAD_SHAPES = ["round", "oval", "square", "heart", "pear", "chibi", "broad"] as const;
export type PartHeadShape = (typeof PART_HEAD_SHAPES)[number];

export const NOSE_STYLES = ["button", "bridge", "hook", "soft", "broad", "small"] as const;
export type NoseStyle = (typeof NOSE_STYLES)[number];

export const EAR_STYLES = ["round", "small", "pointed", "none"] as const;
export type EarStyle = (typeof EAR_STYLES)[number];

export const PART_HAIR_STYLES = [
  "side", "tuft", "ponytail", "bald", "hood", "bun", "curly", "long", "cap",
  "braid", "curtain", "fringe",
] as const;
export type PartHairStyle = (typeof PART_HAIR_STYLES)[number];

export const MOUTH_STYLES = ["classic", "soft", "wide", "pout", "bold", "thin"] as const;
export type MouthStyle = (typeof MOUTH_STYLES)[number];

export const MOUTH_CORNER_STYLES = ["neutral", "smile", "smirk", "frown"] as const;
export type MouthCornerStyle = (typeof MOUTH_CORNER_STYLES)[number];

export const PART_HAND_VARIANTS = ["five", "mitten"] as const;
export const HAND_POSE_NAMES = ["fist", "open", "point", "pinch", "grip", "thumbsUp", "peace", "relaxed"] as const;
export type HandPoseId = (typeof HAND_POSE_NAMES)[number];

export const CUFF_STYLES = ["none", "rolled", "buttoned", "wristband", "cuff"] as const;
export type CuffStyle = (typeof CUFF_STYLES)[number];

export const SLEEVE_LENGTHS = ["short", "threeQuarter", "long"] as const;
export type SleeveLength = (typeof SLEEVE_LENGTHS)[number];

export const FOOT_STYLES = ["shoe", "sneaker", "boot", "sandal", "loafer", "barefoot"] as const;
export type FootStyle = (typeof FOOT_STYLES)[number];

export const TROUSER_FITS = ["slim", "regular", "loose", "cuffed"] as const;
export type TrouserFit = (typeof TROUSER_FITS)[number];

export const STANCE_STYLES = ["neutral", "wide", "narrow"] as const;
export type StanceStyle = (typeof STANCE_STYLES)[number];

export const HeadPartSpecSchema = z.object({
  shape: z.enum(PART_HEAD_SHAPES).optional(),
  size: z.number().min(0.65).max(1.7).optional(),
  jawWidth: z.number().min(0.7).max(1.35).optional(),
  cheek: z.number().min(0).max(1).optional(),
  nose: z.enum(NOSE_STYLES).optional(),
  ears: z.enum(EAR_STYLES).optional(),
  hairStyle: z.enum(PART_HAIR_STYLES).optional(),
  hairVolume: z.number().min(0.75).max(1.55).optional(),
  eyeStyle: z.enum(["dot", "oval"]).optional(),
  ageLines: z.boolean().optional(),
}).strict();
export type HeadPartSpec = z.infer<typeof HeadPartSpecSchema>;

export const MouthPartSpecSchema = z.object({
  set: z.enum(["vis9", "vis15"]).optional(),
  style: z.enum(MOUTH_STYLES).optional(),
  width: z.number().min(0.7).max(1.5).optional(),
  thickness: z.number().min(0).max(1).optional(),
  corner: z.enum(MOUTH_CORNER_STYLES).optional(),
  lipColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).strict();
export type MouthPartSpec = z.infer<typeof MouthPartSpecSchema>;

export const HandPartSpecSchema = z.object({
  variant: z.enum(PART_HAND_VARIANTS).optional(),
  pose: z.enum(HAND_POSE_NAMES).optional(),
  poseL: z.enum(HAND_POSE_NAMES).optional(),
  poseR: z.enum(HAND_POSE_NAMES).optional(),
  fingerLength: z.number().min(0.7).max(1.5).optional(),
  palmWidth: z.number().min(0.8).max(1.4).optional(),
  cuff: z.enum(CUFF_STYLES).optional(),
  sleeve: z.enum(SLEEVE_LENGTHS).optional(),
  gloves: z.boolean().optional(),
}).strict();
export type HandPartSpec = z.infer<typeof HandPartSpecSchema>;

export const LegPartSpecSchema = z.object({
  footStyle: z.enum(FOOT_STYLES).optional(),
  stance: z.enum(STANCE_STYLES).optional(),
  legScale: z.number().min(0.78).max(1.3).optional(),
  footScale: z.number().min(0.8).max(1.4).optional(),
  trouserFit: z.enum(TROUSER_FITS).optional(),
  crease: z.boolean().optional(),
}).strict();
export type LegPartSpec = z.infer<typeof LegPartSpecSchema>;

export const PartCharacterSpecSchema = z.object({
  base: z.string().min(1).default("humanoid"),
  height: z.number().min(40).max(2000).optional(),
  outfit: z.enum(["shirt", "kurta", "panjabi", "sari", "robe", "jacket", "hoodie", "dress"]).optional(),
  accessories: z.array(z.string()).max(12).optional(),
  palette: z.record(z.string(), z.string()).optional(),
  head: HeadPartSpecSchema.optional(),
  mouth: MouthPartSpecSchema.optional(),
  hand: HandPartSpecSchema.optional(),
  leg: LegPartSpecSchema.optional(),
  build: z.enum(["slim", "average", "broad", "child", "elder"]).optional(),
  seed: z.union([z.number(), z.string()]).optional(),
}).strict();
export type PartCharacterSpec = z.infer<typeof PartCharacterSpecSchema>;

/** Full resolved defaults for each sub-system. */
export const DEFAULT_HEAD_PART: Required<Omit<HeadPartSpec, "ageLines">> & { ageLines: boolean } = {
  shape: "round", size: 1, jawWidth: 1, cheek: 0.35, nose: "soft", ears: "round",
  hairStyle: "side", hairVolume: 1, eyeStyle: "oval", ageLines: false,
};
export const DEFAULT_MOUTH_PART: Required<MouthPartSpec> = {
  set: "vis9", style: "soft", width: 1, thickness: 0.3, corner: "neutral", lipColor: "#8e3d46",
};
export const DEFAULT_HAND_PART: Required<Omit<HandPartSpec, "poseL" | "poseR">> & { poseL: HandPoseId; poseR: HandPoseId } = {
  variant: "five", pose: "relaxed", poseL: "relaxed", poseR: "relaxed",
  fingerLength: 1, palmWidth: 1, cuff: "none", sleeve: "threeQuarter", gloves: false,
};
export const DEFAULT_LEG_PART: Required<LegPartSpec> = {
  footStyle: "shoe", stance: "neutral", legScale: 1, footScale: 1, trouserFit: "regular", crease: true,
};

export const PART_CATALOG_DESCRIPTIONS = {
  headShapes: {
    round: "Balanced classic head", oval: "Tall gentle face", square: "Strong angular jaw", heart: "Wide temples tapering to a soft chin",
    pear: "Soft fuller jawline, narrow crown", chibi: "Big cute proportioned child face", broad: "Wide sturdy adult face",
  },
  mouthStyles: {
    classic: "Clean classic line + round interior", soft: "Warm rose-tinted lips with subtle gloss", wide: "Wide expressive smile arcs",
    pout: "Full rounded lips with stronger cupid's bow", bold: "Thick inked contour lips", thin: "Delicate minimalist lip line",
  },
  footStyles: {
    shoe: "Classic leather shoe", sneaker: "Sport sneaker with white midsole & laces", boot: "Ankle boot with thick sole & shaft",
    sandal: "Open sandals with straps", loafer: "Slip-on penny loafer", barefoot: "Bare foot with toes",
  },
} as const;
