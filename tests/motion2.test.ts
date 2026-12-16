import { describe, it, expect } from "vitest";
import { buildStickman, buildHumanoid, createRig, solveFK, solveCCD, solvePriorityIK, attachHands, handPoseOffsets, countPoseOffsets, gripPoseForProp } from "@animatic/rig";
import { EMOTIONS, blendEmotions, emotionTracks, emotionFromValenceArousal, gazeFollowTracks, locomotion, idleLife } from "@animatic/motion";
import { SceneBuilder, renderFrame, evaluateTrack } from "@animatic/core";
import { renderFramePng } from "@animatic/render";

describe("CCD + priority IK", () => {
  it("CCD moves hand tip toward target", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const target = { x: 120, y: -60 };
    const before = solveFK(rig);
    const beforeD = Math.hypot(before["hand_R"]!.tip.x - target.x, before["hand_R"]!.tip.y - target.y);
    const posed = solveCCD(rig, {}, [{ bone: "hand_R", point: "tip", pos: target }], { iterations: 12 });
    const after = solveFK(rig, posed);
    const afterD = Math.hypot(after["hand_R"]!.tip.x - target.x, after["hand_R"]!.tip.y - target.y);
    expect(afterD).toBeLessThan(beforeD * 0.4);
    expect(afterD).toBeLessThan(25);
  });
  it("priority IK keeps feet planted while reaching hand", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const posed = solvePriorityIK(rig, {}, [
      { bone: "foot_L", point: "origin", pos: { x: -8, y: 0 } },
      { bone: "foot_R", point: "origin", pos: { x: 8, y: 0 } },
      { bone: "hand_R", point: "tip", pos: { x: 65, y: -180 } },
    ], { iterations: 14 });
    const fk = solveFK(rig, posed);
    expect(Math.hypot(fk["foot_L"]!.origin.x + 8, fk["foot_L"]!.origin.y)).toBeLessThan(6);
    expect(Math.hypot(fk["hand_R"]!.tip.x - 65, fk["hand_R"]!.tip.y + 180)).toBeLessThan(30);
  });
});

describe("hands", () => {
  it("attachHands adds five-finger bones; poses curl correctly", () => {
    const def = attachHands(buildHumanoid({ height: 180 }), { variant: "five" });
    const names = def.rig.bones.map((b) => b.name);
    expect(names).toContain("hand_R_finger0");
    expect(names).toContain("hand_R_finger0_tip");
    expect(names).toContain("hand_L_thumb");
    const fist = handPoseOffsets("hand_R", "fist", 1, "five");
    expect(fist["hand_R_finger0"]!.rot!).toBeLessThan(-1);
    const point = handPoseOffsets("hand_R", "point", 1, "five");
    expect(Math.abs(point["hand_R_finger0"]!.rot!)).toBeLessThan(0.1); // index extended
    expect(point["hand_R_finger2"]!.rot!).toBeLessThan(-1); // middle curled
    const count3 = countPoseOffsets("hand_R", 3, 1, "five");
    expect(Math.abs(count3["hand_R_finger2"]!.rot!)).toBeLessThan(0.35);
    expect(count3["hand_R_finger3"]!.rot!).toBeLessThan(-1);
    expect(gripPoseForProp("microphone")).toBe("grip");
    expect(gripPoseForProp("pointer")).toBe("point");
    const mitten = attachHands(buildStickman({ height: 180 }), { variant: "mitten" });
    expect(mitten.rig.bones.some((b) => b.name === "hand_L_finger0")).toBe(true);
  });
});

describe("face v2", () => {
  it("emotion presets + blending + valence/arousal", () => {
    expect(EMOTIONS["angry"]!.au["browLower"]).toBeGreaterThan(0.5);
    expect(EMOTIONS["surprise"]!.au["eyeWide"]).toBeGreaterThan(0.5);
    const blend = blendEmotions("happy", "sad", 0.5);
    expect(blend["mouthCornerUp"]).toBeCloseTo(0.4, 5); // happy 0.8 blended halfway to sad (0)
    const va = emotionFromValenceArousal(0.85, 0.9);
    expect(va.emotion).toBe("excited");
    const tracks = emotionTracks("hero", "angry", { at: 1, duration: 1.2, intensity: 1 });
    const browLower = tracks.find((t) => t.target === "hero.browLower")!;
    expect(browLower).toBeDefined();
    expect(evaluateTrack(browLower as never, 1.6)).toBeGreaterThan(0.5);
    expect(evaluateTrack(browLower as never, 1.0)).toBeCloseTo(0, 5);
  });
  it("AU channels reach FrameCharacter and render", async () => {
    const def = attachHands(buildHumanoid({ height: 200, hair: true }), { variant: "five" });
    const scene = SceneBuilder.create({ width: 320, height: 240, fps: 30, background: "#334155" })
      .character("hero", def, { x: 150, y: 210 })
      .addTracks([
        ...emotionTracks("hero", "angry", { at: 0, duration: 1, intensity: 1.2 }),
        ...gazeFollowTracks("hero", (t) => ({ x: 150 + Math.sin(t * 2) * 120, y: 120 }), { duration: 1, headAt: { x: 150, y: 80 } }),
      ] as never)
      .build();
    const fs = renderFrame(scene, 0.6);
    const fc = fs.nodes.find((n) => n.id === "hero")!.character!;
    expect(fc.au["browLower"]).toBeGreaterThan(0.4);
    expect(Math.abs(fc.gaze.x)).toBeLessThanOrEqual(1);
    const png = await renderFramePng(scene, 0.6, { width: 320, height: 240 });
    expect(png.length).toBeGreaterThan(500);
  });
});

describe("personality + stepped + terrain + foot roll", () => {
  it("lazy personality slows locomotion; energetic speeds it", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const base = locomotion("h", rig, { kind: "walk", distance: 300, start: { x: 0, y: 400 } });
    const lazy = locomotion("h", rig, { kind: "walk", distance: 300, start: { x: 0, y: 400 }, personality: "lazy" });
    const energetic = locomotion("h", rig, { kind: "walk", distance: 300, start: { x: 0, y: 400 }, personality: "energetic" });
    expect(lazy.duration).toBeGreaterThan(base.duration * 1.15);
    expect(energetic.duration).toBeLessThan(base.duration * 0.9);
  });
  it("stepped (on-threes) quantizes sampled poses", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const out = locomotion("h", rig, { kind: "walk", distance: 200, start: { x: 0, y: 400 }, stepped: 3 });
    const rx = out.tracks.find((t) => t.target === "h.root.x")!;
    const keys = rx.keys as Array<{ t: number; v: number }>;
    expect(keys[0]!.v).toBe(keys[1]!.v);
    expect(keys[1]!.v).toBe(keys[2]!.v);
  });
  it("foot roll: toe-up at heel strike, toe-down at toe-off", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const out = locomotion("h", rig, { kind: "walk", distance: 400, start: { x: 100, y: 400 } });
    const scene = SceneBuilder.create({ width: 800, height: 500, fps: 30, background: "#fff", duration: out.duration })
      .character("h", buildStickman({ height: 180 }), { x: 0, y: 0 })
      .addTracks(out.tracks as never)
      .build();
    let minRot = Infinity, maxRot = -Infinity;
    for (let f = 10; f < out.duration * 30 - 10; f++) {
      const fs = renderFrame(scene, f / 30);
      const fr = fs.nodes.find((n) => n.id === "h")!.character!.bones["foot_R"]!;
      minRot = Math.min(minRot, fr.rotWorld);
      maxRot = Math.max(maxRot, fr.rotWorld);
    }
    expect(minRot).toBeLessThan(-0.15); // toe up at strike (dir=1: angle negative)
    expect(maxRot).toBeGreaterThan(0.2); // toe down at off
  });
  it("terrain polyline: feet follow slope height during stance", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const line: Array<[number, number]> = [[0, 400], [300, 460], [600, 400]];
    const out = locomotion("h", rig, { kind: "walk", distance: 420, start: { x: 60, y: 412 }, groundPolyline: line });
    const scene = SceneBuilder.create({ width: 800, height: 600, fps: 30, background: "#fff", duration: out.duration })
      .character("h", buildStickman({ height: 180 }), { x: 0, y: 0 })
      .addTracks(out.tracks as never)
      .build();
    const groundAt = (x: number) => {
      for (let i = 1; i < line.length; i++) {
        if (x <= line[i]![0]) { const [x0, y0] = line[i - 1]!, [x1, y1] = line[i]!; return y0 + (y1 - y0) * ((x - x0) / (x1 - x0)); }
      }
      return line[line.length - 1]![1];
    };
    let checked = 0;
    for (let f = 20; f < out.duration * 30 - 20; f += 3) {
      const fs = renderFrame(scene, f / 30);
      const ch = fs.nodes.find((n) => n.id === "h")!.character!;
      for (const foot of ["foot_L", "foot_R"]) {
        const b = ch.bones[foot]!;
        const gap = groundAt(b.origin.x) - b.origin.y;
        if (gap > -1 && gap < 3) checked++; // planted on the slope surface
      }
    }
    expect(checked).toBeGreaterThan(10);
  });
});
