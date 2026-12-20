import { describe, it, expect } from "vitest";
import {
  SceneBuilder, parseScene, renderFrame, scalarTrack, evaluateTrack,
  type SceneDocument, type Track,
} from "@animatic/core";
import {
  renderFrameToCanvas, canvasToRaw, hashFrameAt, streamFrames,
} from "@animatic/render";
import {
  TEXTURE_KINDS, TextureSchema, LineStyleSchema, OverlapOptionsSchema,
  generateTexture, applyTextureToRaw, parseTexture, parseLineStyle,
  taperFactor, roughenPolyline, ribbonOutline, applyOverlapPolish,
} from "@animatic/craft";
import { buildStickman } from "@animatic/assets";
import { createFullExecutor } from "@animatic/agent";

function fixtureRaw(w = 32, h = 24): Buffer {
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    buf[i] = Math.round((x / (w - 1)) * 255);
    buf[i + 1] = Math.round((y / (h - 1)) * 255);
    buf[i + 2] = (x * 7 + y * 13) % 256;
    buf[i + 3] = 255;
  }
  return buf;
}
function renderRaw(scene: SceneDocument, w = 96, h = 64, opts: Record<string, unknown> = {}): Buffer {
  return canvasToRaw(renderFrameToCanvas(renderFrame(scene, 0.25), { width: w, height: h, ...opts }));
}
function diffPixels(a: Buffer, b: Buffer): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++;
  }
  return n;
}
function overlapScene(): SceneDocument {
  const looped = { ...(scalarTrack("hero.bunny.rot", [{ t: 0, v: 0 }, { t: 0.5, v: 1 }]) as unknown as Record<string, unknown>), loop: "loop" };
  return parseScene({
    version: 3, name: "overlap", seed: 1,
    settings: { width: 160, height: 120, fps: 24, background: { color: "#ffffff" } },
    duration: 2,
    tracks: [
      scalarTrack("hero.head.rot", [{ t: 0, v: 0 }, { t: 0.4, v: 1.2 }, { t: 0.8, v: 0.2 }]),
      scalarTrack("hero.arm.rot", [{ t: 0, v: 0 }, { t: 0.5, v: -0.8 }]),
      looped,
      scalarTrack("hero.x", [{ t: 0, v: 0 }, { t: 0.5, v: 100 }]),
    ],
  });
}

describe("craft package: validation and deterministic primitives", () => {
  it("validates texture/line/overlap specs and safe-parses renderer style values", () => {
    const tex = TextureSchema.parse({ kind: "paper" });
    expect(tex).toMatchObject({ kind: "paper", opacity: 0.35, strength: 0.5, scale: 1, seed: 1, blend: "multiply", color: "#1f2937", angle: 0, density: 1 });
    expect(TextureSchema.safeParse({ kind: "sparkle" }).success).toBe(false);
    expect(TextureSchema.safeParse({ kind: "paper", opacity: 2 }).success).toBe(false);
    expect(TextureSchema.safeParse({ kind: "paper", color: "red" }).success).toBe(false);
    expect(TextureSchema.safeParse({ kind: "paper", extra: 1 }).success).toBe(false);
    expect(parseTexture({ kind: "grunge", seed: 7 })).toMatchObject({ kind: "grunge", seed: 7 });
    expect(parseTexture(undefined)).toBeNull();
    expect(parseTexture({ kind: "nope" })).toBeNull();

    expect(LineStyleSchema.parse({})).toEqual({ weight: 1, taper: 0, roughness: 0, seed: 1 });
    expect(LineStyleSchema.safeParse({ weight: 0.1 }).success).toBe(false);
    expect(LineStyleSchema.safeParse({ roughness: 20 }).success).toBe(false);
    expect(parseLineStyle({ ink: "#fff", taper: 0.4 })).toMatchObject({ ink: "#fff", taper: 0.4, weight: 1 });
    expect(parseLineStyle({ weight: 0 })).toBeNull();
    expect(parseLineStyle(null)).toBeNull();

    expect(OverlapOptionsSchema.parse({})).toEqual({ omega: 14, damping: 0.45, lag: 0, suffix: ".rot" });
    expect(OverlapOptionsSchema.safeParse({ damping: 0 }).success).toBe(false);
    expect(OverlapOptionsSchema.safeParse({ suffix: "" }).success).toBe(false);
  });

  it("generates all six textures deterministically with bounded alpha and distinct patterns", () => {
    const signatures = new Set<string>();
    for (const kind of TEXTURE_KINDS) {
      const spec = TextureSchema.parse({ kind, seed: 9, opacity: 0.6, strength: 0.7, scale: 1.25 });
      const a = generateTexture(spec, 48, 32);
      const b = generateTexture(spec, 48, 32);
      expect(a.width).toBe(48);
      expect(a.height).toBe(32);
      expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
      let minA = 255, maxA = 0, nonzero = 0;
      for (let i = 3; i < a.data.length; i += 4) {
        const v = a.data[i]!;
        if (v < minA) minA = v;
        if (v > maxA) maxA = v;
        if (v > 0) nonzero++;
      }
      expect(nonzero).toBeGreaterThan(0);
      expect(minA).toBeGreaterThanOrEqual(0);
      expect(maxA).toBeLessThanOrEqual(153);
      expect(maxA).toBeGreaterThan(minA);
      signatures.add(Buffer.from(a.data).toString("base64"));
      const otherSeed = generateTexture({ ...spec, seed: 10 }, 48, 32);
      expect(Buffer.from(otherSeed.data).equals(Buffer.from(a.data))).toBe(false);
    }
    expect(signatures.size).toBe(TEXTURE_KINDS.length);
    const zero = generateTexture(TextureSchema.parse({ kind: "paper", opacity: 0 }), 8, 8);
    expect(zero.data.every((v, i) => i % 4 !== 3 || v === 0)).toBe(true);
    const empty = generateTexture(TextureSchema.parse({ kind: "paper" }), 0, 10);
    expect(empty.data.length).toBe(0);
  });

  it("composites textures onto raw RGBA deterministically across blend modes", () => {
    const raw = fixtureRaw();
    const spec = TextureSchema.parse({ kind: "canvas", seed: 4, opacity: 0.55, strength: 0.6 });
    const overlay = generateTexture(spec, 32, 24);
    const a = applyTextureToRaw(raw, 32, 24, spec, overlay);
    const b = applyTextureToRaw(raw, 32, 24, spec, overlay);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(raw)).toBe(false);
    expect(a.length).toBe(raw.length);
    expect(diffPixels(a, raw)).toBeGreaterThan(10);
    const invisible = applyTextureToRaw(raw, 32, 24, { ...spec, opacity: 0 });
    expect(invisible.equals(raw)).toBe(true);
    const outputs = new Set<string>();
    for (const blend of ["normal", "multiply", "screen", "overlay", "soft-light"] as const) {
      const out = applyTextureToRaw(raw, 32, 24, { ...spec, blend }, overlay);
      expect(out.length).toBe(raw.length);
      outputs.add(out.toString("base64"));
    }
    expect(outputs.size).toBe(5);
  });

  it("polishes open/closed polylines and builds tapered ribbons deterministically", () => {
    expect(taperFactor(0.5, 1)).toBe(1);
    expect(taperFactor(0, 1)).toBeCloseTo(0.02, 6);
    expect(taperFactor(1, 1)).toBeCloseTo(0.02, 6);
    expect(taperFactor(0.5, 0)).toBe(1);

    const open = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 80, y: 20 }];
    const roughA = roughenPolyline(open, { roughness: 3, seed: 5 }, false);
    const roughB = roughenPolyline(open, { roughness: 3, seed: 5 }, false);
    expect(roughA.length).toBeGreaterThan(open.length);
    expect(roughA[0]).toEqual(open[0]);
    expect(roughA[roughA.length - 1]).toEqual(open[open.length - 1]);
    expect(roughA).toEqual(roughB);
    expect(roughA.some((p, i) => JSON.stringify(p) !== JSON.stringify(open[i] ?? p))).toBe(true);
    const smooth = roughenPolyline(open, { roughness: 0 }, false);
    expect(smooth).toEqual(open);
    const closed = roughenPolyline([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }], { roughness: 2, seed: 1 }, true);
    expect(closed.length).toBeGreaterThan(4);
    expect(closed[0]).toEqual({ x: 0, y: 0 });

    const ribbon = ribbonOutline([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }], 10, 1);
    expect(ribbon.length).toBe(6);
    const widthAt = (i: number) => Math.hypot(ribbon[i]!.x - ribbon[ribbon.length - 1 - i]!.x, ribbon[i]!.y - ribbon[ribbon.length - 1 - i]!.y);
    expect(widthAt(0)).toBeCloseTo(0.2, 5);
    expect(widthAt(1)).toBeCloseTo(10, 5);
    expect(ribbonOutline([{ x: 0, y: 0 }], 4, 1)).toEqual([]);
    expect(ribbonOutline(open, 0, 1)).toEqual([]);
  });
});

describe("craft overlap polish (follow-through)", () => {
  it("resamples plain .rot tracks deterministically and skips looped/non-rot tracks", () => {
    const scene = overlapScene();
    const snapshot = JSON.stringify(scene);
    const res = applyOverlapPolish(scene, { omega: 16, damping: 0.4, lag: 0.05, fps: 24 });
    expect(JSON.stringify(scene)).toBe(snapshot);
    expect(res.candidates).toBe(3);
    expect(res.skipped).toBe(1);
    expect(res.modified).toBe(2);
    expect(res.keys).toBeGreaterThan(8);
    expect(res.options).toEqual({ omega: 16, damping: 0.4, lag: 0.05, suffix: ".rot", fps: 24 });
    expect(res.scene.style["overlap"]).toMatchObject({ omega: 16, damping: 0.4, lag: 0.05, suffix: ".rot", tracks: 2, keys: res.keys });
    expect(res.scene.tracks.find((t) => t.target === "hero.x")).toEqual(scene.tracks.find((t) => t.target === "hero.x"));
    expect(res.scene.tracks.find((t) => t.target === "hero.bunny.rot")).toEqual(scene.tracks.find((t) => t.target === "hero.bunny.rot"));
    const head = res.scene.tracks.find((t) => t.target === "hero.head.rot")!;
    const orig = scene.tracks.find((t) => t.target === "hero.head.rot")!;
    expect(head.kind).toBe("scalar");
    expect(head.keys.length).toBeGreaterThan(orig.keys.length);
    const lastKey = head.keys[head.keys.length - 1]!;
    expect((lastKey.t as number)).toBeGreaterThan(0.8);
    expect(Math.abs((lastKey.v as number) - 0.2)).toBeLessThan(0.02);
    const midTail = (head.keys as Array<{ t: number; v: number }>).some((k) => k.t > 0.8 && Math.abs(k.v - 0.2) > 1e-4);
    expect(midTail).toBe(true);
    const again = applyOverlapPolish(scene, { omega: 16, damping: 0.4, lag: 0.05, fps: 24 });
    expect(JSON.stringify(again.scene)).toBe(JSON.stringify(res.scene));
  });

  it("lag delays the follower, defaults resolve from scene fps, and no-match scenes stay untouched", () => {
    const scene = overlapScene();
    const noLag = applyOverlapPolish(scene, { omega: 16, damping: 0.4, lag: 0, fps: 24 });
    const lagged = applyOverlapPolish(scene, { omega: 16, damping: 0.4, lag: 0.12, fps: 24 });
    const a = noLag.scene.tracks.find((t) => t.target === "hero.head.rot")! as unknown as Track<number>;
    const b = lagged.scene.tracks.find((t) => t.target === "hero.head.rot")! as unknown as Track<number>;
    const va = evaluateTrack(a, 0.2) as number;
    const vb = evaluateTrack(b, 0.2) as number;
    expect(va).toBeGreaterThan(0);
    expect(vb).toBeLessThan(va);
    const defaults = applyOverlapPolish(scene, {});
    expect(defaults.options).toEqual({ omega: 14, damping: 0.45, lag: 0, suffix: ".rot", fps: 24 });
    const twice = applyOverlapPolish(defaults.scene, {});
    expect(twice.options.fps).toBe(24);
    const empty = parseScene({ version: 3, name: "empty", seed: 1, settings: { width: 100, height: 100, background: { color: "#fff" } }, nodes: [], tracks: [] });
    const none = applyOverlapPolish(empty, {});
    expect(none.candidates).toBe(0);
    expect(none.modified).toBe(0);
    expect(none.scene.tracks).toEqual([]);
    const zeroDur = parseScene({
      version: 3, name: "z", seed: 1, settings: { width: 100, height: 100, background: { color: "#fff" } },
      tracks: [{ target: "x.rot", kind: "scalar", keys: [{ t: 1, v: 0 }, { t: 1, v: 1 }] }],
    });
    expect(applyOverlapPolish(zeroDur, {}).skipped).toBe(1);
  });
});

describe("renderer integration for craft style", () => {
  const craftScene = (): SceneDocument => SceneBuilder.create({ width: 96, height: 64, fps: 24, background: "#dbeafe", duration: 1 })
    .shape("ground", { kind: "rect", points: [[0, 50], [96, 50], [96, 64], [0, 64]], fill: "#64748b" })
    .shape("open", { kind: "polyline", points: [[8, 34], [30, 14], [54, 36], [86, 18]], fill: "#1f2937", strokeWidth: 4 })
    .character("hero", buildStickman({ height: 60 }), { x: 48, y: 52 })
    .build();

  it("texture overlay matches CPU compositing, is deterministic, and skips transparent output", () => {
    const base = craftScene();
    const spec = TextureSchema.parse({ kind: "paper", seed: 12, opacity: 0.5, strength: 0.7 });
    const textured: SceneDocument = { ...base, style: { ...base.style, texture: spec } };
    const rawBase = renderRaw(base);
    const rawTex = renderRaw(textured);
    expect(diffPixels(rawBase, rawTex)).toBeGreaterThan(50);
    expect(renderRaw(textured).equals(rawTex)).toBe(true);
    const expected = applyTextureToRaw(rawBase, 96, 64, spec, generateTexture(spec, 96, 64));
    expect(rawTex.equals(expected)).toBe(true);
    expect(hashFrameAt(base, 0.25, { width: 96, height: 64 })).not.toBe(hashFrameAt(textured, 0.25, { width: 96, height: 64 }));
    const rawTransparent = renderRaw(base, 96, 64, { transparentBg: true });
    const rawTransparentTex = renderRaw(textured, 96, 64, { transparentBg: true });
    expect(rawTransparentTex.equals(rawTransparent)).toBe(true);
    const fs = renderFrame(textured, 0.25);
    expect(fs.style?.["texture"]).toEqual(spec);
    expect(fs.style).not.toBe(textured.style);
  });

  it("line style scales/inks/roughs/taper shapes and characters deterministically", () => {
    const base = craftScene();
    const styled: SceneDocument = {
      ...base,
      style: { ...base.style, lines: LineStyleSchema.parse({ weight: 1.8, ink: "#dc2626", taper: 0.7, roughness: 2.2, seed: 3 }) },
    };
    const rawBase = renderRaw(base);
    const rawStyled = renderRaw(styled);
    expect(diffPixels(rawBase, rawStyled)).toBeGreaterThan(50);
    expect(renderRaw(styled).equals(rawStyled)).toBe(true);
    const weightOnly = renderRaw({ ...base, style: { lines: { weight: 2 } } });
    expect(weightOnly.equals(rawBase)).toBe(false);
    const inkOnly = renderRaw({ ...base, style: { lines: { ink: "#dc2626" } } });
    expect(inkOnly.equals(rawBase)).toBe(false);
    expect(inkOnly.equals(rawStyled)).toBe(false);
    const neutral = renderRaw({ ...base, style: { lines: { weight: 1, taper: 0, roughness: 0 } } });
    expect(neutral.equals(rawBase)).toBe(true);
  });

  it("applies texture once after deferred grade in the motion-blur stream path", async () => {
    const base = craftScene();
    const textured: SceneDocument = { ...base, style: { ...base.style, texture: TextureSchema.parse({ kind: "scanlines", seed: 2, opacity: 0.5 }) } };
    const collect = async (scene: SceneDocument): Promise<Buffer[]> => {
      const frames: Buffer[] = [];
      await streamFrames(scene, 0, 2, 64, 48, 24, async (buf) => { frames.push(Buffer.from(buf)); }, undefined, { motionBlur: 0.4 });
      return frames;
    };
    const plain = await collect(base);
    const tex = await collect(textured);
    const texAgain = await collect(textured);
    expect(plain.length).toBe(2);
    expect(tex.length).toBe(2);
    expect(tex[0]!.equals(plain[0]!)).toBe(false);
    expect(tex[1]!.equals(plain[1]!)).toBe(false);
    expect(tex[0]!.equals(texAgain[0]!)).toBe(true);
    expect(tex[1]!.equals(texAgain[1]!)).toBe(true);
    // Texture composites exactly once on top of the graded/blurred output.
    const spec = TextureSchema.parse({ kind: "scanlines", seed: 2, opacity: 0.5 });
    const expected0 = applyTextureToRaw(plain[0]!, 64, 48, spec, generateTexture(spec, 64, 48));
    const expected1 = applyTextureToRaw(plain[1]!, 64, 48, spec, generateTexture(spec, 64, 48));
    expect(tex[0]!.equals(expected0)).toBe(true);
    expect(tex[1]!.equals(expected1)).toBe(true);
  });
});

describe("agent craft tools (set_texture, set_line_style, polish_overlap)", () => {
  const fresh = async () => {
    const ex = createFullExecutor("/tmp/opencode");
    const r = await ex.execute("create_project", { name: "craft", width: 320, height: 180, fps: 24 });
    expect(r.ok).toBe(true);
    return ex;
  };

  it("set_texture sets defaults, clears, validates, and undoes", async () => {
    const ex = await fresh();
    const set = await ex.execute("set_texture", { kind: "watercolor", opacity: 0.6 });
    expect(set.ok).toBe(true);
    if (set.ok) expect((set.result as { texture: { kind: string; seed: number } }).texture).toMatchObject({ kind: "watercolor", opacity: 0.6, seed: 1 });
    expect(ex.project.scene.style["texture"]).toMatchObject({ kind: "watercolor", opacity: 0.6 });
    const missing = await ex.execute("set_texture", { opacity: 0.4 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("VALIDATION");
    const invalid = await ex.execute("set_texture", { kind: "watercolor", opacity: 5 });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe("VALIDATION");
    const badColor = await ex.execute("set_texture", { kind: "paper", color: "blue" });
    expect(badColor.ok).toBe(false);
    const cleared = await ex.execute("set_texture", { clear: true });
    expect(cleared.ok).toBe(true);
    expect(ex.project.scene.style["texture"]).toBeUndefined();
    const undo = await ex.execute("undo", {});
    expect(undo.ok).toBe(true);
    expect(ex.project.scene.style["texture"]).toMatchObject({ kind: "watercolor" });
  });

  it("set_line_style merges fields, clears, rejects empty input and bad values", async () => {
    const ex = await fresh();
    const first = await ex.execute("set_line_style", { weight: 1.8, ink: "#111827" });
    expect(first.ok).toBe(true);
    if (first.ok) expect((first.result as { lines: { weight: number; taper: number; ink: string } }).lines).toMatchObject({ weight: 1.8, ink: "#111827", taper: 0 });
    const second = await ex.execute("set_line_style", { roughness: 2.5, taper: 0.4 });
    expect(second.ok).toBe(true);
    expect(ex.project.scene.style["lines"]).toMatchObject({ weight: 1.8, ink: "#111827", roughness: 2.5, taper: 0.4 });
    const empty = await ex.execute("set_line_style", {});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("VALIDATION");
    const bad = await ex.execute("set_line_style", { weight: 9 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("VALIDATION");
    const cleared = await ex.execute("set_line_style", { clear: true });
    expect(cleared.ok).toBe(true);
    expect(ex.project.scene.style["lines"]).toBeUndefined();
    await ex.execute("undo", {});
    expect(ex.project.scene.style["lines"]).toMatchObject({ weight: 1.8, roughness: 2.5 });
  });

  it("polish_overlap resamples rotation tracks, errors on missing/unpolishable tracks, and undoes", async () => {
    const ex = await fresh();
    const none = await ex.execute("polish_overlap", {});
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.error.code).toBe("NO_ROTATION_TRACKS");
    ex.project.scene.tracks.push(
      scalarTrack("hero.head.rot", [{ t: 0, v: 0 }, { t: 0.4, v: 0.9 }, { t: 0.8, v: 0 }]) as unknown as SceneDocument["tracks"][number],
      { ...(scalarTrack("hero.loop.rot", [{ t: 0, v: 0 }, { t: 0.5, v: 1 }]) as unknown as Record<string, unknown>), loop: "loop" } as unknown as SceneDocument["tracks"][number],
    );
    const originalKeys = JSON.stringify(ex.project.scene.tracks.find((t) => t.target === "hero.head.rot")!.keys);
    const before = ex.project.undoStack.length;
    const res = await ex.execute("polish_overlap", { omega: 16, damping: 0.4, lag: 0.05 });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result).toMatchObject({ candidates: 2, modified: 1, skipped: 1 });
    expect(ex.project.undoStack.length).toBe(before + 1);
    expect(ex.project.scene.style["overlap"]).toMatchObject({ omega: 16, damping: 0.4, lag: 0.05, tracks: 1 });
    const bad = await ex.execute("polish_overlap", { omega: 0.1 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("VALIDATION");
    const undo = await ex.execute("undo", {});
    expect(undo.ok).toBe(true);
    expect(JSON.stringify(ex.project.scene.tracks.find((t) => t.target === "hero.head.rot")!.keys)).toBe(originalKeys);
    expect(ex.project.scene.style["overlap"]).toBeUndefined();
  });

  it("polish_overlap reports NO_POLISHABLE_TRACKS when every match is skipped", async () => {
    const ex = await fresh();
    ex.project.scene.tracks.push(
      { ...(scalarTrack("hero.loop.rot", [{ t: 0, v: 0 }, { t: 0.5, v: 1 }]) as unknown as Record<string, unknown>), loop: "loop" } as unknown as SceneDocument["tracks"][number],
    );
    const res = await ex.execute("polish_overlap", {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("NO_POLISHABLE_TRACKS");
  });
});
