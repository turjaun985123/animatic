import { TextureSchema, type TextureSpec } from "./schemas.js";
import { clamp01, hash2, smoothstep, valueNoise } from "./noise.js";

export interface TextureOverlay {
  width: number;
  height: number;
  /** Non-premultiplied RGBA overlay; RGB is the texture ink color and alpha is per-pixel coverage. */
  data: Uint8ClampedArray;
}

/** Parse #rgb/#rrggbb/#rrggbbaa into RGB bytes. */
export function parseHexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  if (h.length === 3) return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16)];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/**
 * Generate a deterministic RGBA texture overlay for the given spec/size.
 * Same spec + size always produces byte-identical data.
 */
export function generateTexture(spec: TextureSpec, width: number, height: number): TextureOverlay {
  const s = TextureSchema.parse(spec);
  const w = Math.max(0, Math.floor(width)), h = Math.max(0, Math.floor(height));
  const data = new Uint8ClampedArray(w * h * 4);
  if (w === 0 || h === 0) return { width: w, height: h, data };
  const [r, g, b] = parseHexRgb(s.color);
  const scale = s.scale, seed = s.seed, strength = s.strength, opacity = s.opacity;
  const rad = (s.angle * Math.PI) / 180;
  const cosA = Math.cos(rad), sinA = Math.sin(rad);
  const strengthMul = 0.5 + 0.5 * strength;
  let i = 0;
  const put = (v: number): void => {
    data[i++] = r; data[i++] = g; data[i++] = b;
    data[i++] = Math.round(clamp01(v * opacity) * 255);
  };
  switch (s.kind) {
    case "paper": {
      const sx = Math.max(0.5, 8 * scale), sy = Math.max(0.5, 2.5 * scale);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const fiber = valueNoise(x / sx, y / sy, seed) * 0.62 + hash2(x, y, seed + 101) * 0.38;
          put((0.25 + 0.75 * fiber) * strengthMul);
        }
      }
      break;
    }
    case "canvas": {
      const period = Math.max(1.5, 6 * scale);
      for (let y = 0; y < h; y++) {
        const weftPhase = valueNoise(0, y / (period * 4), seed + 17) * 1.5;
        for (let x = 0; x < w; x++) {
          const warpPhase = valueNoise(x / (period * 4), y / (period * 4), seed) * 1.5;
          const warp = Math.sin((x / period) * Math.PI * 2 + warpPhase);
          const weft = Math.sin((y / period) * Math.PI * 2 + weftPhase);
          const weave = 0.5 + 0.5 * warp * weft;
          put((0.25 + 0.75 * weave) * strengthMul);
        }
      }
      break;
    }
    case "halftone": {
      const cell = Math.max(2, (8 * scale) / s.density);
      const radius = cell * 0.5 * (0.15 + 0.85 * strength);
      const edge = Math.max(0.75, cell * 0.12);
      const phaseU = hash2(0, 0, seed);
      const phaseV = hash2(1, 0, seed);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const u = (x * cosA + y * sinA) / cell + phaseU;
          const v = (-x * sinA + y * cosA) / cell + phaseV;
          const dx = (u - Math.floor(u) - 0.5) * cell;
          const dy = (v - Math.floor(v) - 0.5) * cell;
          const d = Math.hypot(dx, dy);
          put(clamp01((radius - d) / edge + 0.5));
        }
      }
      break;
    }
    case "watercolor": {
      const c1 = Math.max(3, 26 * scale), c2 = Math.max(2, 9 * scale);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const n = valueNoise(x / c1, y / c1, seed) * 0.62
            + valueNoise(x / c2, y / c2, seed + 41) * 0.30
            + hash2(x, y, seed + 77) * 0.08;
          const body = smoothstep(0.42, 0.62, n);
          const rim = smoothstep(0.36, 0.5, n) * (1 - smoothstep(0.5, 0.64, n));
          put(clamp01((body * 0.65 + rim * 0.55) * strengthMul));
        }
      }
      break;
    }
    case "grunge": {
      const c1 = Math.max(3, 18 * scale), c2 = Math.max(2, 5 * scale);
      const speckCell = Math.max(1, 1.5 * scale);
      const speckThreshold = 0.985 - 0.15 * strength;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const coarse = valueNoise(x / c1, y / c1, seed);
          const mid = valueNoise(x / c2, y / c2, seed + 23);
          const patch = smoothstep(0.5, 0.78, coarse) * (0.35 + 0.65 * mid);
          const speck = hash2(Math.floor(x / speckCell), Math.floor(y / speckCell), seed + 71);
          const dust = speck > speckThreshold ? 0.8 : 0;
          put(clamp01((patch + dust * 0.35) * strengthMul));
        }
      }
      break;
    }
    case "scanlines": {
      const period = Math.max(2, (4 * scale) / s.density);
      const phase = hash2(0, 0, seed) * Math.PI * 2;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const vv = -x * sinA + y * cosA;
          const line = 0.5 + 0.5 * Math.sin((vv / period) * Math.PI * 2 + phase);
          const sharp = Math.pow(line, 1.6);
          put((0.18 + 0.82 * sharp) * strengthMul);
        }
      }
      break;
    }
  }
  return { width: w, height: h, data };
}

function blendChannel(d: number, s: number, mode: TextureSpec["blend"]): number {
  switch (mode) {
    case "normal": return s;
    case "multiply": return d * s;
    case "screen": return 1 - (1 - d) * (1 - s);
    case "overlay": return d <= 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
    case "soft-light": {
      if (s <= 0.5) return d - (1 - 2 * s) * d * (1 - d);
      const g = d <= 0.25 ? ((16 * d - 12) * d + 4) * d : Math.sqrt(d);
      return d + (2 * s - 1) * (g - d);
    }
  }
}

/**
 * Deterministic CPU compositing of a texture overlay onto a raw RGBA frame
 * (mirrors the Skia composite used by the renderer; alpha channel is preserved).
 */
export function applyTextureToRaw(raw: Buffer, width: number, height: number, spec: TextureSpec, overlay?: TextureOverlay): Buffer {
  const s = TextureSchema.parse(spec);
  const tex = overlay ?? generateTexture(s, width, height);
  const out = new Uint8ClampedArray(raw);
  const n = Math.min(width * height, Math.floor(tex.data.length / 4));
  for (let p = 0; p < n; p++) {
    const oi = p * 4;
    const sa = tex.data[oi + 3]! / 255;
    if (sa <= 0) continue;
    const sr = tex.data[oi]! / 255, sg = tex.data[oi + 1]! / 255, sb = tex.data[oi + 2]! / 255;
    for (let c = 0; c < 3; c++) {
      const d = out[oi + c]! / 255;
      const sc = c === 0 ? sr : c === 1 ? sg : sb;
      const mixed = blendChannel(d, sc, s.blend);
      out[oi + c] = Math.round(clamp01(d * (1 - sa) + mixed * sa) * 255);
    }
  }
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength);
}
