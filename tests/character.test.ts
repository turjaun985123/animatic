import { describe, it, expect } from "vitest";
import { SceneBuilder, parseScene, renderFrame } from "@animatic/core";
import { hashFrames, renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import {
  STUDIO_LOOKS, buildStudioCharacter, buildStudioLook, customizeCharacter,
  summarizeCharacterStyle, StudioCharacterError, OUTFITS, HAIR_STYLES, ACCESSORIES,
} from "@animatic/character";
import { createFullExecutor } from "@animatic/agent";

function sceneWith(def: ReturnType<typeof buildStudioLook>, W = 300, H = 420) {
  return SceneBuilder.create({ width: W, height: H, fps: 24, background: "#e2e8f0", duration: 2 })
    .character("hero", def, { x: W / 2, y: H - 30 })
    .build();
}

describe("Studio Character v2 (v4 P1)", () => {
  it("catalog: 8 unique looks with valid metadata and options", () => {
    expect(STUDIO_LOOKS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(STUDIO_LOOKS.map((l) => l.id)).size).toBe(STUDIO_LOOKS.length);
    for (const l of STUDIO_LOOKS) {
      expect(l.name.length).toBeGreaterThan(1);
      expect(l.description.length).toBeGreaterThan(20);
      expect(l.tags.length).toBeGreaterThan(0);
    }
    expect(OUTFITS).toContain("hoodie");
    expect(HAIR_STYLES).toContain("bun");
    expect(ACCESSORIES).toContain("turban");
  });

  it("every look builds deterministically, validates as a scene, and is rich", () => {
    for (const look of STUDIO_LOOKS) {
      const a = buildStudioLook(look.id);
      const b = buildStudioLook(look.id);
      expect(a).toEqual(b);
      const summary = summarizeCharacterStyle(a);
      expect(summary.outfit).not.toBeNull();
      expect(summary.hairStyle).not.toBeNull();
      expect(summary.bones).toBeGreaterThanOrEqual(33);
      expect(summary.hands).toBe("five");
      const scene = parseScene(sceneWith(a));
      expect(scene.nodes.some((n) => n.type === "character")).toBe(true);
    }
  });

  it("builder validates specs strictly (failure path) and supports all outfit/hair/accessory combos", () => {
    expect(() => buildStudioCharacter({ outfit: "spacesuit" as never })).toThrow(StudioCharacterError);
    expect(() => buildStudioCharacter({ height: 5 })).toThrow(/height|too small|greater/i);
    expect(() => buildStudioCharacter({ base: "martian" })).toThrow(/Unknown character base/);
    expect(() => buildStudioCharacter({ bogus: true } as never)).toThrow(StudioCharacterError);
    const rich = buildStudioCharacter({
      base: "humanoid", outfit: "jacket", hairStyle: "curly", accessories: ["turban", "earrings", "necklace", "watch", "apron", "glasses", "mustache", "beard", "bindi", "scarf"],
      hands: "five", gloves: true, build: "broad", face: { shape: "square", ageLines: true }, palette: { accent: "#22d3ee" },
    });
    const s = summarizeCharacterStyle(rich);
    expect(s.accessories).toHaveLength(10);
    expect(s.outfit).toBe("jacket");
    expect(s.faceShape).toBe("square");
    expect(s.gloves).toBe(true);
    expect(rich.params["glasses"]).toBe(true);
    expect(rich.params["beard"]).toBe(true);
  });

  it("customizeCharacter is pure (does not mutate input) and switches hands cleanly", () => {
    const base = buildStudioLook("ayesha-teacher", { hands: "five" });
    const snapshot = JSON.stringify(base);
    expect(base.rig.bones.length).toBe(39);
    const restyled = customizeCharacter(base, { outfit: "hoodie", hairStyle: "cap", hands: "mitten", gloves: true, accessories: ["watch"], palette: { hoodie: "#111827" } });
    expect(JSON.stringify(base)).toBe(snapshot);
    const s = summarizeCharacterStyle(restyled);
    expect(s.outfit).toBe("hoodie");
    expect(s.hairStyle).toBe("cap");
    expect(s.hands).toBe("mitten");
    expect(s.bones).toBe(19);
    expect(s.gloves).toBe(true);
    expect(() => customizeCharacter(base, { outfit: "armor" as never })).toThrow(StudioCharacterError);
  });

  it("renders each look deterministically to distinct pixels and re-renders identically", () => {
    const hashes = new Set<string>();
    for (const look of STUDIO_LOOKS) {
      const def = buildStudioLook(look.id);
      const scene = sceneWith(def);
      const h = hashFrames(scene, [0, 1], { width: 300, height: 420 });
      expect(h[0]).toMatch(/^[0-9a-f]{64}$/);
      // cache-vs-cold and out-of-order time replay must hash identically (spring cache regression)
      expect(hashFrames(scene, [1], { width: 300, height: 420 })[0]).toBe(h[1]);
      expect(hashFrames(scene, [0], { width: 300, height: 420 })[0]).toBe(h[0]);
      expect(h[0]).not.toBe(h[1]);
      hashes.add(h[0]!);
    }
    expect(hashes.size).toBe(STUDIO_LOOKS.length);
  });

  it("new styling visibly changes pixels relative to the plain preset (outfit/hair/accessories)", () => {
    const plain = buildStudioCharacter({ base: "humanoid" });
    const styled = buildStudioCharacter({ base: "humanoid", outfit: "jacket", hairStyle: "cap", accessories: ["glasses", "scarf", "watch"], face: { shape: "oval" } });
    const a = canvasToRaw(renderFrameToCanvas(renderFrame(sceneWith(plain), 0), { width: 300, height: 420 }));
    const b = canvasToRaw(renderFrameToCanvas(renderFrame(sceneWith(styled), 0), { width: 300, height: 420 }));
    let diff = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 24) diff++;
    expect(diff).toBeGreaterThan(1500);
  });

  it("agent tools: list_character_looks + apply_character_look + add_character with look", async () => {
    const ex = createFullExecutor("/tmp/opencode/character-test-work");
    expect(ex.tools.has("apply_character_look")).toBe(true);
    expect(ex.tools.has("list_character_looks")).toBe(true);
    const listed = await ex.execute("list_character_looks", {});
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const r = listed.result as { count: number; looks: Array<{ id: string }>; options: { outfits: string[] } };
      expect(r.count).toBe(STUDIO_LOOKS.length);
      expect(r.options.outfits).toContain("sari");
    }
    const added = await ex.execute("add_character", { id: "hero", look: "rafi-student", x: 150, y: 300 });
    expect(added.ok).toBe(true);
    if (added.ok) {
      const r = added.result as { kind: string; look: string; style: { bones: number; outfit: string } };
      expect(r.kind).toBe("humanoid");
      expect(r.look).toBe("rafi-student");
      expect(r.style.outfit).toBe("shirt");
      expect(r.style.bones).toBe(39);
    }
    const applied = await ex.execute("apply_character_look", { character: "hero", look: "nadia-street" });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      const r = applied.result as { id: string; outfit: string; accessories: string[]; gloves: boolean; look: string };
      expect(r.id).toBe("hero");
      expect(r.outfit).toBe("hoodie");
      expect(r.gloves).toBe(true);
      expect(r.look).toBe("nadia-street");
    }
    const patched = await ex.execute("apply_character_look", { character: "hero", accessories: ["turban", "necklace"], palette: { accent: "#f97316" } });
    expect(patched.ok).toBe(true);
    if (patched.ok) expect((patched.result as { accessories: string[] }).accessories).toEqual(["turban", "necklace"]);
    const node = ex.project.scene.nodes.find((n) => n.id === "hero");
    expect(node?.type).toBe("character");
    // keep node position intact after restyle
    expect(node?.transform?.x).toBe(150);

    const unknownLook = await ex.execute("apply_character_look", { character: "hero", look: "nope" });
    expect(unknownLook.ok).toBe(false);
    if (!unknownLook.ok) expect(unknownLook.error.code).toBe("LOOK_NOT_FOUND");
    const unknownChar = await ex.execute("apply_character_look", { character: "ghost", outfit: "jacket" });
    expect(unknownChar.ok).toBe(false);
    if (!unknownChar.ok) expect(unknownChar.error.code).toBe("NOT_FOUND");
    const empty = await ex.execute("apply_character_look", { character: "hero" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("VALIDATION");
    const badHeight = await ex.execute("apply_character_look", { character: "hero", height: 300 });
    expect(badHeight.ok).toBe(false);
    const badAdd = await ex.execute("add_character", { id: "x2", look: "not-a-look" });
    expect(badAdd.ok).toBe(false);
    if (!badAdd.ok) expect(badAdd.error.code).toBe("LOOK_NOT_FOUND");
    const plainAdd = await ex.execute("add_character", { id: "plain", preset: "haripada-babu", x: 300, y: 300 });
    expect(plainAdd.ok).toBe(true);
    if (plainAdd.ok) expect((plainAdd.result as { style?: unknown }).style).toBeUndefined();
  });
});

describe("determinism regressions (v4 P1)", () => {
  it("spring characters render identical frames when times are visited out of order or replayed", () => {
    const def = buildStudioLook("ayesha-teacher");
    const scene = sceneWith(def);
    const cold = hashFrames(scene, [0, 0.25, 1.5], { width: 300, height: 420 });
    hashFrames(scene, [2.5, 4], { width: 300, height: 420 });
    const replay = hashFrames(scene, [0, 0.25, 1.5], { width: 300, height: 420 });
    expect(replay).toEqual(cold);
    const warm = hashFrames(scene, [0], { width: 300, height: 420 })[0];
    expect(warm).toBe(cold[0]);
  });
});
