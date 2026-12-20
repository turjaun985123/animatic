import { ImageData, type Canvas } from "skia-canvas";
import {
  applyTextureToRaw, generateTexture, parseLineStyle, parseTexture,
  type LineStyle, type TextureOverlay, type TextureSpec,
} from "@animatic/craft";

/**
 * Active line polish for the current render pass. Renderer is synchronous, and
 * every entry point sets/restores this per `renderFrameToCanvas` call, so no
 * state leaks across frames or scenes.
 */
let activeLineStyle: LineStyle | null = null;

export function setCraftLineStyle(style: LineStyle | null): LineStyle | null {
  const prev = activeLineStyle;
  activeLineStyle = style;
  return prev;
}
export function getCraftLineStyle(): LineStyle | null {
  return activeLineStyle;
}
export function resolveCraftLineStyle(style: Record<string, unknown> | undefined): LineStyle | null {
  if (!style || style["lines"] === undefined) return null;
  return parseLineStyle(style["lines"]);
}
export function hasCraftLineEffect(style: LineStyle | null): boolean {
  return !!style && (style.weight !== 1 || style.taper > 0 || style.roughness > 0 || style.ink !== undefined);
}
/** Scale a stroke width by the active line weight multiplier. */
export function craftWidth(width: number): number {
  return activeLineStyle ? width * activeLineStyle.weight : width;
}
/** Override ink color for line-colored outlines only (never fills or accent strokes). */
export function craftInk<T>(color: T): T | string {
  return activeLineStyle?.ink ? activeLineStyle.ink : color;
}

const textureCache = new Map<string, TextureOverlay>();
const MAX_TEXTURE_CACHE = 8;
function textureKey(spec: TextureSpec, w: number, h: number): string {
  return `${w}x${h}|${spec.kind}|${spec.opacity}|${spec.strength}|${spec.scale}|${spec.seed}|${spec.blend}|${spec.color}|${spec.angle}|${spec.density}`;
}
/** Cached deterministic texture generation (bounded to 8 size/spec variants). */
export function cachedTexture(spec: TextureSpec, width: number, height: number): TextureOverlay {
  const key = textureKey(spec, width, height);
  const hit = textureCache.get(key);
  if (hit) return hit;
  const tex = generateTexture(spec, width, height);
  if (textureCache.size >= MAX_TEXTURE_CACHE) {
    const oldest = textureCache.keys().next().value;
    if (oldest !== undefined) textureCache.delete(oldest);
  }
  textureCache.set(key, tex);
  return tex;
}

/**
 * Composite the scene's validated procedural texture overlay over a finished
 * frame (after grade/grain, before captions). Skipped for transparent output
 * and when no `style.texture` spec is present.
 */
export function applyCraftTexture(
  canvas: Canvas,
  outW: number,
  outH: number,
  style: Record<string, unknown> | undefined,
  opts: { transparentBg?: boolean } = {},
): void {
  if (opts.transparentBg || !style || style["texture"] === undefined) return;
  const spec = parseTexture(style["texture"]);
  if (!spec || spec.opacity <= 0 || outW <= 0 || outH <= 0) return;
  const raw = canvas.toBufferSync("raw") as Buffer;
  if (raw.length !== outW * outH * 4) return;
  const tex = cachedTexture(spec, outW, outH);
  const out = applyTextureToRaw(raw, outW, outH, spec, tex);
  const ctx = canvas.getContext("2d") as unknown as { putImageData(img: unknown, x: number, y: number): void };
  ctx.putImageData(new ImageData(new Uint8ClampedArray(out), outW, outH), 0, 0);
}
