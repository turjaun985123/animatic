import type { Mat3 } from "./mat.js";

/**
 * 2.5D Multiplane Depth System — pure, deterministic pinhole projection helpers.
 *
 * Convention:
 *  - `depth` is the layer's Z distance (in world px) from the main character plane (depth = 0).
 *  - depth > 0 = farther away from the camera (smaller scale, moves toward horizon, slower parallax).
 *  - depth < 0 = closer to the camera (larger scale, lower on screen, faster parallax).
 *  - Camera `yaw` (radians) orbits/turns the camera horizontally; depth planes shift & foreshorten.
 *  - Camera `pitch` (radians) tilts the camera vertically (high angle > 0 looking down, low angle < 0 looking up).
 *
 * Legacy invariant: when depth === 0 && yaw === 0 && pitch === 0, all helpers return their inputs unchanged.
 */
export const DEFAULT_FOCAL_LENGTH = 1100;

export interface ProjectMatrix25DOptions {
  depth?: number;
  yaw?: number;
  pitch?: number;
  camX?: number;
  camY?: number;
  focal?: number;
  /** Horizontally compress flat backdrop planes when camera yaws (characters stay proportionate). */
  foreshortenX?: boolean;
}

export function clampDepth(depth: number): number {
  return Math.max(-2000, Math.min(6000, depth));
}

/** Pure perspective scale factor: 1 at depth 0, <1 farther, >1 closer. */
export function depthPerspectiveScale(depth: number, focal = DEFAULT_FOCAL_LENGTH): number {
  const f = Math.max(100, focal);
  const denom = Math.max(f * 0.1, f + clampDepth(depth));
  return Math.max(0.12, Math.min(4.5, f / denom));
}

/** Where a point at world (x, y) and given depth lands (in pre-camera world coordinates) after 2.5D projection. */
export function projectPoint25D(x: number, y: number, depth: number, opts: Omit<ProjectMatrix25DOptions, "depth" | "foreshortenX"> = {}): { x: number; y: number } {
  const m = projectMatrix25D([1, 0, 0, 1, x, y], { ...opts, depth, foreshortenX: false });
  return { x: m[4]!, y: m[5]! };
}

/**
 * Apply pinhole multiplane projection to a node's world matrix (rotating its local basis for yaw/pitch).
 * Pure: returns a new Mat3 (or original matrix reference when projection is the identity).
 */
export function projectMatrix25D(m: Mat3, opts: ProjectMatrix25DOptions = {}): Mat3 {
  const depth = opts.depth ?? 0;
  const yaw = opts.yaw ?? 0;
  const pitch = opts.pitch ?? 0;
  if (depth === 0 && yaw === 0 && pitch === 0) return m;

  const camX = opts.camX ?? 640;
  const camY = opts.camY ?? 360;
  const f = Math.max(100, opts.focal ?? DEFAULT_FOCAL_LENGTH);

  const tx = m[4]!, ty = m[5]!;
  const dx = tx - camX, dy = ty - camY;

  // Yaw around camera vertical axis
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const rx = dx * cy + clampDepth(depth) * sy;
  const rzYaw = clampDepth(depth) * cy - dx * sy;

  // Pitch around camera horizontal axis
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ry = dy * cp - rzYaw * sp;
  const rz = dy * sp + rzYaw * cp;

  const p = Math.max(0.12, Math.min(4.5, f / Math.max(f * 0.1, f + rz)));
  const ox = camX + rx * p;
  const oy = camY + ry * p;
  const sx = opts.foreshortenX ? Math.max(0.3, Math.cos(yaw)) * p : p;

  // Map local offsets (w - origin) with (sx, p) around projected origin (ox, oy)
  return [m[0]! * sx, m[1]! * p, m[2]! * sx, m[3]! * p, ox, oy];
}

/** Projected foot ground Y on screen-plane for a given depth (used for perspective ground placement introspection). */
export function projectedGroundY(groundY: number, depth: number, camY: number, focal = DEFAULT_FOCAL_LENGTH): number {
  return camY + (groundY - camY) * depthPerspectiveScale(depth, focal);
}
