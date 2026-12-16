import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import type { SceneDocument } from "@animatic/core";

/** Content-addressed raw-frame cache: key = hash(scene, frame, dims, fx). */
export function sceneContentHash(scene: SceneDocument): string {
  return createHash("sha256").update(JSON.stringify(scene)).digest("hex").slice(0, 32);
}
export function frameCacheKey(sceneHash: string, frameIndex: number, width: number, height: number, fxKey: string): string {
  return createHash("sha256").update(`${sceneHash}:${frameIndex}:${width}x${height}:${fxKey}`).digest("hex").slice(0, 40);
}
export async function cacheRead(dir: string, key: string): Promise<Buffer | null> {
  try { return await readFile(`${dir}/${key}.raw`); } catch { return null; }
}
export async function cacheWrite(dir: string, key: string, raw: Buffer): Promise<void> {
  await mkdir(dir, { recursive: true });
  const tmp = `${dir}/${key}.tmp-${process.pid}`;
  await writeFile(tmp, raw);
  await rename(tmp, `${dir}/${key}.raw`);
}
export function fxCacheKey(parts: { grade?: string; grain?: number; motionBlur?: number; postfx?: unknown; stepped?: number; lineBoil?: number }): string {
  return JSON.stringify(parts);
}
