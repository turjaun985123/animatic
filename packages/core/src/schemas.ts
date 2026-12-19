import { z } from "zod";
import type { Transform } from "./mat.js";

export const CURRENT_SCENE_VERSION = 2;
export const Vec2Schema = z.object({ x: z.number(), y: z.number() });
export const ColorSchema = z.union([z.string(), z.object({ r: z.number(), g: z.number(), b: z.number(), a: z.number().optional() })]);
export const TransformSchema = z.object({
  x: z.number().default(0), y: z.number().default(0), rot: z.number().default(0),
  scaleX: z.number().default(1), scaleY: z.number().default(1),
  skewX: z.number().default(0), skewY: z.number().default(0),
  pivotX: z.number().default(0), pivotY: z.number().default(0),
}).partial();
export const EasingSpecSchema: z.ZodType<unknown> = z.union([
  z.string(),
  z.object({ bezier: z.tuple([z.number(), z.number(), z.number(), z.number()]) }),
  z.object({ spring: z.record(z.string(), z.number()).optional() }),
  z.object({ piecewise: z.array(z.tuple([z.number(), z.number()])) }),
  z.object({ custom: z.string() }),
]);
const KeyframeSchema = z.object({ t: z.number(), v: z.unknown(), ease: EasingSpecSchema.optional(), hold: z.boolean().optional() });
export const TrackSchema = z.object({
  target: z.string(), kind: z.enum(["scalar", "vec2", "color", "discrete"]),
  keys: z.array(KeyframeSchema), loop: z.enum(["once", "loop", "pingpong"]).optional(),
  timeScale: z.number().optional(), offset: z.number().optional(), weight: z.number().optional(),
  blend: z.enum(["override", "additive"]).optional(), clipId: z.string().optional(),
});
export const BoneDefSchema = z.object({
  name: z.string(), parent: z.string().nullable().default(null),
  x: z.number().default(0), y: z.number().default(0), rot: z.number().default(0), length: z.number().default(0),
});
export const SpringDefSchema = z.object({
  bones: z.array(z.string()).min(1), anchor: z.string(),
  stiffness: z.number().min(0).max(1).default(0.3), damping: z.number().min(0).max(1).default(0.9),
  gravity: z.number().default(900), iterations: z.number().int().min(1).max(8).default(3),
});
export const CharacterDefSchema = z.object({
  kind: z.enum(["stickman", "blob", "humanoid"]).default("stickman"),
  seed: z.union([z.number(), z.string()]).default(1),
  height: z.number().positive().default(180),
  params: z.record(z.string(), z.unknown()).default({}),
  colors: z.record(z.string(), z.string()).default({}),
  lineWeight: z.number().positive().default(6),
  mouthSet: z.string().default("vis9"),
  eyeStyle: z.string().default("dot"),
  roles: z.record(z.string(), z.string()).default({}),
  rig: z.object({ bones: z.array(BoneDefSchema) }),
  springs: z.array(SpringDefSchema).default([]),
});
export const ShapeDefSchema = z.object({
  kind: z.enum(["polyline", "polygon", "ellipse", "rect", "line", "path"]),
  points: z.array(z.tuple([z.number(), z.number()])).default([]),
  rx: z.number().optional(), ry: z.number().optional(),
  fill: ColorSchema.optional(), stroke: ColorSchema.optional(), strokeWidth: z.number().optional(),
  skin: z.object({
    character: z.string(),
    bones: z.array(z.string()),
    weights: z.array(z.array(z.number())).optional(),
  }).optional(),
  ffd: z.object({
    x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(),
    offsets: z.array(z.tuple([z.number(), z.number()])).length(9),
  }).optional(),
});
export const ParticlesEmitterSchema = z.object({
  kind: z.enum(["point", "line", "circle", "rect"]).default("point"),
  x: z.number().default(0), y: z.number().default(0), x2: z.number().optional(), y2: z.number().optional(), radius: z.number().optional(),
  rate: z.number().min(0).default(20),
  lifetime: z.tuple([z.number().positive(), z.number().positive()]).default([0.4, 1.2]),
  speed: z.tuple([z.number(), z.number()]).default([10, 60]),
  direction: z.number().optional(),
  spread: z.number().min(0).default(Math.PI * 2),
  gravity: z.number().default(300),
  drag: z.number().min(0).default(0.2),
  turbulence: z.number().min(0).default(0),
  size: z.tuple([z.number().positive(), z.number().positive()]).default([2, 5]),
  colors: z.array(z.string()).default(["#ffffff"]),
  shape: z.enum(["circle", "rect", "star"]).default("circle"),
  seed: z.union([z.number(), z.string()]).default(1),
  groundY: z.number().optional(), bounce: z.number().min(0).max(1).optional(),
});
export type ParticlesEmitterDef = z.infer<typeof ParticlesEmitterSchema>;
const NodeBase = z.object({
  id: z.string(), name: z.string().optional(), z: z.number().optional(),
  transform: TransformSchema.optional(), opacity: z.number().min(0).max(1).optional(),
  visible: z.boolean().optional(),
});
export interface NodeBaseT { id: string; name?: string; z?: number; transform?: Partial<Transform>; opacity?: number; visible?: boolean }
export interface GroupNodeT extends NodeBaseT { type: "group"; children: SceneNode[] }
export interface SpriteNodeT extends NodeBaseT { type: "sprite"; src?: string; shape?: ShapeDef; tint?: string | { r: number; g: number; b: number; a?: number } }
export interface ShapeNodeT extends NodeBaseT { type: "shape"; shape: ShapeDef }
export interface TextNodeT extends NodeBaseT { type: "text"; text: string; fontSize: number; fill?: string | { r: number; g: number; b: number; a?: number }; align: "left" | "center" | "right"; fontFamily?: string; weight?: string; screenSpace?: boolean; path?: Array<[number, number]> }
export interface CharacterNodeT extends NodeBaseT { type: "character"; character: CharacterDef; flipX?: boolean }
export interface CameraNodeT extends NodeBaseT { type: "camera"; zoom: number }
export interface OverlayNodeT extends NodeBaseT { type: "overlay" }
export interface ParticlesNodeT extends NodeBaseT { type: "particles"; emitter: ParticlesEmitterDef }
export type SceneNode = GroupNodeT | SpriteNodeT | ShapeNodeT | TextNodeT | CharacterNodeT | CameraNodeT | OverlayNodeT | ParticlesNodeT;
export type CharacterDef = z.infer<typeof CharacterDefSchema>;
export type BoneDef = z.infer<typeof BoneDefSchema>;
export type SpringDef = z.infer<typeof SpringDefSchema>;
export type ShapeDef = z.infer<typeof ShapeDefSchema>;
export type TrackDef = z.infer<typeof TrackSchema>;
export const GroupNodeSchema: z.ZodType<GroupNodeT> = NodeBase.extend({ type: z.literal("group"), children: z.array(z.lazy(() => SceneNodeSchema)).default([]) }) as unknown as z.ZodType<GroupNodeT>;
export const SpriteNodeSchema: z.ZodType<SpriteNodeT> = NodeBase.extend({ type: z.literal("sprite"), src: z.string().optional(), shape: ShapeDefSchema.optional(), tint: ColorSchema.optional() }) as unknown as z.ZodType<SpriteNodeT>;
export const ShapeNodeSchema: z.ZodType<ShapeNodeT> = NodeBase.extend({ type: z.literal("shape"), shape: ShapeDefSchema }) as unknown as z.ZodType<ShapeNodeT>;
export const TextNodeSchema: z.ZodType<TextNodeT> = NodeBase.extend({
  type: z.literal("text"), text: z.string(), fontSize: z.number().positive().default(24),
  fill: ColorSchema.optional(), align: z.enum(["left", "center", "right"]).default("left"),
  fontFamily: z.string().optional(), weight: z.string().optional(), screenSpace: z.boolean().optional(),
  path: z.array(z.tuple([z.number(), z.number()])).optional(),
}) as unknown as z.ZodType<TextNodeT>;
export const CharacterNodeSchema: z.ZodType<CharacterNodeT> = NodeBase.extend({
  type: z.literal("character"), character: CharacterDefSchema, flipX: z.boolean().optional(),
}) as unknown as z.ZodType<CharacterNodeT>;
export const CameraNodeSchema: z.ZodType<CameraNodeT> = NodeBase.extend({ type: z.literal("camera"), zoom: z.number().positive().default(1) }) as unknown as z.ZodType<CameraNodeT>;
export const OverlayNodeSchema: z.ZodType<OverlayNodeT> = NodeBase.extend({ type: z.literal("overlay") }) as unknown as z.ZodType<OverlayNodeT>;
export const ParticlesNodeSchema: z.ZodType<ParticlesNodeT> = NodeBase.extend({ type: z.literal("particles"), emitter: ParticlesEmitterSchema }) as unknown as z.ZodType<ParticlesNodeT>;
export const SceneNodeSchema: z.ZodType<SceneNode> = z.lazy(() => z.union([
  GroupNodeSchema, SpriteNodeSchema, ShapeNodeSchema, TextNodeSchema, CharacterNodeSchema, CameraNodeSchema, OverlayNodeSchema, ParticlesNodeSchema,
])) as z.ZodType<SceneNode>;

export const MarkerSchema = z.object({ name: z.string(), t: z.number() });
export const ClipSchema = z.object({ id: z.string(), name: z.string().optional(), start: z.number(), duration: z.number().min(0), label: z.string().optional(), parentId: z.string().optional(), trackIds: z.array(z.string()).optional() });
export const DialogueSchema = z.object({
  id: z.string(), character: z.string(), text: z.string().optional(), audio: z.string().optional(),
  start: z.number(), end: z.number().optional(), emotion: z.string().optional(), offset: z.number().optional(),
});
export const AudioTrackSchema = z.object({ id: z.string(), src: z.string(), start: z.number().default(0), gain: z.number().optional() });
export const SceneSchema = z.object({
  version: z.literal(2).default(2),
  name: z.string().default("scene"),
  seed: z.union([z.number(), z.string()]).default(1),
  settings: z.object({
    width: z.number().int().positive(), height: z.number().int().positive(), fps: z.number().positive().default(30),
    aspect: z.string().optional(),
    background: z.object({ color: ColorSchema.default("#ffffff"), gradientTo: ColorSchema.optional(), gradientAngle: z.number().optional() }).default({ color: "#ffffff" }),
  }),
  duration: z.number().min(0).default(0),
  nodes: z.array(SceneNodeSchema).default([]),
  tracks: z.array(TrackSchema).default([]),
  clips: z.array(ClipSchema).default([]),
  markers: z.array(MarkerSchema).default([]),
  dialogue: z.array(DialogueSchema).default([]),
  audioTracks: z.array(AudioTrackSchema).default([]),
  style: z.record(z.string(), z.unknown()).default({}),
});
export type SceneDocument = z.infer<typeof SceneSchema>;
export type Settings = SceneDocument["settings"];
export type Marker = z.infer<typeof MarkerSchema>;
export type Clip = z.infer<typeof ClipSchema>;
export type DialogueEntry = z.infer<typeof DialogueSchema>;

/** Migrate v1 (flat nodes + width/height/fps at root) documents to v2. */
export function migrateScene(doc: Record<string, unknown>): Record<string, unknown> {
  const version = typeof doc["version"] === "number" ? (doc["version"] as number) : 1;
  if (version >= CURRENT_SCENE_VERSION) return doc;
  if (version === 1) {
    const flat = (doc["nodes"] as Array<Record<string, unknown>> | undefined) ?? [];
    const byId = new Map<string, Record<string, unknown>>();
    const roots: Array<Record<string, unknown>> = [];
    for (const n of flat) byId.set(String(n["id"]), n);
    const childrenOf = new Map<string, Array<Record<string, unknown>>>();
    for (const n of flat) {
      const p = n["parent"];
      if (typeof p === "string" && byId.has(p)) { const arr = childrenOf.get(p) ?? []; arr.push(n); childrenOf.set(p, arr); }
      else roots.push(n);
    }
    const attach = (n: Record<string, unknown>): Record<string, unknown> => {
      const kids = childrenOf.get(String(n["id"]));
      if (kids) n["children"] = kids.map(attach);
      delete n["parent"];
      return n;
    };
    return {
      version: 2, name: doc["name"] ?? "scene", seed: doc["seed"] ?? 1,
      settings: { width: doc["width"] ?? 1280, height: doc["height"] ?? 720, fps: doc["fps"] ?? 30, background: doc["background"] ?? { color: "#ffffff" } },
      duration: doc["duration"] ?? 0, nodes: roots.map(attach),
      tracks: doc["tracks"] ?? [], clips: doc["clips"] ?? [], markers: doc["markers"] ?? [],
      dialogue: doc["dialogue"] ?? [], audioTracks: doc["audioTracks"] ?? [], style: doc["style"] ?? {},
    };
  }
  return doc;
}
export function parseScene(doc: unknown): SceneDocument {
  const migrated = migrateScene((doc ?? {}) as Record<string, unknown>);
  return SceneSchema.parse(migrated);
}
export function validateScene(doc: unknown): { ok: boolean; errors: string[] } {
  const r = SceneSchema.safeParse(migrateScene((doc ?? {}) as Record<string, unknown>));
  return r.success ? { ok: true, errors: [] } : { ok: false, errors: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
}
