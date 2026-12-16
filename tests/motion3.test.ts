import { describe, it, expect } from "vitest";
import { buildStickman, buildHumanoid, createRig, solveFK } from "@animatic/rig";
import {
  ragdollMotion, jumpTrajectory, throwTrajectory, jumpTo, throwTo,
  detectTempo, freestyleDance, bounceDance, simulateFlock, formationPositions, crowdTracks, groupReactionWave,
  punch, kick, hitStopTracks,
  MotionGraph, exportClip, importClip, parseBVH, projectBVH,
  retimeTracks, mirrorTracks, reverseTracks, loopifyTracks,
  autoCutFromDialogue, check180Rule, dollyZoomTracks,
} from "@animatic/motion";
import { SceneBuilder, renderFrame, type Track } from "@animatic/core";

function sceneWith(tracks: Track[], duration: number) {
  return SceneBuilder.create({ width: 800, height: 600, fps: 30, background: "#334155", duration })
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .addTracks(tracks as never)
    .build();
}

describe("ragdoll", () => {
  it("deterministic, falls to ground, blends without pop", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const mk = () => ragdollMotion("hero", rig, { start: { x: 200, y: 400 }, groundY: 400, duration: 1.6, impulse: { x: 180, y: -260 }, blendIn: 0.15, blendOut: 0.3 });
    const a = mk(), b = mk();
    expect(JSON.stringify(a.tracks.map((t) => t.keys))).toBe(JSON.stringify(b.tracks.map((t) => t.keys)));
    const scene = sceneWith(a.tracks, a.duration);
    // character ends near the ground plane (some bone tip at ~ground)
    const endFs = renderFrame(scene, a.duration - 0.05);
    const fc = endFs.nodes.find((n) => n.id === "hero")!.character!;
    const maxY = Math.max(...Object.values(fc.bones).map((x) => Math.max(x.origin.y, x.tip.y)));
    expect(maxY).toBeGreaterThan(360);
    expect(maxY).toBeLessThanOrEqual(405);
    // blend continuity: head bone rot velocity across blend-in boundary is bounded
    const headTrack = a.tracks.find((t) => t.target === "hero.head.rot")!;
    const keys = headTrack.keys as Array<{ t: number; v: number }>;
    let maxVel = 0;
    for (let i = 1; i < keys.length; i++) {
      const dt = keys[i]!.t - keys[i - 1]!.t;
      if (dt > 0) maxVel = Math.max(maxVel, Math.abs(keys[i]!.v - keys[i - 1]!.v) / dt);
    }
    expect(maxVel).toBeLessThan(14); // rad/s, no violent pop
  });
});

describe("trajectory", () => {
  it("jump parabola hits apex and lands on target; throw lands exactly", () => {
    const j = jumpTrajectory({ x: 0, y: 400 }, { x: 240, y: 400 }, 1.2, 90);
    expect(j.posAt(0)).toEqual({ x: 0, y: 400 });
    expect(j.posAt(1.2).x).toBeCloseTo(240, 6);
    expect(j.posAt(0.6).y).toBeCloseTo(310, 5);
    const th = throwTrajectory({ x: 0, y: 0 }, { x: 300, y: 100 }, 0.9, 1400);
    const end = th.posAt(0.9);
    expect(end.x).toBeCloseTo(300, 4);
    expect(end.y).toBeCloseTo(100, 4);
    const rig = createRig(buildStickman({ height: 180 }));
    const jm = jumpTo("hero", rig, { start: { x: 100, y: 400 }, to: { x: 340, y: 400 }, duration: 1.1 });
    const scene = sceneWith(jm.tracks, jm.duration);
    const mid = renderFrame(scene, 0.55).nodes.find((n) => n.id === "hero")!.character!;
    expect(mid.root.y).toBeLessThan(360);
    const endFs = renderFrame(scene, jm.duration);
    expect(endFs.nodes.find((n) => n.id === "hero")!.character!.root.x).toBeCloseTo(340, 0);
    const thr = throwTo("hero", rig, { start: { x: 100, y: 400 }, target: { x: 350, y: 390 }, duration: 1 });
    expect(thr.events.some((e) => e.name === "release")).toBe(true);
  });
});

describe("beat + dance", () => {
  it("detects 120bpm click track and downbeats", () => {
    const sr = 22050;
    const samples = new Float32Array(sr * 6);
    for (let beat = 0; beat < 12; beat++) {
      const start = Math.floor((0.25 + beat * 0.5) * sr);
      for (let i = 0; i < 2205 && start + i < samples.length; i++) {
        samples[start + i] = Math.sin((2 * Math.PI * 1800 * i) / sr) * Math.exp(-i / 180) * (beat % 4 === 0 ? 1 : 0.6);
      }
    }
    const grid = detectTempo({ samples, sampleRate: sr, channelCount: 1, duration: 6 });
    expect(grid.bpm).toBeGreaterThan(112);
    expect(grid.bpm).toBeLessThan(128);
    expect(grid.beats.length).toBeGreaterThanOrEqual(10);
    expect(grid.downbeats.length).toBeGreaterThanOrEqual(2);
  });
  it("freestyle dance is deterministic per seed; bounce follows tempo", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const a = freestyleDance("hero", rig, { start: { x: 200, y: 400 }, duration: 4, seed: 42 });
    const b = freestyleDance("hero", rig, { start: { x: 200, y: 400 }, duration: 4, seed: 42 });
    expect(JSON.stringify(a.tracks.map((t) => [t.target, t.keys]))).toBe(JSON.stringify(b.tracks.map((t) => [t.target, t.keys])));
    const grid = detectTempo({ samples: new Float32Array(22050 * 4), sampleRate: 22050, channelCount: 1, duration: 4 });
    const bounce = bounceDance("hero", rig, { start: { x: 200, y: 400 }, duration: 4, beats: { ...grid, bpm: 120, period: 0.5 } });
    expect(bounce.tracks.length).toBeGreaterThan(5);
  });
});

describe("crowd", () => {
  it("flock sim deterministic + bounded; formations exact", () => {
    const a = simulateFlock({ count: 12, duration: 2, seed: 5, bounds: { minX: 0, maxX: 400, minY: 0, maxY: 300 } });
    const b = simulateFlock({ count: 12, duration: 2, seed: 5, bounds: { minX: 0, maxX: 400, minY: 0, maxY: 300 } });
    expect(a).toEqual(b);
    for (const s of a) for (const ag of s.agents) {
      expect(ag.pos.x).toBeGreaterThanOrEqual(12);
      expect(ag.pos.x).toBeLessThanOrEqual(388);
    }
    const line = formationPositions("line", 5, { center: { x: 100, y: 50 }, spacing: 40 });
    expect(line[0]).toEqual({ x: 20, y: 50 });
    expect(line[4]!.x).toBeCloseTo(180, 6);
    const circle = formationPositions("circle", 8, { center: { x: 0, y: 0 }, spacing: 50 });
    expect(circle.length).toBe(8);
    const tracks = crowdTracks(["a", "b", "c"], { duration: 2, formation: { kind: "line", center: { x: 300, y: 400 } } });
    expect(tracks.some((t) => t.target === "b.root.x")).toBe(true);
    const wave = groupReactionWave(["a", "b"], [{ x: 100, y: 400 }, { x: 300, y: 400 }], { at: 1, center: { x: 100, y: 400 } });
    const aKeys = wave.find((t) => t.target === "a.root.y")!.keys as Array<{ t: number }>;
    const bKeys = wave.find((t) => t.target === "b.root.y")!.keys as Array<{ t: number }>;
    expect(bKeys[0]!.t).toBeGreaterThan(aKeys[0]!.t); // distance delay
  });
});

describe("combat", () => {
  it("punch extends hand forward at impact; hit-stop freezes keys", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const p = punch("hero", rig, { start: { x: 200, y: 400 }, duration: 0.65 });
    const scene = sceneWith(p.tracks, p.duration);
    const impact = renderFrame(scene, 0.42).nodes.find((n) => n.id === "hero")!.character!; // extend key is at t=0.42s
    const shoulder = impact.bones["upperArm_R"]!.origin;
    const hand = impact.bones["hand_R"]!.tip;
    expect(hand.x).toBeGreaterThan(shoulder.x + 20);
    const stopped = hitStopTracks(p.tracks, 0.3, 0.12);
    const keys = stopped.find((t) => t.target === "hero.root.x")!.keys as Array<{ t: number }>;
    expect(keys.some((k) => Math.abs(k.t - 0.42) < 1e-9)).toBe(true);
  });
});

describe("motion graph + edit + BVH", () => {
  it("export/import roundtrip + phase-matched transition", async () => {
    const { walkCycle, wave } = await import("@animatic/motion");
    const rig = createRig(buildStickman({ height: 180 }));
    const w = walkCycle("hero", rig, { distance: 200, start: { x: 100, y: 400 } });
    const wv = wave("hero", rig, { start: { x: 300, y: 400 } });
    const graph = new MotionGraph();
    graph.addClip({ name: "walk", duration: w.duration, tracks: w.tracks, phasePoints: [{ name: "mid", t: w.duration / 2 }], tags: ["loco"] });
    graph.addClip({ name: "wave", duration: wv.duration, tracks: wv.tracks, phasePoints: [{ name: "raise", t: 0.2 }], tags: ["gesture"] });
    const json = exportClip(graph.clips.get("walk")!, "hero");
    const restored = importClip(json, "hero");
    expect(restored.name).toBe("walk");
    expect(restored.tracks.length).toBe(w.tracks.length);
    expect(restored.tracks[0]!.target).toBe(w.tracks[0]!.target);
    const tr = graph.findTransition("walk", "wave");
    expect(Number.isFinite(tr.distance)).toBe(true);
    const blended = graph.blendTransition("hero", rig, "walk", "wave");
    expect(blended.duration).toBeGreaterThan(0);
    expect(blended.tracks.length).toBeGreaterThan(5);
  });
  it("edit ops: retime scales, mirror flips, reverse, loopify shortens", async () => {
    const { walkCycle } = await import("@animatic/motion");
    const rig = createRig(buildStickman({ height: 180 }));
    const w = walkCycle("hero", rig, { distance: 200, start: { x: 100, y: 400 } });
    const fast = retimeTracks(w.tracks, 0.5);
    const fk = fast.find((t) => t.target === "hero.root.x")!.keys as Array<{ t: number }>;
    expect(fk[fk.length - 1]!.t).toBeCloseTo(w.duration * 0.5, 5);
    const mirrored = mirrorTracks(w.tracks, { centerX: 100 });
    const mk = mirrored.find((t) => t.target === "hero.root.x")!.keys as Array<{ t: number; v: number }>;
    expect(mk[mk.length - 1]!.v).toBeCloseTo(100 - 200, 3);
    const reversed = reverseTracks(w.tracks, w.duration);
    const rk = reversed.find((t) => t.target === "hero.root.x")!.keys as Array<{ t: number }>;
    expect(rk[0]!.t).toBeGreaterThanOrEqual(0);
    const looped = loopifyTracks(w.tracks, w.duration);
    expect(looped.duration).toBeLessThanOrEqual(w.duration + 0.2);
    expect(looped.tracks[0]!.loop).toBe("loop");
  });
  it("BVH parse + 2D projection produces root motion", async () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const bvhText = [
      "ROOT Hips",
      "{",
      "\tOFFSET 0 100 0",
      "\tCHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation",
      "\tJOINT Chest",
      "\t{",
      "\t\tOFFSET 0 30 0",
      "\t\tCHANNELS 3 Zrotation Xrotation Yrotation",
      "\t\tEnd Site",
      "\t\t{",
      "\t\t\tOFFSET 0 30 0",
      "\t\t}",
      "\t}",
      "}",
      "MOTION",
      "Frames: 3",
      "Frame Time: 0.033333",
      "0 100 0 0 0 0 0 0 0",
      "5 100 0 15 0 0 25 0 0",
      "10 100 0 30 0 0 40 0 0",
    ].join("\n");
    const parsed = parseBVH(bvhText);
    expect(parsed.joints.map((j) => j.name)).toEqual(["Hips", "Chest"]);
    expect(parsed.frames.length).toBe(3);
    const out = projectBVH(parsed, rig, { roleMap: { Hips: "hips", Chest: "torso" }, scale: 1.8, yUp: true });
    const rx = out.tracks.find((t) => t.target === "{char}.root.x")!;
    expect(rx).toBeDefined();
    const keys = rx.keys as Array<{ t: number; v: number }>;
    expect(keys[keys.length - 1]!.v).toBeGreaterThan(keys[0]!.v);
  });
});

describe("camera v2", () => {
  it("auto-cut alternates closeups and flags 180 crossings; dolly zoom holds subject size", async () => {
    const segs = [
      { start: 0, end: 3, speaker: "mia", speakerPos: { x: 200, y: 500 } },
      { start: 3.2, end: 6, speaker: "leo", speakerPos: { x: 700, y: 500 } },
      { start: 6.2, end: 9, speaker: "mia", speakerPos: { x: 200, y: 500 } },
    ];
    const cut = autoCutFromDialogue("camera", segs, { canvas: { w: 1280, h: 720 } });
    expect(cut.shots.some((s) => s.kind === "closeup" && s.speaker === "leo")).toBe(true);
    expect(cut.tracks.length).toBeGreaterThan(4);
    const crossing = check180Rule([
      { camera: { x: 200, y: 100 }, axisA: { x: 200, y: 500 }, axisB: { x: 700, y: 500 } },
      { camera: { x: 700, y: 100 }, axisA: { x: 200, y: 500 }, axisB: { x: 700, y: 500 } },
    ]);
    // camera directly above axis midpoint on each side: side sign flips across axis line y=500? both above => same side, expect no violation
    expect(crossing).toEqual([]);
    const crossing2 = check180Rule([
      { camera: { x: 450, y: 100 }, axisA: { x: 200, y: 500 }, axisB: { x: 700, y: 500 } },
      { camera: { x: 450, y: 900 }, axisA: { x: 200, y: 500 }, axisB: { x: 700, y: 500 } },
    ]);
    expect(crossing2.length).toBe(1);
    const dz = dollyZoomTracks("camera", { subject: { x: 400, y: 300 }, from: { x: 400, y: 700, zoom: 1 }, zoomTo: 2, duration: 2 });
    const zk = dz.tracks.find((t) => t.target === "camera.zoom")!.keys as Array<{ t: number; v: number }>;
    const yk = dz.tracks.find((t) => t.target === "camera.y")!.keys as Array<{ t: number; v: number }>;
    const size0 = zk[0]!.v * Math.abs(yk[0]!.v - 300);
    const size1 = zk[zk.length - 1]!.v * Math.abs(yk[yk.length - 1]!.v - 300);
    expect(size1).toBeCloseTo(size0, 0);
  });
});

