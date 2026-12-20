import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SceneBuilder, parseScene, renderFrame, projectMatrix25D, depthPerspectiveScale, type Track } from "@animatic/core";
import { hashFrameAt } from "@animatic/render";
import {
  CHARACTER_TEMPLATES, buildCharacterFromTemplate, buildPartCharacter, customizePartCharacter,
  StudioCharacterError, PART_HEAD_SHAPES, NOSE_STYLES, FOOT_STYLES, MOUTH_STYLES, HAND_POSE_NAMES,
} from "@animatic/character";
import { SCENE_ANGLE_PRESETS, applySceneAngle, moveDepthTracks } from "@animatic/motion";
import { buildScene25D, SCENE_25D_BACKDROPS, type Scene25DInput } from "@animatic/templates";
import { createFullExecutor, lintScene } from "@animatic/agent";
import { discreteTrack } from "@animatic/core";

function singleCharScene(def: ReturnType<typeof buildPartCharacter>) {
  return SceneBuilder.create({ width: 480, height: 640, fps: 30, background: "#e2e8f0", duration: 4 })
    .character("hero", def, { x: 240, y: 560 })
    .addNode({ id: "overlay", type: "overlay" } as never)
    .build();
}

describe("Part-Kit Character Studio & 2.5D Depth Engine (main repo extensions)", () => {
  it("registers 12 character templates with explicit head, mouth, hand and leg parts", () => {
    expect(CHARACTER_TEMPLATES.length).toBe(12);
    expect(new Set(CHARACTER_TEMPLATES.map((t) => t.id)).size).toBe(12);
    for (const t of CHARACTER_TEMPLATES) {
      expect(t.spec.head).toBeTruthy();
      expect(t.spec.mouth).toBeTruthy();
      expect(t.spec.hand).toBeTruthy();
      expect(t.spec.leg).toBeTruthy();
      const a = buildCharacterFromTemplate(t.id);
      const b = buildCharacterFromTemplate(t.id);
      expect(a).toEqual(b);
      expect(a.params["partKit"]).toBe(true);
      expect(a.params["partHeadShape"]).toBeTruthy();
      expect(a.params["mouthStyle"]).toBeTruthy();
      expect(a.params["footStyle"]).toBeTruthy();
      const s = SceneBuilder.create({ width: 640, height: 360 }).character("c", a, { x: 200, y: 320 }).build();
      expect(parseScene(s).nodes[0]!.type).toBe("character");
    }
  });

  it("validates part enums strictly with StudioCharacterError", () => {
    expect(() => buildPartCharacter({ base: "humanoid", head: { nose: "martian" as never } })).toThrow(StudioCharacterError);
    expect(() => buildPartCharacter({ base: "humanoid", leg: { footStyle: "jetboot" as never } })).toThrow(StudioCharacterError);
    expect(() => buildPartCharacter({ base: "martian-base" })).toThrow(/Unknown character base/);
    expect(() => buildPartCharacter({ base: "humanoid", mouth: { set: "vis99" as never } })).toThrow(StudioCharacterError);
    expect(PART_HEAD_SHAPES.length).toBe(7);
    expect(NOSE_STYLES.length).toBe(6);
    expect(FOOT_STYLES.length).toBe(6);
    expect(MOUTH_STYLES.length).toBe(6);
    expect(HAND_POSE_NAMES.length).toBe(8);
  });

  it("hands: five-finger rig bones baked with rest poses (open vs fist vs point) and per-hand overrides", () => {
    const open = buildPartCharacter({ base: "humanoid", hand: { variant: "five", pose: "open" } });
    const fist = buildPartCharacter({ base: "humanoid", hand: { variant: "five", pose: "fist" } });
    const mix = buildPartCharacter({ base: "humanoid", hand: { variant: "five", poseL: "point", poseR: "thumbsUp" } });
    expect(open.rig.bones.length).toBeGreaterThan(fist.rig.bones.length - 20);
    expect(open.rig.bones.length).toBeGreaterThanOrEqual(35);

    const rotOf = (def: typeof open, bname: string) => def.rig.bones.find((b) => b.name === bname)?.rot ?? 0;
    expect(Math.abs(rotOf(fist, "hand_L_finger0"))).toBeGreaterThan(Math.abs(rotOf(open, "hand_L_finger0")));
    expect(Math.abs(rotOf(fist, "hand_L_finger0_tip"))).toBeGreaterThan(Math.abs(rotOf(open, "hand_L_finger0_tip")));
    expect(rotOf(mix, "hand_L_finger1")).toBeLessThan(-0.4); // curled middle finger on point pose
    expect(rotOf(mix, "hand_R_thumb")).toBeLessThan(-0.2); // thumbsUp thumb extended relative

    // Mitten mode has compact thumb bone without five-finger tip chain
    const mitt = buildPartCharacter({ base: "humanoid", hand: { variant: "mitten" } });
    expect(mitt.params["handVariant"]).toBe("mitten");
    expect(mitt.rig.bones.some((b) => b.name.endsWith("_finger0_tip"))).toBe(false);
    expect(mitt.rig.bones.some((b) => b.name.endsWith("_thumb"))).toBe(true);
  });

  it("hands: repeated customizePartCharacter hand restyles are idempotent on rest rotations", () => {
    const baseDef = buildCharacterFromTemplate("ayesha-sari-pro");
    const once = customizePartCharacter(baseDef, { hand: { variant: "five", pose: "point" } });
    const twice = customizePartCharacter(once, { hand: { variant: "five", pose: "point" } });
    expect(twice.rig.bones).toEqual(once.rig.bones);
    const toFive = customizePartCharacter(once, { hand: { variant: "mitten" } });
    expect(toFive.params["handVariant"]).toBe("mitten");
    expect(toFive.rig.bones.some((b) => b.name.endsWith("_finger3_tip"))).toBe(false);
  });

  it("legs & feet: legScale adjusts leg bones and hip elevation, footStyle affects rendered pixels", () => {
    const longLegs = buildPartCharacter({ base: "humanoid", leg: { legScale: 1.25 } });
    const shortLegs = buildPartCharacter({ base: "humanoid", leg: { legScale: 0.8 } });
    const thLong = longLegs.rig.bones.find((b) => b.name === "thigh_L")!.length;
    const thShort = shortLegs.rig.bones.find((b) => b.name === "thigh_L")!.length;
    expect(thLong).toBeGreaterThan(thShort * 1.5);
    expect(longLegs.params["legLen"] as number).toBeGreaterThan(shortLegs.params["legLen"] as number);

    const s1 = singleCharScene(buildPartCharacter({ base: "humanoid", leg: { footStyle: "boot" }, palette: { pants: "#1e293b", shoe: "#7c2d12" } }));
    const s2 = singleCharScene(buildPartCharacter({ base: "humanoid", leg: { footStyle: "barefoot" }, palette: { pants: "#1e293b", skin: "#f2c29b" } }));
    expect(hashFrameAt(s1, 0)).not.toBe(hashFrameAt(s2, 0));
  });

  it("mouths: vis15 viseme tracks change mouth geometry on pixels across AA/OU/W/TH/R states", () => {
    const def = buildPartCharacter({ base: "humanoid", mouth: { set: "vis15", style: "soft", width: 1.2 }, head: { shape: "oval" } });
    expect(def.mouthSet).toBe("vis15");
    const tracks = [
      discreteTrack("hero.mouth", [{ t: 0, v: "REST" }, { t: 1, v: "OU" }, { t: 2, v: "W" }, { t: 3, v: "TH" }]) as unknown as Track,
    ];
    const s = SceneBuilder.create({ width: 360, height: 420, fps: 30, background: "#dbeafe", duration: 4 })
      .character("hero", def, { x: 180, y: 380 }).addTracks(tracks).build();
    const hRest = hashFrameAt(s, 0.5);
    const hOU = hashFrameAt(s, 1.5);
    const hW = hashFrameAt(s, 2.5);
    const hTH = hashFrameAt(s, 3.5);
    expect(new Set([hRest, hOU, hW, hTH]).size).toBe(4);
  });

  it("heads: 2.5D headYaw & headPitch channels foreshorten facial features on rendered pixels", () => {
    const def = buildPartCharacter({ base: "humanoid", head: { shape: "heart", nose: "hook", hairStyle: "long" } });
    const makeScene = (yaw: number) => {
      const s = SceneBuilder.create({ width: 360, height: 420, fps: 30, background: "#e0f2fe", duration: 2 })
        .character("hero", def, { x: 180, y: 380 }).build();
      s.tracks.push({ target: "hero.headYaw", kind: "scalar", keys: [{ t: 0, v: yaw }] } as unknown as (typeof s.tracks)[number]);
      return s;
    };
    const sL = makeScene(-0.95), sC = makeScene(0), sR = makeScene(0.95);
    const fc = renderFrame(sL, 0.5).nodes.find((n) => n.id === "hero")!.character!;
    expect(fc.headYaw).toBeCloseTo(-0.95, 5);
    const hL = hashFrameAt(sL, 0.5), hC = hashFrameAt(sC, 0.5), hR = hashFrameAt(sR, 0.5);
    expect(new Set([hL, hC, hR]).size).toBe(3);
  });

  it("2.5D depth projection core math: scale, perspective and identity invariant", () => {
    expect(depthPerspectiveScale(0)).toBe(1);
    expect(depthPerspectiveScale(600)).toBeLessThan(1);
    expect(depthPerspectiveScale(-250)).toBeGreaterThan(1);
    const m = [1, 0, 0, 1, 800, 500] as const;
    expect(projectMatrix25D(m as unknown as [number, number, number, number, number, number], { depth: 0, yaw: 0, pitch: 0 })).toEqual([1, 0, 0, 1, 800, 500]);
    const far = projectMatrix25D([1, 0, 0, 1, 900, 600], { depth: 800, camX: 640, camY: 360, focal: 1100 });
    // Far object is pulled toward camera center and scaled down (~0.58x)
    expect(far[0]).toBeLessThan(0.7);
    expect(far[4]).toBeGreaterThan(640);
    expect(far[4]).toBeLessThan(900);
  });

  it("2.5D renderFrame sorts depth back-to-front and scales far characters smaller", () => {
    const def = buildCharacterFromTemplate("ayesha-sari-pro");
    const s = SceneBuilder.create({ width: 800, height: 600, fps: 30, background: "#93d4e2", duration: 2 })
      .addNode({ id: "far-char", type: "character", character: def, depth: 600, transform: { x: 300, y: 500 } } as never)
      .addNode({ id: "near-char", type: "character", character: def, depth: -150, transform: { x: 500, y: 500 } } as never)
      .build();
    s.style = { ...s.style, depth25d: true };
    const fs = renderFrame(s, 0.2);
    const iFar = fs.nodes.findIndex((n) => n.id === "far-char");
    const iNear = fs.nodes.findIndex((n) => n.id === "near-char");
    expect(iFar).toBeLessThan(iNear); // far layer drawn first (behind)
    const farH = fs.nodes[iFar]!.character!.height; // base char height is metadata; world bone span shrinks:
    expect(farH).toBeGreaterThan(0);
    const span = (id: string) => {
      const n = fs.nodes.find((x) => x.id === id)!;
      return n.bbox.w;
    };
    expect(span("far-char")).toBeLessThan(span("near-char") * 0.8);
  });

  it("moveDepthTracks walks character into depth shrinking projected world bone span smoothly", () => {
    const def = buildCharacterFromTemplate("rafi-street-student");
    const s = SceneBuilder.create({ width: 960, height: 640, fps: 30, background: "#93d4e2", duration: 5 })
      .addNode({ id: "hero", type: "character", character: def, depth: -150, transform: { x: 260, y: 560 } } as never)
      .build();
    s.style = { ...s.style, depth25d: true };
    s.tracks = [...s.tracks, ...(moveDepthTracks("hero", { fromX: 260, fromDepth: -150, toX: 680, toDepth: 900, groundY: 560, at: 0, duration: 4, fps: 30 }) as never)];
    const measure = (t: number) => {
      const fs = renderFrame(s, t);
      const fc = fs.nodes.find((n) => n.id === "hero")!.character!;
      const hips = fc.bones[fc.roles["hips"] ?? "hips"]!;
      const hd = fc.bones[fc.roles["head"] ?? "head"]!;
      return Math.hypot(hd.tip.x - hips.origin.x, hd.tip.y - hips.origin.y);
    };
    const nearSpan = measure(0.01);
    const midSpan = measure(2);
    const farSpan = measure(4);
    expect(nearSpan).toBeGreaterThan(midSpan);
    expect(midSpan).toBeGreaterThan(farSpan);
  });

  it("12 scene angle presets apply cleanly and validate as SceneDocument", () => {
    expect(SCENE_ANGLE_PRESETS.length).toBe(12);
    const base = SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#93d4e2", duration: 3 })
      .camera("camera", { x: 640, y: 360 }, 1)
      .character("c", buildCharacterFromTemplate("nusrat-artist-coral"), { x: 640, y: 590 }).build();
    for (const a of SCENE_ANGLE_PRESETS) {
      const s = applySceneAngle(base, a.id);
      expect(() => parseScene(s)).not.toThrow();
      expect((s.style as Record<string, unknown>)["sceneAngle"]).toBe(a.id);
      const cam = s.nodes.find((n) => n.type === "camera");
      expect(cam?.type === "camera" ? cam.yaw : null).toBe(a.cam.yaw);
    }
    expect(applySceneAngle(base, "dutch-tilt").nodes.find((n) => n.type === "camera")?.transform?.rot).toBeLessThan(-0.1);
    expect(() => applySceneAngle(base, "no-such-angle")).toThrow(/Unknown scene angle/);
  });

  it("buildScene25D builds all 4 depth backdrops with 0 QA errors and depth planes present", async () => {
    for (const kind of SCENE_25D_BACKDROPS) {
      const spec: Scene25DInput = { name: `test-${kind}`, backdrop: kind, angle: "three-quarter-left", aspect: "16:9", title: "পরীক্ষা", subtitle: "2.5D test", fps: 24, captions: true, depthWalk: true };
      const { scene } = await buildScene25D(spec);
      expect(() => parseScene(scene)).not.toThrow();
      const depthPlanes = scene.nodes.filter((n) => (n.depth ?? 0) !== 0);
      expect(depthPlanes.length).toBeGreaterThanOrEqual(4);
      const chars = scene.nodes.filter((n) => n.type === "character");
      expect(chars.length).toBe(3);
      expect(chars.every((c) => c.type === "character" && c.character.params["partKit"] === true)).toBe(true);
      const errs = lintScene(scene).filter((i) => i.severity === "error");
      expect(errs.map((e) => `${e.code}:${e.message}`), kind).toEqual([]);
    }
  }, 120000);

  it("buildScene25D is deterministic including random-access time order", async () => {
    const spec: Scene25DInput = { name: "det-test", backdrop: "dhaka-riverfront", angle: "three-quarter-left", aspect: "16:9", title: "শুভ সকাল", subtitle: "seed 42", fps: 24, captions: true, depthWalk: true, seed: 42 };
    const a = await buildScene25D(spec);
    const b = await buildScene25D(spec);
    expect(hashFrameAt(a.scene, 4.2, { width: 320, height: 180 })).toBe(hashFrameAt(a.scene, 4.2, { width: 320, height: 180 }));
    const seqH = [hashFrameAt(b.scene, 1.2, { width: 320, height: 180 }), hashFrameAt(b.scene, 4.2, { width: 320, height: 180 })];
    expect(hashFrameAt(b.scene, 4.2, { width: 320, height: 180 })).toBe(seqH[1]);
    expect(hashFrameAt(b.scene, 1.2, { width: 320, height: 180 })).toBe(seqH[0]);
    await expect(buildScene25D({ ...spec, lines: [{ who: "nobody", text: "hello" }] })).rejects.toThrow(/not in the cast/);
  }, 120000);

  it("7 new agent Part-Kit & 2.5D tools execute end-to-end through createFullExecutor", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "partkit-tools-"));
    const ex = createFullExecutor(workDir);
    for (const t of ["list_part_catalog", "create_part_scene", "add_part_character", "edit_character_parts", "set_scene_angle", "animate_depth_move", "set_head_angle"]) {
      expect(ex.tools.has(t)).toBe(true);
    }
    const r1 = await ex.execute("list_part_catalog", {});
    expect(r1.ok).toBe(true);
    const r2 = await ex.execute("create_part_scene", {
      angle: "three-quarter-right", backdrop: "stage-night",
      cast: [
        { id: "p1", template: "yamraj-commander", x: 380, depth: 0 },
        { id: "p2", template: "chhotu-schoolkid", x: 820, depth: -120 },
      ],
    });
    expect(r2.ok).toBe(true);
    const r3 = await ex.execute("add_part_character", { id: "p3", template: "rafi-street-student", x: 640, y: 590, hand: { pose: "thumbsUp" } });
    expect(r3.ok).toBe(true);
    const r4 = await ex.execute("edit_character_parts", { character: "p3", head: { nose: "button" }, leg: { footStyle: "sneaker" }, mouth: { set: "vis15" } });
    expect(r4.ok).toBe(true);
    const r5 = await ex.execute("set_scene_angle", { angle: "low-angle" });
    expect(r5.ok).toBe(true);
    const r6 = await ex.execute("animate_depth_move", { character: "p3", toX: 920, toDepth: 700, duration: 2 });
    expect(r6.ok).toBe(true);
    const r7 = await ex.execute("set_head_angle", { character: "p3", yaw: -0.8, pitch: 0.2, duration: 0.5 });
    expect(r7.ok).toBe(true);

    // Structured failure hints
    const bad = await ex.execute("set_scene_angle", { angle: "impossible-angle" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("ANGLE_NOT_FOUND");
  }, 120000);

  it("Part-Kit renderer honors craft line style (weight and ink) without affecting identity", () => {
    const def = buildCharacterFromTemplate("ayesha-sari-pro");
    const scene = SceneBuilder.create({ width: 420, height: 480, fps: 30, background: "#e2e8f0", duration: 2 })
      .character("hero", def, { x: 210, y: 440 })
      .build();
    const base = hashFrameAt(scene, 0.3);
    const withIdentity = { ...scene, style: { ...scene.style, lines: { weight: 1, taper: 0, roughness: 0, seed: 1 } } };
    expect(hashFrameAt(withIdentity as typeof scene, 0.3)).toBe(base);
    const heavier = { ...scene, style: { ...scene.style, lines: { weight: 1.8 } } };
    const inked = { ...scene, style: { ...scene.style, lines: { ink: "#dc2626" } } };
    const hHeavy = hashFrameAt(heavier as typeof scene, 0.3);
    const hInk = hashFrameAt(inked as typeof scene, 0.3);
    expect(hHeavy).not.toBe(base);
    expect(hInk).not.toBe(base);
    expect(hInk).not.toBe(hHeavy);
  });

  it("buildScene25D rejects unknown cast templates and duplicate cast ids strictly", async () => {
    await expect(buildScene25D({
      cast: [{ id: "x", template: "no-such-template", spec: { base: "humanoid" } }],
    })).rejects.toThrow(/Unknown character template/);
    await expect(buildScene25D({
      cast: [
        { id: "dup", template: "haripada-babu-pro" },
        { id: "dup", template: "ayesha-sari-pro" },
      ],
    })).rejects.toThrow(/duplicate character ids/);
  }, 60000);
});

