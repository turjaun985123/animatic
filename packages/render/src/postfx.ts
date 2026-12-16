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
