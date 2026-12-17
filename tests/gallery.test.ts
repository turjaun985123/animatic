import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GALLERY, GALLERY_TIMES, galleryHash } from "./gallery-scenes.js";

interface Manifest { entries: Array<{ id: string; hashes: string[] }> }

describe("golden gallery (40 clips)", () => {
  it("has exactly 40 entries", () => {
    expect(GALLERY.length).toBe(40);
    expect(new Set(GALLERY.map((g) => g.id)).size).toBe(40);
  });
  it("all gallery frame hashes match the committed manifest", () => {
    const manifest = JSON.parse(readFileSync("examples/gallery/manifest.json", "utf8")) as Manifest;
    expect(manifest.entries.length).toBe(40);
    const byId = new Map(manifest.entries.map((e) => [e.id, e.hashes]));
    for (const entry of GALLERY) {
      const expected = byId.get(entry.id);
      expect(expected, `manifest missing ${entry.id}`).toBeTruthy();
      const scene = entry.build();
      const actual = GALLERY_TIMES.map((t) => galleryHash(scene, t));
      expect(actual, entry.id).toEqual(expected);
    }
  });
  it("gallery scenes are deterministic across rebuilds", () => {
    for (const entry of [GALLERY[0]!, GALLERY[10]!, GALLERY[21]!, GALLERY[39]!]) {
      const a = GALLERY_TIMES.map((t) => galleryHash(entry.build(), t));
      const b = GALLERY_TIMES.map((t) => galleryHash(entry.build(), t));
      expect(a).toEqual(b);
    }
  });
});
