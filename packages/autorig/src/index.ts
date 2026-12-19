import { CharacterDefSchema, createScene, discreteTrack, scalarTrack, type CharacterDef, type BoneDef } from "@animatic/core";
import { frameToSvg } from "@animatic/render";
import { createHash } from "node:crypto";
import { z } from "zod";

export interface RigDoctorIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  fix: string;
}
export interface RigDoctorReport { ok: boolean; issues: RigDoctorIssue[] }

const REQUIRED_ROLES = [
  "root", "hips", "torso", "head",
  "upperArm_L", "forearm_L", "hand_L", "upperArm_R", "forearm_R", "hand_R",
  "thigh_L", "shin_L", "foot_L", "thigh_R", "shin_R", "foot_R",
] as const;

/** Validate structure and role coverage without mutating the character. */
export function doctorRig(character: CharacterDef): RigDoctorReport {
  const issues: RigDoctorIssue[] = [];
  const bones = character.rig.bones;
  const byName = new Map<string, BoneDef>();
  for (const bone of bones) {
    if (byName.has(bone.name)) issues.push({ code: "RIG_BONE_DUPLICATE", severity: "error", message: `Bone name "${bone.name}" is repeated.`, fix: `Rename one bone and update roles and parent references to keep every bone name unique.` });
    byName.set(bone.name, bone);
    if (![bone.x, bone.y, bone.rot, bone.length].every(Number.isFinite) || bone.length < 0) {
      issues.push({ code: "RIG_BONE_TRANSFORM_INVALID", severity: "error", message: `Bone "${bone.name}" has a non-finite transform or negative length.`, fix: `Set x, y, rot, and length to finite numbers; length must be zero or greater.` });
    }
    if (bone.parent && !bones.some((candidate) => candidate.name === bone.parent)) {
      issues.push({ code: "RIG_PARENT_MISSING", severity: "error", message: `Bone "${bone.name}" refers to missing parent "${bone.parent}".`, fix: `Add bone "${bone.parent}" or set "${bone.name}".parent to an existing bone.` });
    }
  }
  const roots = bones.filter((bone) => bone.parent === null);
  if (roots.length !== 1) issues.push({ code: "RIG_ROOT_COUNT", severity: "error", message: `Rig has ${roots.length} root bones; exactly one is required.`, fix: `Choose one root bone with parent null and connect every other bone beneath it.` });

  // Three-state walk identifies cycles even when the graph is disconnected.
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (name: string): void => {
    const s = state.get(name) ?? 0;
    if (s === 1) { issues.push({ code: "RIG_HIERARCHY_CYCLE", severity: "error", message: `Hierarchy contains a cycle at bone "${name}".`, fix: `Change one parent link in the cycle so following parents reaches the single root.` }); return; }
    if (s === 2) return;
    state.set(name, 1);
    const parent = byName.get(name)?.parent;
    if (parent && byName.has(parent)) visit(parent);
    state.set(name, 2);
  };
  for (const bone of bones) visit(bone.name);

  for (const role of REQUIRED_ROLES) {
    const name = character.roles[role];
    if (!name || !byName.has(name)) issues.push({ code: "RIG_ROLE_MISSING", severity: "error", message: `Required role "${role}" is not mapped to a bone.`, fix: `Map roles.${role} to an existing bone with that function, or add that bone and parent it into the rig.` });
  }
  const seenRoles = new Map<string, string>();
  for (const [role, name] of Object.entries(character.roles)) {
    if (!byName.has(name)) continue;
    const previous = seenRoles.get(name);
    if (previous && role !== "spine" && role !== "chest" && role !== "neck") issues.push({ code: "RIG_ROLE_COLLISION", severity: "warning", message: `Roles "${previous}" and "${role}" both map to "${name}".`, fix: `Map each distinct role to its own bone; keep aliases only for roles intentionally sharing a bone.` });
    else seenRoles.set(name, role);
  }
  // --- Spec RD checks (v3): coded, fixable, additive to the RIG_* checks above ---
  for (const role of REQUIRED_ROLES) {
    const name = character.roles[role];
    if (!name || !byName.has(name)) issues.push({ code: "RD001", severity: "error", message: `RD001 missing_role: required role "${role}" is not mapped to an existing bone.`, fix: `Map roles.${role} to an existing bone, or add the missing bone under its parent ${DEFAULT_PARENT[role] ?? "root"}.` });
  }
  {
    const byBone = new Map<string, string[]>();
    for (const [role, name] of Object.entries(character.roles)) {
      if (["spine", "chest", "neck"].includes(role)) continue; // intentional aliases
      const arr = byBone.get(name) ?? []; arr.push(role); byBone.set(name, arr);
    }
    for (const [name, sharing] of byBone) {
      if (sharing.length > 1) issues.push({ code: "RD002", severity: "error", message: `RD002 duplicate_role: bone "${name}" serves roles ${sharing.join(", ")}.`, fix: `Give each role its own bone (aliases spine/chest/neck may share intentionally).` });
    }
  }
  for (const bone of bones) {
    if (bone.name !== "root" && bone.length === 0) issues.push({ code: "RD005", severity: "warning", message: `RD005 bone_length_zero: bone "${bone.name}" has zero length.`, fix: `Set a positive length for "${bone.name}" (distance to its child joint).` });
    if (bone.length > character.height * 1.2) issues.push({ code: "RD006", severity: "warning", message: `RD006 bone_length_outlier: bone "${bone.name}" length ${bone.length.toFixed(1)} exceeds height*1.2.`, fix: `Shorten "${bone.name}" or increase character height so proportions stay plausible.` });
    if (bone.parent) {
      const parent = byName.get(bone.parent);
      if (parent && parent.length > 0 && Math.hypot(bone.x, bone.y) > parent.length * 2.2) {
        issues.push({ code: "RD003", severity: "warning", message: `RD003 pivot_far_from_joint: bone "${bone.name}" origin is far from parent "${bone.parent}".`, fix: `Move "${bone.name}" pivot onto the parent segment (offset local position by parent length along its direction).` });
      }
    }
  }
  if (!["vis9", "vis15"].includes(character.mouthSet)) issues.push({ code: "RD008", severity: "warning", message: `RD008 mouth_slot_missing_viseme: mouthSet "${character.mouthSet}" is not a known viseme set (vis9/vis15).`, fix: `Set mouthSet to "vis9" or "vis15" so all mouth slots have viseme art.` });
  if (!character.eyeStyle) issues.push({ code: "RD009", severity: "warning", message: `RD009 eye_slot_missing_state: eyeStyle is empty.`, fix: `Set eyeStyle (e.g. "oval" or "dot") so eye slots render all states.` });
  const limits = (character.params as Record<string, unknown>)["limits"] as Record<string, unknown> | undefined;
  if (!limits || !("forearm_L" in limits) || !("shin_L" in limits)) issues.push({ code: "RD013", severity: "warning", message: `RD013 angle_limits_missing: elbow/knee joint limits are not defined in params.limits.`, fix: `Add limits for forearm_L/R and shin_L/R (radians) to prevent hyperextension.` });
  return { ok: !issues.some((issue) => issue.severity === "error"), issues };
}

export class AutoRigInputError extends Error {
  readonly what = "SVG could not be converted into a character rig";
  readonly why: string;
  readonly fix: string;
  constructor(why: string, fix: string) { super(`${why} Fix: ${fix}`); this.name = "AutoRigInputError"; this.why = why; this.fix = fix; }
}

const KNOWN_ROLES = new Set<string>(REQUIRED_ROLES);
function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) found[m[1]!] = m[2] ?? m[3] ?? "";
  return found;
}
function roleFor(attrs: Record<string, string>): string | undefined {
  const role = attrs["data-role"] ?? attrs["id"];
  return role && KNOWN_ROLES.has(role) ? role : undefined;
}
const DEFAULT_PARENT: Partial<Record<(typeof REQUIRED_ROLES)[number], string>> = {
  hips: "root", torso: "hips", head: "torso",
  upperArm_L: "torso", forearm_L: "upperArm_L", hand_L: "forearm_L",
  upperArm_R: "torso", forearm_R: "upperArm_R", hand_R: "forearm_R",
  thigh_L: "hips", shin_L: "thigh_L", foot_L: "shin_L",
  thigh_R: "hips", shin_R: "thigh_R", foot_R: "shin_R",
};
function translatedPosition(transform: string | undefined, attrs: Record<string, string>): { x: number; y: number } {
  const m = transform?.match(/translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)/);
  const x = m ? Number(m[1]) : Number(attrs["data-x"] ?? 0);
  const y = m ? Number(m[2] ?? 0) : Number(attrs["data-y"] ?? 0);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new AutoRigInputError("A bone layer has invalid coordinates.", "Use finite translate(x y) values or finite data-x/data-y attributes.");
  return { x, y };
}

export interface AutoRigResult { character: CharacterDef; warnings: string[] }
/**
 * Deterministic named-layer SVG intake. Supported bones use <g id="head"
 * data-role="head" data-parent="torso" data-length="24"
 * transform="translate(x y)">. Coordinates are SVG document-space pixels; the importer
 * converts their offsets to Animatic's y-up rig coordinates. This deliberately
 * refuses to guess roles from arbitrary artwork.
 */
export function autoRigSvg(svg: string): AutoRigResult {
  if (!/<svg\b/i.test(svg)) throw new AutoRigInputError("Input is not an SVG document.", "Pass SVG text with an <svg> root element.");
  const layers: Array<{ id: string; role: string; parent: string | null; x: number; y: number; length: number; color?: string }> = [];
  for (const match of svg.matchAll(/<g\b([^>]*)>/gi)) {
    const attrs = attributes(match[1] ?? "");
    const role = roleFor(attrs);
    if (!role) continue;
    const id = attrs["id"] ?? role;
    const pos = translatedPosition(attrs["transform"], attrs);
    const length = Number(attrs["data-length"] ?? 0);
    if (!Number.isFinite(length) || length < 0) throw new AutoRigInputError(`Bone layer "${id}" has an invalid data-length.`, "Set data-length to a finite number greater than or equal to zero.");
    layers.push({ id, role, parent: attrs["data-parent"] || DEFAULT_PARENT[role as (typeof REQUIRED_ROLES)[number]] || null, ...pos, length, ...(attrs["data-color"] ? { color: attrs["data-color"] } : {}) });
  }
  if (!layers.length) throw new AutoRigInputError("No bone groups were found.", "Add <g> layers with data-role values such as root, hips, torso, head, upperArm_L, or thigh_R.");
  const roles = new Set<string>();
  const ids = new Set<string>();
  for (const layer of layers) {
    if (ids.has(layer.id)) throw new AutoRigInputError(`Bone layer id "${layer.id}" is repeated.`, "Assign a unique id to each bone group and keep data-parent references pointed at the intended id.");
    ids.add(layer.id);
    if (roles.has(layer.role)) throw new AutoRigInputError(`More than one layer maps to role "${layer.role}".`, "Give each semantic role one SVG group; use child shapes inside that group for its artwork.");
    roles.add(layer.role);
  }
  if (!roles.has("root")) throw new AutoRigInputError("No root role is present.", "Add one group with data-role=\"root\" and no data-parent.");
  const layerById = new Map(layers.map((layer) => [layer.id, layer]));
  const visited = new Set<string>(), visiting = new Set<string>();
  const checkParents = (layer: typeof layers[number]): void => {
    if (visiting.has(layer.id)) throw new AutoRigInputError(`Bone hierarchy cycles at "${layer.id}".`, "Edit data-parent attributes so every chain terminates at the root layer.");
    if (visited.has(layer.id)) return;
    visiting.add(layer.id);
    if (layer.parent) {
      const parent = layerById.get(layer.parent);
      if (!parent) throw new AutoRigInputError(`Layer "${layer.id}" names missing parent "${layer.parent}".`, `Add a bone group with id="${layer.parent}" or correct data-parent on "${layer.id}".`);
      checkParents(parent);
    }
    visiting.delete(layer.id);
    visited.add(layer.id);
  };
  for (const layer of layers) checkParents(layer);
  const world = new Map<string, { x: number; y: number }>();
  const resolve = (layer: typeof layers[number]): { x: number; y: number } => {
    const cached = world.get(layer.id);
    if (cached) return cached;
    const result = { x: layer.x, y: layer.y };
    world.set(layer.id, result);
    return result;
  };
  const bones: BoneDef[] = layers.map((layer) => {
    const current = resolve(layer);
    const parent = layer.parent ? layerById.get(layer.parent)! : undefined;
    const origin = parent ? resolve(parent) : current;
    return { name: layer.id, parent: parent?.id ?? null, x: current.x - origin.x, y: -(current.y - origin.y), rot: 0, length: layer.length };
  });
  const roleMap = Object.fromEntries(layers.map((layer) => [layer.role, layer.id]));
  const colors = Object.fromEntries(layers.filter((layer) => layer.color).map((layer) => [layer.role, layer.color!]));
  const char = CharacterDefSchema.parse({
    kind: "humanoid", seed: 1, height: Math.max(1, ...layers.map((layer) => Math.abs(layer.y))), params: {}, colors,
    lineWeight: 5, mouthSet: "vis9", eyeStyle: "oval", roles: roleMap, rig: { bones }, springs: [],
  });
  const warnings = layers.length < REQUIRED_ROLES.length ? [`Rig Doctor will report ${REQUIRED_ROLES.length - layers.length} missing required role(s).`] : [];
  return { character: char, warnings };
}

const SHEET_EMOTIONS: Record<string, Record<string, number>> = {
  neutral: {},
  happy: { mouthCornerUp: 0.8, cheekRaise: 0.6, browOuter: 0.25, lidOpen: 0.2 },
  sad: { browInner: 0.7, mouthCornerDown: 0.7, lidOpen: -0.25 },
  angry: { browLower: 0.85, lipPress: 0.6, noseWrinkle: 0.35, mouthCornerDown: 0.3 },
  fear: { browInner: 0.8, browOuter: 0.5, eyeWide: 0.8, pupil: 0.6, mouthCornerDown: 0.25 },
  disgust: { noseWrinkle: 0.9, browLower: 0.4, mouthCornerDown: 0.5 },
  smug: { mouthCornerUp: 0.45, lidOpen: -0.2, squint: 0.25 },
  sleepy: { lidOpen: -0.7, squint: 0.3 },
  confused: { browInner: 0.6, browOuter: 0.2, mouthCornerDown: 0.35, jawSide: 0.4 },
  surprise: { browOuter: 0.7, eyeWide: 0.7, lidOpen: 0.5, pupil: 0.5 },
  excited: { mouthCornerUp: 0.9, cheekRaise: 0.7, browOuter: 0.6, eyeWide: 0.4, pupil: 0.4 },
  embarrassed: { cheekRaise: 0.9, browInner: 0.45, mouthCornerUp: 0.3, lidOpen: -0.3 },
};
export interface CharacterSheetOptions {
  emotions?: string[];
  visemes?: string[];
  columns?: number;
  cellWidth?: number;
  cellHeight?: number;
}
function xmlEscape(text: string): string { return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
/** Render a deterministic SVG contact sheet for selected expressions and mouth poses. */
export function characterSheetSvg(character: CharacterDef, options: CharacterSheetOptions = {}): string {
  const emotions = options.emotions ?? Object.keys(SHEET_EMOTIONS);
  const visemeSets: Record<string, string[]> = {
    vis9: ["REST", "MBP", "AI", "E", "O", "U", "FV", "L", "DTS"],
    vis15: ["REST", "MBP", "AI", "E", "I", "O", "OU", "U", "W", "FV", "L", "TH", "SZ", "R", "DTS"],
  };
  const visemes = options.visemes ?? visemeSets[character.mouthSet] ?? visemeSets.vis9!;
  for (const emotion of emotions) if (!SHEET_EMOTIONS[emotion]) throw new Error(`Unknown sheet emotion "${emotion}". Available: ${Object.keys(SHEET_EMOTIONS).join(", ")}`);
  const cells = [
    ...emotions.map((name) => ({ kind: "expression" as const, name })),
    ...visemes.map((name) => ({ kind: "viseme" as const, name })),
  ];
  const columns = Math.max(1, Math.floor(options.columns ?? 5));
  const cellWidth = Math.max(120, Math.floor(options.cellWidth ?? 240));
  const cellHeight = Math.max(140, Math.floor(options.cellHeight ?? 230));
  const width = columns * cellWidth;
  const height = Math.ceil(cells.length / columns) * cellHeight;
  const embedded: string[] = [];
  cells.forEach((cell, index) => {
    const x = index % columns * cellWidth, y = Math.floor(index / columns) * cellHeight;
    const scene = createScene({ width: cellWidth, height: cellHeight, fps: 30, duration: 1, background: "#ffffff" });
    const scale = Math.max(0.25, Math.min(1, 150 / character.height));
    scene.character("sheet-character", character, { x: cellWidth / 2, y: cellHeight - 18, scaleX: scale, scaleY: scale });
    if (cell.kind === "expression") {
      for (const [channel, value] of Object.entries(SHEET_EMOTIONS[cell.name]!)) {
        scene.addTrack(scalarTrack(`sheet-character.${channel}`, [{ t: 0, v: 0 }, { t: 1, v: value }]) as never);
      }
    } else {
      scene.addTrack(discreteTrack("sheet-character.mouth", [{ t: 0, v: cell.name }]) as never);
    }
    const frame = frameToSvg(scene.build(), 1);
    const inner = frame.slice(frame.indexOf(">") + 1, frame.lastIndexOf("</svg>"));
    const label = `${cell.kind}: ${cell.name}`;
    embedded.push(`<g data-sheet-cell="${xmlEscape(label)}"><svg x="${x}" y="${y}" width="${cellWidth}" height="${cellHeight}" viewBox="0 0 ${cellWidth} ${cellHeight}" overflow="hidden">${inner}</svg><text x="${x + cellWidth / 2}" y="${y + cellHeight - 7}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#111827">${xmlEscape(label)}</text></g>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${embedded.join("")}</svg>`;
}

export interface AutoRigBenchmarkFixture { id: string; svg: string }
export interface AutoRigBenchmarkFailure { id: string; message: string; issues?: RigDoctorIssue[] }
export interface AutoRigBenchmarkReport {
  total: number;
  passed: number;
  failed: number;
  successRate: number;
  failures: AutoRigBenchmarkFailure[];
}
/** Run a fixed fixture pack through intake and Rig Doctor, with no manual edits. */
export function benchmarkAutoRig(fixtures: AutoRigBenchmarkFixture[]): AutoRigBenchmarkReport {
  const failures: AutoRigBenchmarkFailure[] = [];
  let passed = 0;
  for (const fixture of fixtures) {
    try {
      const result = autoRigSvg(fixture.svg);
      const report = doctorRig(result.character);
      if (report.ok) passed++;
      else failures.push({ id: fixture.id, message: "Rig Doctor rejected generated character.", issues: report.issues });
    } catch (error) {
      failures.push({ id: fixture.id, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const total = fixtures.length;
  return { total, passed, failed: total - passed, successRate: total ? passed / total : 1, failures };
}

export const CharacterDNASchema = z.object({
  schemaVersion: z.literal(1),
  character: CharacterDefSchema,
  personality: z.array(z.string()).default([]),
  voiceProfile: z.object({ language: z.string().optional(), accent: z.string().optional(), style: z.string().optional() }).default({}),
  metadata: z.record(z.string(), z.string()).default({}),
});
export type CharacterDNA = z.infer<typeof CharacterDNASchema>;
export function createCharacterDNA(character: CharacterDef, fields: Partial<Omit<CharacterDNA, "schemaVersion" | "character">> = {}): CharacterDNA {
  return CharacterDNASchema.parse({ schemaVersion: 1, character, ...fields });
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${stable(obj[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
export function serializeCharacterDNA(dna: CharacterDNA): string { return stable(CharacterDNASchema.parse(dna)); }
export function parseCharacterDNA(json: string): CharacterDNA { return CharacterDNASchema.parse(JSON.parse(json)); }
/** Stable cryptographic fingerprint for DNA integrity and cache keys. */
export function characterDnaFingerprint(dna: CharacterDNA): string {
  const input = serializeCharacterDNA(dna);
  return `sha256:${createHash("sha256").update(input, "utf8").digest("hex")}`;
}

export { foregroundMask, connectedComponents, traceContour, simplifyPolygon, symmetryAxis, segmentImage, type PixelImage, type Region, type SegmentationResult } from "./raster.js";
export { autoRigImage, autoRigFlatSvg, type AutorigReport, type PartLabel } from "./fit.js";
