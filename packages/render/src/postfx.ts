import { Canvas } from "skia-canvas";
import { Mulberry32 } from "@animatic/core";
import type { SkiaCtx } from "./skiaTypes.js";

export interface GradePreset { tintTop: string; tintBottom: string; vignette: number }
export const GRADE_PRESETS: Record<string, GradePreset> = {
  none: { tintTop: "rgba(0,0,0,0)", tintBottom: "rgba(0,0,0,0)", vignette: 0 },
  cinema: { tintTop: "rgba(255,176,84,0.12)", tintBottom: "rgba(24,32,64,0.14)", vignette: 0.38 },
  noir: { tintTop: "rgba(128,128,136,0.20)", tintBottom: "rgba(8,8,12,0.28)", vignette: 0.52 },
  vivid: { tintTop: "rgba(255,120,140,0.07)", tintBottom: "rgba(40,80,255,0.08)", vignette: 0.2 },
  soft: { tintTop: "rgba(255,255,255,0.10)", tintBottom: "rgba(255,240,220,0.06)", vignette: 0.14 },
};
let grainTile: Canvas | null = null;
function getGrainTile(): Canvas {
  if (grainTile) return grainTile;
  const tile = new Canvas(256, 256);
  const tctx = tile.getContext("2d") as unknown as SkiaCtx;
  const rand = new Mulberry32(4242);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const v = Math.floor(rand.next() * 255);
    tctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    tctx.fillRect(x, y, 1, 1);
  }
  grainTile = tile;
  return tile;
}
/** Deterministic film grade + vignette + grain, applied in screen space. */
export function applyGradeGrain(canvas: Canvas, outW: number, outH: number, grade: string | undefined, grain: number | undefined, frameIndex = 0): void {
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const preset = GRADE_PRESETS[grade ?? "none"] ?? GRADE_PRESETS["none"]!;
  if (preset.tintTop !== "rgba(0,0,0,0)") {
    const g = ctx.createLinearGradient(0, 0, 0, outH);
    g.addColorStop(0, preset.tintTop);
    g.addColorStop(1, preset.tintBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, outW, outH);
  }
  if (preset.vignette > 0.01) {
    const cx = outW / 2, cy = outH / 2;
    const rg = ctx.createRadialGradient(cx, cy, Math.min(outW, outH) * 0.42, cx, cy, Math.max(outW, outH) * 0.72);
    rg.addColorStop(0, "rgba(0,0,0,0)");
    rg.addColorStop(1, `rgba(0,0,0,${preset.vignette.toFixed(3)})`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, outW, outH);
  }
  if (grain && grain > 0.001) {
    const tile = getGrainTile();
    ctx.save();
    ctx.globalAlpha = Math.min(0.35, grain);
    const ox = (frameIndex * 37) % 256, oy = (frameIndex * 91) % 256;
    for (let y = -oy; y < outH; y += 256) for (let x = -ox; x < outW; x += 256) {
      try { ctx.drawImage(tile, x, y, 256, 256); } catch { /* noop */ }
    }
    ctx.restore();
  }
}

export interface PostFxStep { effect: string; [key: string]: unknown }
function clamp255(v: number): number { return Math.max(0, Math.min(255, Math.round(v))); }
function blurPass(src: Uint8ClampedArray, w: number, h: number, radius: number, target: Uint8ClampedArray): void {
  const tmp = new Uint8ClampedArray(src.length);
  const r = Math.max(1, Math.round(radius));
  const kernel: number[] = [];
  let kSum = 0;
  const sigma = Math.max(0.6, r / 2);
  for (let k = -r; k <= r; k++) { const wgt = Math.exp(-(k * k) / (2 * sigma * sigma)); kernel.push(wgt); kSum += wgt; }
  for (let k = 0; k < kernel.length; k++) kernel[k]! /= kSum;
  // horizontal
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let R = 0, G = 0, B = 0;
    for (let k = -r; k <= r; k++) {
      const cx = Math.max(0, Math.min(w - 1, x + k));
      const idx = (y * w + cx) * 4;
      const kw = kernel[k + r]!;
      R += src[idx]! * kw; G += src[idx + 1]! * kw; B += src[idx + 2]! * kw;
    }
    const o = (y * w + x) * 4;
    tmp[o] = R; tmp[o + 1] = G; tmp[o + 2] = B; tmp[o + 3] = 255;
  }
  // vertical
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let R = 0, G = 0, B = 0;
    for (let k = -r; k <= r; k++) {
      const cy = Math.max(0, Math.min(h - 1, y + k));
      const idx = (cy * w + x) * 4;
      const kw = kernel[k + r]!;
      R += tmp[idx]! * kw; G += tmp[idx + 1]! * kw; B += tmp[idx + 2]! * kw;
    }
    const o = (y * w + x) * 4;
    target[o] = R; target[o + 1] = G; target[o + 2] = B; target[o + 3] = 255;
  }
}
export interface CubeLut { size: number; data: Float32Array }
export function parseCubeLut(text: string): CubeLut {
  const sizeMatch = text.match(/LUT_3D_SIZE\s+(\d+)/);
  if (!sizeMatch) throw new Error("Invalid .cube LUT: missing LUT_3D_SIZE");
  const size = Number(sizeMatch[1]);
  const nums: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || /^[A-Z_]+/.test(t)) continue;
    const parts = t.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) nums.push(...parts);
  }
  if (nums.length < size * size * size * 3) throw new Error(`.cube LUT truncated: expected ${size ** 3} entries, got ${nums.length / 3}`);
  return { size, data: new Float32Array(nums) };
}
function applyLutPixel(r: number, g: number, b: number, lut: CubeLut): [number, number, number] {
  const s = lut.size;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const x = clamp01(r / 255) * (s - 1), y = clamp01(g / 255) * (s - 1), z = clamp01(b / 255) * (s - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const x1 = Math.min(s - 1, x0 + 1), y1 = Math.min(s - 1, y0 + 1), z1 = Math.min(s - 1, z0 + 1);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const at = (rIdx: number, gIdx: number, bIdx: number) => {
    const o = ((bIdx * s + gIdx) * s + rIdx) * 3;
    return [lut.data[o]!, lut.data[o + 1]!, lut.data[o + 2]!] as [number, number, number];
  };
  const lerp3 = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
  const c000 = at(x0, y0, z0), c100 = at(x1, y0, z0), c010 = at(x0, y1, z0), c110 = at(x1, y1, z0);
  const c001 = at(x0, y0, z1), c101 = at(x1, y0, z1), c011 = at(x0, y1, z1), c111 = at(x1, y1, z1);
  const c00 = lerp3(c000, c100, fx), c10 = lerp3(c010, c110, fx), c01 = lerp3(c001, c101, fx), c11 = lerp3(c011, c111, fx);
  const c0 = lerp3(c00, c10, fy), c1 = lerp3(c01, c11, fy);
  const out = lerp3(c0, c1, fz);
  return [clamp255(out[0]! * 255), clamp255(out[1]! * 255), clamp255(out[2]! * 255)];
}
/** Apply an ordered, deterministic post-FX stack to a raw RGBA frame. Returns a new buffer. */
export function applyPostFx(raw: Buffer, width: number, height: number, stack: PostFxStep[], frameIndex = 0): Buffer {
  void frameIndex;
  let cur = new Uint8ClampedArray(raw);
  const num = (step: PostFxStep, key: string, def: number) => typeof step[key] === "number" ? (step[key] as number) : def;
  for (const step of stack) {
    const out = new Uint8ClampedArray(cur.length);
    const w = width, h = height;
    switch (step.effect) {
      case "blur": {
        blurPass(cur, w, h, num(step, "radius", 3), out);
        break;
      }
      case "bloom": {
        const thresh = num(step, "threshold", 0.72) * 255;
        const strength = num(step, "strength", 0.9);
        const bright = new Uint8ClampedArray(cur.length);
        for (let i = 0; i < cur.length; i += 4) {
          const lum = 0.2126 * cur[i]! + 0.7152 * cur[i + 1]! + 0.0722 * cur[i + 2]!;
          if (lum > thresh) { bright[i] = cur[i]!; bright[i + 1] = cur[i + 1]!; bright[i + 2] = cur[i + 2]!; bright[i + 3] = 255; }
        }
        const blurred = new Uint8ClampedArray(cur.length);
        blurPass(bright, w, h, num(step, "radius", 6), blurred);
        for (let i = 0; i < cur.length; i++) out[i] = clamp255(cur[i]! + blurred[i]! * strength);
        break;
      }
      case "posterize": {
        const levels = Math.max(2, Math.round(num(step, "levels", 5)));
        for (let i = 0; i < cur.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const v = cur[i + c]! / 255;
            out[i + c] = clamp255((Math.round(v * (levels - 1)) / (levels - 1)) * 255);
          }
          out[i + 3] = 255;
        }
        break;
      }
      case "pixelate": {
        const block = Math.max(1, Math.round(num(step, "size", 6)));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const bx = Math.floor(x / block) * block + Math.floor(block / 2);
          const by = Math.floor(y / block) * block + Math.floor(block / 2);
          const si = (Math.min(h - 1, by) * w + Math.min(w - 1, bx)) * 4;
          const oi = (y * w + x) * 4;
          out[oi] = cur[si]!; out[oi + 1] = cur[si + 1]!; out[oi + 2] = cur[si + 2]!; out[oi + 3] = 255;
        }
        break;
      }
      case "halftone": {
        out.set(cur);
        const cell = Math.max(3, Math.round(num(step, "cell", 8)));
        for (let cy = 0; cy < h; cy += cell) for (let cx = 0; cx < w; cx += cell) {
          let lum = 0, n = 0;
          for (let y = cy; y < Math.min(h, cy + cell); y++) for (let x = cx; x < Math.min(w, cx + cell); x++) {
            const i = (y * w + x) * 4;
            lum += 0.2126 * cur[i]! + 0.7152 * cur[i + 1]! + 0.0722 * cur[i + 2]!;
            n++;
          }
          const avg = n ? lum / n / 255 : 0;
          const inkR = (cell / 2) * (1 - avg);
          for (let y = cy; y < Math.min(h, cy + cell); y++) for (let x = cx; x < Math.min(w, cx + cell); x++) {
            const d = Math.hypot(x - (cx + cell / 2), y - (cy + cell / 2));
            const i = (y * w + x) * 4;
            if (d < inkR) { out[i] = 20; out[i + 1] = 20; out[i + 2] = 24; }
            else { out[i] = 245; out[i + 1] = 243; out[i + 2] = 238; }
          }
        }
        break;
      }
      case "chromaticAberration": {
        const off = Math.round(num(step, "offset", 3));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const oi = (y * w + x) * 4;
          const ri = (y * w + Math.max(0, Math.min(w - 1, x + off))) * 4;
          const bi = (y * w + Math.max(0, Math.min(w - 1, x - off))) * 4;
          out[oi] = cur[ri]!; out[oi + 1] = cur[oi + 1]!; out[oi + 2] = cur[bi + 2]!; out[oi + 3] = 255;
        }
        break;
      }
      case "crt": {
        const scan = num(step, "scanline", 0.82);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const rowF = y % 3 === 2 ? scan : 1;
          const colF = x % 3 === 0 ? 1.06 : x % 3 === 1 ? 0.94 : 1.0;
          out[i] = clamp255(cur[i]! * rowF * colF);
          out[i + 1] = clamp255(cur[i + 1]! * rowF * (x % 3 === 1 ? 1.06 : x % 3 === 2 ? 0.94 : 1));
          out[i + 2] = clamp255(cur[i + 2]! * rowF * (x % 3 === 2 ? 1.06 : x % 3 === 0 ? 0.94 : 1));
          out[i + 3] = 255;
        }
        break;
      }
      case "outline": {
        const thresh = num(step, "threshold", 90);
        const lumAt = (x: number, y: number) => {
          const cx = Math.max(0, Math.min(w - 1, x)), cy = Math.max(0, Math.min(h - 1, y));
          const i = (cy * w + cx) * 4;
          return 0.2126 * cur[i]! + 0.7152 * cur[i + 1]! + 0.0722 * cur[i + 2]!;
        };
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const gx = lumAt(x + 1, y) - lumAt(x - 1, y);
          const gy = lumAt(x, y + 1) - lumAt(x, y - 1);
          const edge = Math.hypot(gx, gy);
          const oi = (y * w + x) * 4;
          if (edge > thresh) { out[oi] = 15; out[oi + 1] = 15; out[oi + 2] = 18; }
          else { out[oi] = cur[oi]!; out[oi + 1] = cur[oi + 1]!; out[oi + 2] = cur[oi + 2]!; }
          out[oi + 3] = 255;
        }
        break;
      }
      case "radialBlur": {
        const samplesN = 8;
        const amount = num(step, "amount", 0.06);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          let R = 0, G = 0, B = 0;
          for (let s = 0; s < samplesN; s++) {
            const k = (s / (samplesN - 1) - 0.5) * amount;
            const sx = Math.max(0, Math.min(w - 1, Math.round(w / 2 + (x - w / 2) * (1 + k))));
            const sy = Math.max(0, Math.min(h - 1, Math.round(h / 2 + (y - h / 2) * (1 + k))));
            const si = (sy * w + sx) * 4;
            R += cur[si]!; G += cur[si + 1]!; B += cur[si + 2]!;
          }
          const oi = (y * w + x) * 4;
          out[oi] = R / samplesN; out[oi + 1] = G / samplesN; out[oi + 2] = B / samplesN; out[oi + 3] = 255;
        }
        break;
      }
      case "dof": {
        const blurred = new Uint8ClampedArray(cur.length);
        blurPass(cur, w, h, num(step, "radius", 5), blurred);
        const focusY = num(step, "focusY", 0.5);
        const range = Math.max(0.02, num(step, "range", 0.25));
        for (let y = 0; y < h; y++) {
          const v = y / Math.max(1, h - 1);
          const d = Math.abs(v - focusY);
          const blurW = Math.max(0, Math.min(1, (d - range) / 0.18));
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            out[i] = cur[i]! * (1 - blurW) + blurred[i]! * blurW;
            out[i + 1] = cur[i + 1]! * (1 - blurW) + blurred[i + 1]! * blurW;
            out[i + 2] = cur[i + 2]! * (1 - blurW) + blurred[i + 2]! * blurW;
            out[i + 3] = 255;
          }
        }
        break;
      }
      case "lut": {
        const lut = step["lut"] as CubeLut | undefined;
        if (!lut) { out.set(cur); break; }
        for (let i = 0; i < cur.length; i += 4) {
          const [r, g, b] = applyLutPixel(cur[i]!, cur[i + 1]!, cur[i + 2]!, lut);
          out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = cur[i + 3]!;
        }
        break;
      }
      default:
        out.set(cur);
    }
    cur = out;
  }
  return Buffer.from(cur.buffer, cur.byteOffset, cur.byteLength);
}
