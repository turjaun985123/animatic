import type { CharacterDef } from "@animatic/core";
import { deg } from "@animatic/core";
import { attachHands, handPoseOffsets } from "@animatic/rig";
import { BANGLADESHI_CHARACTER_PRESETS, buildBangladeshiCharacter, buildCharacter, type BangladeshiCharacterId } from "@animatic/assets";
import {
  PartCharacterSpecSchema, HeadPartSpecSchema, MouthPartSpecSchema, HandPartSpecSchema, LegPartSpecSchema,
  DEFAULT_HEAD_PART, DEFAULT_MOUTH_PART, DEFAULT_HAND_PART, DEFAULT_LEG_PART,
  type PartCharacterSpec, type HeadPartSpec, type MouthPartSpec, type HandPartSpec, type LegPartSpec, type HandPoseId,
} from "./partSchema.js";
import { StudioCharacterError } from "./schema.js";

const BANGLADESHI_IDS = new Set<string>(BANGLADESHI_CHARACTER_PRESETS.map((p) => p.id));
const FINGER_RE = /_(finger\d+(_tip)?|thumb(_tip)?)$/;
function paramsOf(d: CharacterDef): Record<string, number> { return d.params as Record<string, number>; }
function pParam(p: Record<string, number>, k: string): number { return p[k] ?? 0; }

export interface ResolvedPartSpec {
  base: string; height: number; outfit: string; build: string;
  accessories: string[]; palette: Record<string, string>;
  head: typeof DEFAULT_HEAD_PART; mouth: typeof DEFAULT_MOUTH_PART;
  hand: typeof DEFAULT_HAND_PART; leg: typeof DEFAULT_LEG_PART;
}

const BASE_OUTFIT_DEFAULTS: Record<string, string> = {
  humanoid: "shirt", stickman: "shirt", blob: "shirt",
  "haripada-babu": "panjabi", ayesha: "sari", rafi: "shirt", nusrat: "kurta",
};

function mergeDefs<P extends object>(base: P, patch: Partial<P> | undefined): P {
  const out = { ...base };
  if (patch) {
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

function defaultHairForBase(base: string): (typeof DEFAULT_HEAD_PART)["hairStyle"] {
  switch (base) {
    case "haripada-babu": return "side";
    case "ayesha": return "bun";
    case "rafi": return "tuft";
    case "nusrat": return "ponytail";
    default: return "side";
  }
}

function defaultNoseForHead(shape: typeof DEFAULT_HEAD_PART.shape) {
  if (shape === "chibi") return "button" as const;
  if (shape === "square" || shape === "broad") return "bridge" as const;
  return "soft" as const;
}

export function resolvePartSpec(specInput: PartCharacterSpec): ResolvedPartSpec {
  const parsed = PartCharacterSpecSchema.safeParse(specInput);
  if (!parsed.success) {
    const iss = parsed.error.issues[0];
    throw new StudioCharacterError("INVALID_PART_SPEC", `Invalid character part spec at ${iss?.path.join(".") || "spec"}: ${iss?.message ?? "invalid"}`);
  }
  const s = parsed.data;
  const headShape = s.head?.shape ?? DEFAULT_HEAD_PART.shape;
  const headBase: typeof DEFAULT_HEAD_PART = {
    ...DEFAULT_HEAD_PART,
    hairStyle: defaultHairForBase(s.base),
    nose: defaultNoseForHead(headShape),
  };
  const head = mergeDefs(headBase, s.head as HeadPartSpec | undefined);
  const mouth = mergeDefs(DEFAULT_MOUTH_PART, s.mouth as MouthPartSpec | undefined);
  const hand = mergeDefs(DEFAULT_HAND_PART, s.hand as HandPartSpec | undefined);
  const handFull = { ...hand, poseL: (s.hand?.poseL ?? s.hand?.pose ?? hand.pose) as HandPoseId, poseR: (s.hand?.poseR ?? s.hand?.pose ?? hand.pose) as HandPoseId };
  const leg = mergeDefs(DEFAULT_LEG_PART, s.leg as LegPartSpec | undefined);
  const height = s.height ?? (s.build === "child" ? 195 : s.base === "ayesha" ? 282 : s.base === "haripada-babu" ? 270 : s.base === "rafi" ? 256 : s.base === "nusrat" ? 224 : 250);
  return {
    base: s.base, height, outfit: s.outfit ?? BASE_OUTFIT_DEFAULTS[s.base] ?? "shirt",
    build: s.build ?? "average", accessories: [...(s.accessories ?? [])], palette: { ...s.palette },
    head, mouth, hand: handFull, leg,
  };
}

function resetFingerRestAngles(def: CharacterDef): void {
  const spread = [-0.32, -0.11, 0.11, 0.32];
  for (const b of def.rig.bones) {
    if (/_finger[0-3]$/.test(b.name)) {
      const idx = Number(b.name.slice(-1));
      b.rot = spread[Math.min(3, Math.max(0, idx))] ?? 0;
    } else if (/_finger[0-3]_tip$/.test(b.name)) b.rot = deg(8);
    else if (/(_finger0|_thumb)$/.test(b.name) && b.name.includes("_finger0")) b.rot = b.name.includes("mitten") ? 0 : 0;
    if (b.name.endsWith('_thumb')) b.rot = deg(-50);
    if (b.name.endsWith('_thumb_tip')) b.rot = deg(12);
  }
  // Mitten single finger bone rest
  for (const b of def.rig.bones) {
    if (b.name.endsWith("_finger0") && !def.rig.bones.some((x) => x.name === `${b.name}_tip`)) b.rot = 0;
  }
}

function applyHandPoseToRestBones(def: CharacterDef, handBone: string, pose: HandPoseId, variant: "five" | "mitten"): void {
  const offsets = handPoseOffsets(handBone, pose, 1, variant);
  for (const [bname, off] of Object.entries(offsets)) {
    const b = def.rig.bones.find((bb) => bb.name === bname);
    if (b && off?.rot !== undefined) b.rot = (b.rot ?? 0) + off.rot;
  }
}

function setHandRig(def: CharacterDef, variant: "five" | "mitten", poseL: HandPoseId, poseR: HandPoseId, fingerScale: number): void {
  def.rig.bones = def.rig.bones.filter((b) => !FINGER_RE.test(b.name));
  if (variant === "five") {
    attachHands(def, { variant: "five", fingerLength: def.height * 0.052 * fingerScale });
    resetFingerRestAngles(def);
    applyHandPoseToRestBones(def, def.roles["hand_L"] ?? "hand_L", poseL, "five");
    applyHandPoseToRestBones(def, def.roles["hand_R"] ?? "hand_R", poseR, "five");
  } else {
    // Compact rounded mitten thumb bone only (clean silhouette for soft mitten hands)
    const extraH = def.height * 0.055 * fingerScale;
    const hl = def.roles["hand_L"] ?? "hand_L", hr = def.roles["hand_R"] ?? "hand_R";
    for (const hn of [hl, hr]) {
      def.rig.bones.push({ name: `${hn}_thumb`, parent: hn, x: extraH * 0.35, y: extraH * 0.32, rot: deg(-55), length: extraH * 0.58 });
    }
  }
  def.params = { ...def.params, hands: variant };
}

function applyLegScaleToBones(def: CharacterDef, scale: number): void {
  if (Math.abs(scale - 1) < 1e-6) return;
  const legBones = new Set(["thigh_L", "shin_L", "thigh_R", "shin_R"]);
  for (const b of def.rig.bones) {
    if (legBones.has(b.name)) b.length = (b.length ?? 0) * scale;
    if (b.name === "hips") b.y = (b.y ?? -100) * scale;
  }
  const p = def.params as Record<string, unknown>;
  for (const k of ["legLen", "thigh", "shin"]) {
    if (typeof p[k] === "number") p[k] = (p[k] as number) * scale;
  }
}

function buildSkeletonBase(base: string, height: number, legScale: number, palette: Record<string, string>, seed?: number | string): CharacterDef {
  const buildMultiplier: Record<string, Partial<{ shoulderScale: number; torsoScale: number; armScale: number }>> = {};
  void buildMultiplier;
  const common = {
    height, legScale, colors: palette,
    ...(seed !== undefined ? { seed } : {}),
  };
  let def: CharacterDef;
  if (BANGLADESHI_IDS.has(base)) {
    def = buildBangladeshiCharacter(base as BangladeshiCharacterId, common);
    // Apply extra legScale relative to preset's own legScale so hips offset & thigh lengths align cleanly
  } else if (base === "humanoid" || base === "stickman" || base === "blob") {
    def = buildCharacter(base, common);
  } else {
    throw new StudioCharacterError("UNKNOWN_BASE", `Unknown character base "${base}". Use humanoid, stickman, blob, or ${BANGLADESHI_CHARACTER_PRESETS.map((p) => p.id).join(", ")}.`);
  }
  // Fix hip offset for presets where common legScale was not already applied? buildHumanoid handles legScale -> hips.y uses scaled legLen.
  void applyLegScaleToBones;
  return def;
}

/** Build a rich, deterministic Part-Kit character from head/mouth/hand/leg specs. */
export function buildPartCharacter(specInput: PartCharacterSpec): CharacterDef {
  const r = resolvePartSpec(specInput);
  const bScale = r.build === "child" ? 0.9 : r.build === "broad" ? 1.1 : r.build === "slim" ? 0.92 : 1;
  const def = buildSkeletonBase(r.base, r.height, r.leg.legScale, r.palette, specInput.seed);
  if (bScale !== 1 && r.base !== "haripada-babu") {
    // Shoulder width adjustment on bones for build silhouette without affecting preset identity
    for (const b of def.rig.bones) {
      if (b.name === "upperArm_L" || b.name === "upperArm_R") b.y = (b.y ?? 0) * bScale;
    }
  }

  // Hands (full finger skeleton with baked rest pose)
  setHandRig(def, r.hand.variant, r.hand.poseL, r.hand.poseR, r.hand.fingerLength);

  // Stance offsets on thigh rest angles (subtle, symmetric)
  for (const [side, sign] of [["L", -1], ["R", 1]] as const) {
    const th = def.rig.bones.find((b) => b.name === `thigh_${side}`);
    if (th) th.rot = (th.rot ?? Math.PI) + (r.leg.stance === "wide" ? sign * 0.11 : r.leg.stance === "narrow" ? -sign * 0.06 : 0);
  }
  // Foot scale on foot bones + params footLen
  const footBaseLen = def.height * 0.06;
  for (const side of ["L", "R"]) {
    const ft = def.rig.bones.find((b) => b.name === `foot_${side}`);
    if (ft) ft.length = footBaseLen * r.leg.footScale;
  }

  // Head size: scale headR param & head bone length consistently
  const headBone = def.rig.bones.find((b) => b.name === "head");
  const curR = typeof (def.params as Record<string, unknown>)["headR"] === "number" ? (def.params as Record<string, number>)["headR"]! : def.height * 0.088;
  const headR = curR * r.head.size * (r.head.shape === "chibi" ? 1.0 : 1.08);
  if (headBone) headBone.length = headR * 2.55;
  if (pParam(paramsOf(def), "limbWidth") < def.height * 0.058) (def.params as Record<string, unknown>)["limbWidth"] = def.height * 0.06;
  const h1 = def.rig.bones.find((b) => b.name === "hair1");
  if (h1 && headBone) h1.x = headBone.length * 0.62;
  for (const hn of ["hair1", "hair2", "hair3"]) {
    const hb = def.rig.bones.find((b) => b.name === hn);
    if (hb && r.head.size !== 1) hb.length = (hb.length ?? 10) * r.head.size;
  }
  if (def.kind === "stickman") def.lineWeight = Math.max(3, def.lineWeight);

  // Accessories mapping -> renderer params
  const acc = new Set(r.accessories);

  const p: Record<string, unknown> = {
    ...(def.params as Record<string, unknown>),
    partKit: true,
    outfit: r.outfit,
    hairStyle: r.head.hairStyle,
    headR,
    torsoWidth: (typeof (def.params as Record<string, unknown>)["torsoWidth"] === "number" ? (def.params as Record<string, number>)["torsoWidth"]! : r.height * 0.2),
    partHeadShape: r.head.shape,
    faceShape: r.head.shape === "oval" ? "oval" : r.head.shape === "square" ? "square" : "round",
    jawWidth: r.head.jawWidth,
    cheekFullness: r.head.cheek,
    noseStyle: r.head.nose,
    earStyle: r.head.ears,
    hairVolume: r.head.hairVolume,
    ageLines: r.head.ageLines,
    accessories: [...acc],
    glasses: acc.has("glasses"),
    mustache: acc.has("mustache"),
    beard: acc.has("beard"),
    gloves: r.hand.gloves,
    handVariant: r.hand.variant,
    handPoseL: r.hand.poseL,
    handPoseR: r.hand.poseR,
    palmWidth: r.hand.palmWidth,
    cuffStyle: r.hand.cuff,
    sleeveLength: r.hand.sleeve,
    footStyle: r.leg.footStyle,
    footScale: r.leg.footScale,
    trouserFit: r.leg.trouserFit,
    legCrease: r.leg.crease,
    stance: r.leg.stance,
    mouthStyle: r.mouth.style,
    mouthWidthMul: r.mouth.width,
    lipThickness: r.mouth.thickness,
    mouthCorner: r.mouth.corner,
  };
  def.params = p as typeof def.params;
  def.colors = {
    ...def.colors,
    lip: r.mouth.lipColor,
    ...(acc.has("turban") && !def.colors["turban"] ? { turban: def.colors["accent"] ?? "#f59e0b" } : {}),
    ...(acc.has("scarf") && !def.colors["scarf"] ? { scarf: def.colors["accent"] ?? "#e11d48" } : {}),
    ...(r.hand.gloves && !def.colors["glove"] ? { glove: "#374151" } : {}),
  };
  def.mouthSet = r.mouth.set;
  def.eyeStyle = r.head.eyeStyle;
  return def;
}

export interface PartCustomizationPatch {
  head?: HeadPartSpec; mouth?: MouthPartSpec; hand?: HandPartSpec; leg?: LegPartSpec;
  outfit?: string; accessories?: string[]; palette?: Record<string, string>;
}

/** Restyle part sub-systems of an existing Part-Kit character, preserving identity/transforms. */
export function customizePartCharacter(defInput: CharacterDef, patch: PartCustomizationPatch): CharacterDef {
  const def = JSON.parse(JSON.stringify(defInput)) as CharacterDef;
  const p = (def.params ?? {}) as Record<string, unknown>;
  const curOutfit = (patch.outfit ?? (p["outfit"] as string) ?? "shirt") as string;

  if (patch.head) {
    const v = HeadPartSpecSchema.parse(patch.head);
    const nextShape = v.shape ?? (p["partHeadShape"] as typeof DEFAULT_HEAD_PART.shape) ?? DEFAULT_HEAD_PART.shape;
    if (v.shape !== undefined) p["partHeadShape"] = v.shape;
    if (v.jawWidth !== undefined) p["jawWidth"] = v.jawWidth;
    if (v.cheek !== undefined) p["cheekFullness"] = v.cheek;
    if (v.nose !== undefined) p["noseStyle"] = v.nose;
    if (v.ears !== undefined) p["earStyle"] = v.ears;
    if (v.hairStyle !== undefined) p["hairStyle"] = v.hairStyle;
    if (v.hairVolume !== undefined) p["hairVolume"] = v.hairVolume;
    if (v.ageLines !== undefined) p["ageLines"] = v.ageLines;
    if (v.eyeStyle !== undefined) def.eyeStyle = v.eyeStyle;
    void nextShape;
    if (v.size !== undefined) {
      const hb = def.rig.bones.find((b) => b.name === "head");
      const curR = (p["headR"] as number) ?? def.height * 0.088;
      const nr = curR * v.size;
      p["headR"] = nr;
      if (hb) hb.length = nr * 2.55;
    }
  }
  if (patch.mouth) {
    const v = MouthPartSpecSchema.parse(patch.mouth);
    if (v.set !== undefined) def.mouthSet = v.set;
    if (v.style !== undefined) p["mouthStyle"] = v.style;
    if (v.width !== undefined) p["mouthWidthMul"] = v.width;
    if (v.thickness !== undefined) p["lipThickness"] = v.thickness;
    if (v.corner !== undefined) p["mouthCorner"] = v.corner;
    if (v.lipColor !== undefined) def.colors = { ...def.colors, lip: v.lipColor };
  }

  if (patch.hand) {
    const v = HandPartSpecSchema.parse(patch.hand);
    const variant = v.variant ?? (p["handVariant"] as "five" | "mitten") ?? "five";
    const poseL = v.poseL ?? v.pose ?? (p["handPoseL"] as HandPoseId) ?? "relaxed";
    const poseR = v.poseR ?? v.pose ?? (p["handPoseR"] as HandPoseId) ?? "relaxed";
    setHandRig(def, variant, poseL, poseR, v.fingerLength ?? 1);
    p["handVariant"] = variant;
    p["handPoseL"] = poseL; p["handPoseR"] = poseR; p["hands"] = variant;
    if (v.palmWidth !== undefined) p["palmWidth"] = v.palmWidth;
    if (v.cuff !== undefined) p["cuffStyle"] = v.cuff;
    if (v.sleeve !== undefined) p["sleeveLength"] = v.sleeve;
    if (v.gloves !== undefined) p["gloves"] = v.gloves;
  }

  if (patch.leg) {
    const v = LegPartSpecSchema.parse(patch.leg);
    if (v.legScale !== undefined) applyLegScaleToBones(def, v.legScale);
    if (v.footStyle !== undefined) p["footStyle"] = v.footStyle;
    if (v.trouserFit !== undefined) p["trouserFit"] = v.trouserFit;
    if (v.crease !== undefined) p["legCrease"] = v.crease;
    if (v.stance !== undefined) p["stance"] = v.stance;
    if (v.footScale !== undefined) {
      p["footScale"] = v.footScale;
      for (const side of ["L", "R"]) {
        const ft = def.rig.bones.find((b) => b.name === `foot_${side}`);
        if (ft) ft.length = def.height * 0.06 * v.footScale;
      }
    }
  }

  p["outfit"] = curOutfit;
  p["partKit"] = true;
  if (patch.accessories !== undefined) {
    p["accessories"] = [...new Set(patch.accessories)];
    p["glasses"] = patch.accessories.includes("glasses");
    p["mustache"] = patch.accessories.includes("mustache");
    p["beard"] = patch.accessories.includes("beard");
  }
  def.params = p as typeof def.params;
  def.colors = { ...def.colors, ...patch.palette };
  return def;
}
