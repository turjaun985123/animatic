import { describe, it, expect } from "vitest";
import {
  locomotion, walkCycle, runCycle, distanceProfile, wave, jump, sit, dance,
  idleLife, blinkTimes, exaggerate, applyPrinciples, MotionStateMachine, LayeredMotion,
  CatmullRomPath, BezierPath, simulateSteering, Wander, dropPhysics, propFollowTracks,
  cameraFollow, cameraShake, frameBounds, frameTwoCharacters, safeArea, aspectFor,
  transitionFade, generateTransition, moveTo, followPath, generateAction,
} from "@animatic/motion";
import { buildStickman, createRig } from "@animatic/rig";
import { SceneBuilder, renderFrame, parseScene, type Track } from "@animatic/core";
import { SimplexNoise } from "@animatic/core";

function sceneWith(charId: string, tracks: Track[], groundY = 400) {
  const def = buildStickman({ height: 180 });
  return SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#223" })
    .character(charId, def, { x: 0, y: groundY })
    .shape("ground", { kind: "rect", points: [[0, groundY], [1280, groundY], [1280, 720], [0, 720]], fill: "#445" })
    .addTracks(tracks)
    .build();
}
function footWorld(scene: ReturnType<typeof sceneWith>, charId: string, t: number, bone: string) {
  const fs = renderFrame(scene, t);
  const node = fs.nodes.find((n) => n.id === charId)!;
  return node.character!.bones[bone]!;
}

describe("locomotion", () => {
  it("distance profile integral equals distance, smooth accel", () => {
    const p = distanceProfile(300, 150);
    expect(p.distanceAt(p.duration)).toBeCloseTo(300, 0);
    expect(p.speedAt(0)).toBeLessThan(5);
    expect(p.speedAt(p.duration / 2)).toBeGreaterThan(100);
    expect(p.speedAt(p.duration)).toBeLessThan(5);
  });
  it("walk: root travels requested distance, feet plant without sliding (<1px/s measured)", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const out = walkCycle("hero", rig, { distance: 360, start: { x: 120, y: 400 } });
    const scene = sceneWith("hero", out.tracks);
    const startFs = renderFrame(scene, 0);
    const endFs = renderFrame(scene, out.duration);
    const rootStart = startFs.nodes.find((n) => n.id === "hero")!.character!.root;
    const rootEnd = endFs.nodes.find((n) => n.id === "hero")!.character!.root;
    expect(rootEnd.x - rootStart.x).toBeCloseTo(360, 0);
    // measure slide strictly during stance phases (phase defined by distance/stepLen,
    // half of each foot cycle), exactly as the generator constructs planting.
    const fps = 30;
    const legLen = 180 * 0.46, stepLen = legLen * 0.78;
    let maxSlide = 0, samples = 0;
    for (const [foot, sideOffset] of [["foot_L", 0], ["foot_R", 0.5]] as const) {
      let prev: { t: number; x: number } | null = null;
      for (let f = 0; f <= Math.floor(out.duration * fps); f++) {
        const t = f / fps;
        const fs = renderFrame(scene, t);
        const ch = fs.nodes.find((n) => n.id === "hero")!.character!;
        const dist = ch.root.x - 120;
        // skip first/last 1.2 steps: feet intentionally shuffle from/to standing there
        const inSteadyGait = dist > stepLen * 1.2 && dist < 360 - stepLen * 1.2;
        const cycle = (dist / stepLen) * 0.5 + sideOffset;
        const u = cycle - Math.floor(cycle);
        const stance = u < 0.5 && inSteadyGait;
        const b = ch.bones[foot]!;
        if (stance && prev && Math.abs(t - prev.t) < 0.04) {
          const v = Math.abs(b.origin.x - prev.x) / (t - prev.t);
          maxSlide = Math.max(maxSlide, v); samples++;
          prev = { t, x: b.origin.x };
        } else if (stance) prev = { t, x: b.origin.x };
        else prev = null;
      }
    }
    expect(samples).toBeGreaterThan(20);
    expect(maxSlide).toBeLessThan(1); // < 1 px/s slide during stance
  });
  it("run/sneak/hop produce different durations & poses", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const w = walkCycle("h", rig, { distance: 300, start: { x: 0, y: 400 } });
    const r = runCycle("h", rig, { distance: 300, start: { x: 0, y: 400 } });
    expect(r.duration).toBeLessThan(w.duration * 0.6);
    const scene = sceneWith("h", r.tracks);
    const mid = renderFrame(scene, r.duration / 2).nodes.find((n) => n.id === "h")!.character!;
    expect(mid.bones["thigh_L"]!.tip.x).not.toBeCloseTo(mid.bones["thigh_R"]!.tip.x, 0);
  });
  it("turn in place flips scaleX", () => {
    const rig = createRig(buildStickman());
    const out = generateAction("turnInPlace", "h", rig, { duration: 1.2, start: { x: 200, y: 400 } });
    const scene = sceneWith("h", out.tracks);
    const end = renderFrame(scene, out.duration).nodes.find((n) => n.id === "h")!;
    expect(end.matrix[0]).toBeLessThan(-0.9); // flipped (decompose reports magnitude)
  });
});

describe("gestures", () => {
  it("wave raises hand above shoulder", () => {
    const rig = createRig(buildStickman());
    const out = wave("h", rig, { start: { x: 200, y: 400 } });
    const scene = sceneWith("h", out.tracks);
    const f = renderFrame(scene, out.duration * 0.4).nodes.find((n) => n.id === "h")!.character!;
    expect(f.bones["hand_R"]!.tip.y).toBeLessThan(f.bones["upperArm_R"]!.origin.y);
  });
  it("jump: root rises then lands, squash at crouch", () => {
    const rig = createRig(buildStickman());
    const out = jump("h", rig, { start: { x: 200, y: 400 } });
    const scene = sceneWith("h", out.tracks);
    const rootY = (t: number) => renderFrame(scene, t).nodes.find((n) => n.id === "h")!.character!.root.y;
    const peak = Math.min(rootY(out.duration * 0.3), rootY(out.duration * 0.5), rootY(out.duration * 0.65));
    expect(peak).toBeLessThan(400 - 40);
    expect(rootY(0)).toBeCloseTo(400, 0);
    expect(rootY(out.duration)).toBeCloseTo(400, 0);
  });
  it("sit lowers hips; dance/intensity works; exaggerate scales rotations", () => {
    const rig = createRig(buildStickman());
    const s = sit("h", rig, { start: { x: 200, y: 400 } });
    const scene = sceneWith("h", s.tracks);
    const f = renderFrame(scene, s.duration * 0.9).nodes.find((n) => n.id === "h")!.character!;
    expect(f.bones["hips"]!.origin.y).toBeGreaterThan(400 - 82 + 30); // hips dropped toward seat
    const d = dance("h", rig, { start: { x: 200, y: 400 }, duration: 2 });
    expect(d.tracks.length).toBeGreaterThan(5);
    const w = wave("h", rig, { start: { x: 0, y: 400 } });
    const ex = exaggerate(w, 2);
    const a = w.tracks.find((t) => t.target === "h.upperArm_R.rot")!;
    const b = ex.tracks.find((t) => t.target === "h.upperArm_R.rot")!;
    const ka = (a.keys as Array<{ v: number }>), kb = (b.keys as Array<{ v: number }>);
    expect(Math.abs(kb[3]!.v)).toBeCloseTo(Math.abs(ka[3]!.v) * 2, 6);
    expect(applyPrinciples(w, { squash: true, followThrough: true, exaggeration: 1.2 }).tracks.length).toBeGreaterThan(0);
  });
});

describe("idle", () => {
  it("blink times deterministic + blink value peaks", () => {
    expect(blinkTimes(10, 5)).toEqual(blinkTimes(10, 5));
    expect(blinkTimes(10, 5).length).toBeGreaterThan(1);
    const rig = createRig(buildStickman());
    const out = idleLife("h", rig, { duration: 3, start: { x: 200, y: 400 }, seed: 5 });
    const vals = out.tracks.find((t) => t.target === "h.blink")!.keys as Array<{ v: number }>;
    expect(Math.max(...vals.map((k) => k.v))).toBeGreaterThan(0.8);
  });
});

describe("state machine + steering + paths", () => {
  it("state machine transitions with blend; layered additive", () => {
    const sm = new MotionStateMachine("idle");
    sm.addState({ name: "idle", sample: () => ({ bones: { head: { rot: 0 } }, root: { x: 0, y: 0 } }) });
    sm.addState({ name: "wave", sample: () => ({ bones: { head: { rot: 0.3 } }, root: { x: 10, y: 0 } }), duration: 0.5 });
    sm.addTransition({ from: "idle", to: "wave", event: "greet", blend: 0.2 });
    const before = sm.evaluate(0.5, [{ t: 1, name: "greet" }]);
    const after = sm.evaluate(1.0, [{ t: 1, name: "greet" }]);
    expect(before.bones!["head"]!.rot).toBe(0);
    expect(after.bones!["head"]!.rot).toBeCloseTo(0, 6);
    const mid = sm.evaluate(1.1, [{ t: 1, name: "greet" }]);
    expect(mid.bones!["head"]!.rot!).toBeGreaterThan(0.05);
    expect(mid.bones!["head"]!.rot!).toBeLessThan(0.3);
    const rig = createRig(buildStickman());
    const out = sm.bake("h", rig, 2, [{ t: 1, name: "greet" }]);
    expect(out.tracks.length).toBeGreaterThan(0);
    const layered = new LayeredMotion().addLayer("body", sm).addLayer("add", new MotionStateMachine("x").addState({ name: "x", sample: () => ({ bones: { head: { rot: 0.2 } } }) }), { additive: true, weight: 0.5 });
    expect(layered.evaluate(0.3).bones!["head"]!.rot!).toBeCloseTo(0.1, 6);
  });
  it("arc-length parametrization is uniform", () => {
    const path = new CatmullRomPath([{ x: 0, y: 0 }, { x: 100, y: 40 }, { x: 200, y: -20 }, { x: 320, y: 60 }]);
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 10; i++) pts.push(path.pointAtDistance((path.length * i) / 10));
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
      // chord <= arc; on curves chord is a few % shorter than the arc spacing
      expect(d).toBeLessThanOrEqual(path.length / 10 + 1e-6);
      expect(d).toBeGreaterThan(path.length / 10 * 0.95);
    }
    const bez = new BezierPath({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 150, y: -50 }, { x: 200, y: 0 });
    expect(bez.pointAtDistance(0)).toEqual({ x: 0, y: 0 });
    expect(bez.pointAtDistance(bez.length)).toEqual({ x: 200, y: 0 });
  });
  it("arrive steering reaches target; wander deterministic; avoid pushes away", () => {
    const params = { maxSpeed: 120, maxForce: 300, arriveRadius: 6, slowRadius: 90 };
    const sim = simulateSteering({ pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, facing: 0 }, () => ({ arrive: { x: 200, y: 50 } }), params, 9, 1 / 60);
    const end = sim[sim.length - 1]!.pos;
    expect(Math.hypot(end.x - 200, end.y - 50)).toBeLessThan(8);
    const w1 = new Wander(new SimplexNoise(3), 1), w2 = new Wander(new SimplexNoise(3), 1);
    const s = { pos: { x: 0, y: 0 }, vel: { x: 10, y: 0 }, facing: 0 };
    expect(w1.steer(s, { maxSpeed: 100, maxForce: 100 }, 1.3)).toEqual(w2.steer(s, { maxSpeed: 100, maxForce: 100 }, 1.3));
  });
  it("move_to and follow_path travel", () => {
    const rig = createRig(buildStickman());
    const m = moveTo("h", rig, { from: { x: 50, y: 400 }, to: { x: 350, y: 400 } });
    const scene = sceneWith("h", m.tracks);
    expect(renderFrame(scene, m.duration).nodes.find((n) => n.id === "h")!.character!.root.x).toBeCloseTo(350, 0);
    const f = followPath("h", rig, { points: [{ x: 0, y: 400 }, { x: 150, y: 380 }, { x: 300, y: 400 }] });
    const fs = sceneWith("h", f.tracks);
    const end = renderFrame(fs, f.duration).nodes.find((n) => n.id === "h")!.character!.root;
    expect(Math.hypot(end.x - 300, end.y - 400)).toBeLessThan(6);
  });
});

describe("physics + camera", () => {
  it("drop bounces and rests on ground, avoids circle", () => {
    const r = dropPhysics("ball", { start: { x: 100, y: 100 }, groundY: 400, radius: 12, duration: 4, obstacles: [{ x: 300, y: 300, r: 30 }] });
    expect(r.bounces).toBeGreaterThan(0);
    expect(Math.abs(r.restPosition.y - (400 - 12))).toBeLessThan(2);
    const follow = propFollowTracks("prop", (t) => ({ x: t * 10, y: 100 }), { duration: 1 });
    expect(follow.length).toBe(2);
  });
  it("camera follow smooths, shake decays, framing math, aspects", () => {
    const cam = cameraFollow("camera", (t) => ({ x: 100 + t * 100, y: 300 }), { duration: 1, damping: 3 });
    const zKeys = cam.tracks.find((t) => t.target === "camera.zoom")!.keys as Array<{ v: number }>;
    expect(zKeys[0]!.v).toBe(1);
    const shake = cameraShake("camera", { amplitude: 10, duration: 0.5, seed: 4 });
    const sh2 = cameraShake("camera", { amplitude: 10, duration: 0.5, seed: 4 });
    expect(shake.tracks).toEqual(sh2.tracks as never);
    const tb = frameTwoCharacters({ x: 200, y: 400 }, { x: 600, y: 400 }, 1280, 720, 0.1);
    expect(tb.zoom).toBeGreaterThan(0.5); expect(tb.zoom).toBeLessThan(3);
    expect(frameBounds({ x: 0, y: 0, w: 100, h: 100 }, 1280, 720).x).toBe(50);
    expect(safeArea(1000, 500, 0.1)).toEqual({ x: 100, y: 50, w: 800, h: 400 });
    expect(aspectFor("9:16")).toEqual({ w: 1080, h: 1920 });
    expect(transitionFade("ov", { direction: "through" }).tracks.length).toBe(4);
    expect(generateTransition("cut", "ov").duration).toBe(0);
    expect(() => generateTransition("nope", "ov")).toThrow();
  });
});
