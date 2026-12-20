import { z } from "zod";

/** Hex colors accepted by craft specs (3, 6 or 8 digit). */
export const CRAFT_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export const CraftColorSchema = z.string().regex(CRAFT_HEX_COLOR, "Expected a hex color like #1f2937");

export const TEXTURE_KINDS = ["paper", "canvas", "halftone", "watercolor", "grunge", "scanlines"] as const;
export type TextureKind = (typeof TEXTURE_KINDS)[number];
export const TEXTURE_BLENDS = ["normal", "multiply", "screen", "overlay", "soft-light"] as const;
export type TextureBlend = (typeof TEXTURE_BLENDS)[number];

/** A procedural texture overlay applied over the finished frame (under captions/guides). */
export const TextureSchema = z.object({
  kind: z.enum(TEXTURE_KINDS),
  opacity: z.number().min(0).max(1).default(0.35),
  strength: z.number().min(0).max(1).default(0.5),
  scale: z.number().min(0.25).max(8).default(1),
  seed: z.number().int().min(0).max(1_000_000_000).default(1),
  blend: z.enum(TEXTURE_BLENDS).default("multiply"),
  color: CraftColorSchema.default("#1f2937"),
  angle: z.number().min(-360).max(360).default(0),
  density: z.number().min(0.1).max(4).default(1),
}).strict();
export type TextureSpec = z.infer<typeof TextureSchema>;

/** Line polish: width multiplier, open-path taper, deterministic roughness and ink color override. */
export const LineStyleSchema = z.object({
  weight: z.number().min(0.25).max(4).default(1),
  taper: z.number().min(0).max(1).default(0),
  roughness: z.number().min(0).max(12).default(0),
  ink: CraftColorSchema.optional(),
  seed: z.number().int().min(0).max(1_000_000_000).default(1),
}).strict();
export type LineStyle = z.infer<typeof LineStyleSchema>;
export const DEFAULT_LINE_STYLE: LineStyle = LineStyleSchema.parse({});

/** Overlap/follow-through options for damped-spring resampling of rotation tracks. */
export const OverlapOptionsSchema = z.object({
  omega: z.number().min(0.5).max(60).default(14),
  damping: z.number().min(0.05).max(1).default(0.45),
  lag: z.number().min(0).max(1).default(0),
  suffix: z.string().min(1).max(80).default(".rot"),
  fps: z.number().positive().max(120).optional(),
}).strict();
export type OverlapOptions = z.infer<typeof OverlapOptionsSchema>;

/** Safe parse for renderer boundaries: invalid/absent style keys resolve to null instead of throwing. */
export function parseTexture(value: unknown): TextureSpec | null {
  const r = TextureSchema.safeParse(value);
  return r.success ? r.data : null;
}
export function parseLineStyle(value: unknown): LineStyle | null {
  const r = LineStyleSchema.safeParse(value);
  return r.success ? r.data : null;
}
