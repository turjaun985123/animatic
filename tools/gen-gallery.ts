#!/usr/bin/env tsx
/**
 * Golden gallery generator: renders the 40 reference clips in
 * examples/gallery/clips/ and writes examples/gallery/manifest.json with
 * per-clip frame hashes (regression-tested by tests/gallery.test.ts).
 * Usage: npx tsx tools/gen-gallery.ts [--hashes-only]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GALLERY, GALLERY_TIMES, galleryHash } from "../tests/gallery-scenes.js";
import { renderVideo } from "@animatic/render";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const galleryDir = join(root, "examples", "gallery");
const clipsDir = join(galleryDir, "clips");

async function main(): Promise<void> {
  const hashesOnly = process.argv.includes("--hashes-only");
  await mkdir(clipsDir, { recursive: true });
  const entries: Array<{ id: string; hashes: string[] }> = [];
  for (const entry of GALLERY) {
    const scene = entry.build();
    const hashes = GALLERY_TIMES.map((t) => galleryHash(scene, t));
    entries.push({ id: entry.id, hashes });
    if (!hashesOnly) {
      const out = join(clipsDir, `${entry.id}.mp4`);
      await renderVideo(scene, { outputPath: out, width: 320, height: 180, fps: 15, crf: 24, encoderPreset: "veryfast", loudnorm: false });
      console.log(`[gallery] ${entry.id} -> ${out}`);
    } else {
      console.log(`[gallery] ${entry.id} hashes=${hashes.map((h) => h.slice(0, 8)).join(" ")}`);
    }
  }
  const manifest = { generatedBy: "tools/gen-gallery.ts", width: 320, height: 180, times: GALLERY_TIMES, entries };
  await writeFile(join(galleryDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`[gallery] wrote manifest with ${entries.length} entries`);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
