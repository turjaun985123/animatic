import { SceneBuilder, scalarTrack, discreteTrack, type SceneDocument, renderFrame } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { wave, walkCycle, jump } from "@animatic/motion";
import { bodyTracks } from "@animatic/physics";
import { applyStylePackToScene } from "@animatic/assets";
import { particleEmitter, renderFrameToCanvas, canvasToRaw, applyPostFx, hashFrameRaw } from "@animatic/render";

function shiftTracks(tracks: ReturnType<typeof walkCycle>["tracks"], dt: number) {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as never));
}
export function goldenSceneA(): SceneDocument {
  const rig = createRig(buildStickman({ height: 180 }));
  const walk = walkCycle("hero", rig, { distance: 200, start: { x: 30, y: 150 } });
  const wv = wave("hero", rig, { start: { x: 230, y: 150 } });
  const jmp = jump("hero", rig, { start: { x: 230, y: 150 } });
  return SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#dbeafe", duration: 6 })
    .shape("ground", { kind: "rect", points: [[0, 150], [320, 150], [320, 180], [0, 180]], fill: "#64748b" })
    .shape("sun", { kind: "ellipse", points: [], rx: 16, ry: 16, fill: "#fde047" }, { x: 280, y: 36 })
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .character("other", buildHumanoid({ height: 170 }), { x: 275, y: 150 })
    .text("title", "GOLDEN", { x: 12, y: 34 }, { fontSize: 18, fill: "#111827" })
    .addTracks([
      ...shiftTracks(walk.tracks, 0),
      ...shiftTracks(wv.tracks, 2.2),
      ...shiftTracks(jmp.tracks, 3.6),
      discreteTrack("hero.mouth", [{ t: 0.5, v: "AI" }, { t: 1.2, v: "O" }, { t: 2.4, v: "E" }, { t: 3.0, v: "MBP" }]) as never,
      scalarTrack("hero.jaw", [{ t: 0.5, v: 0.8 }, { t: 1.2, v: 0.3 }, { t: 2.2, v: 0 }, { t: 2.6, v: 0.6 }, { t: 3.2, v: 0 }]) as never,
    ])
    .build();
}
export function goldenSceneB(): SceneDocument {
  const tracks = bodyTracks({
    gravity: 1200, groundY: 150,
    bodies: [{ id: "ball", kind: "circle", x: 80, y: 30, radius: 14, mass: 1, restitution: 0.6, friction: 0.4 }],
  }, 3, { fps: 30 });
  return SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#0f172a", duration: 3 })
    .shape("ground", { kind: "rect", points: [[0, 150], [320, 150], [320, 180], [0, 180]], fill: "#334155" })
    .shape("ball", { kind: "ellipse", points: [], rx: 14, ry: 14, fill: "#f97316" }, { x: 80, y: 30 })
    .addTracks(tracks as never)
    .build();
}
export function goldenSceneC(): SceneDocument {
  return SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#111827", duration: 3 })
    .addNode({ id: "fx", type: "particles", emitter: particleEmitter("confetti", { x: 160, y: 30, seed: 5, rate: 36 }) } as never)
    .build();
}
export function goldenSceneD(): SceneDocument {
  const scene = SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#334155", backgroundTo: "#f59e0b", duration: 3 })
    .shape("ground", { kind: "rect", points: [[0, 140], [320, 140], [320, 180], [0, 180]], fill: "#166534" })
    .shape("sun", { kind: "ellipse", points: [], rx: 22, ry: 22, fill: "#fde047" }, { x: 260, y: 44 })
    .build();
  (scene.style as Record<string, unknown>)["postfx"] = [{ effect: "posterize", levels: 4 }, { effect: "bloom", threshold: 0.6, strength: 0.5, radius: 4 }];
  return scene;
}
export function goldenSceneE(): SceneDocument {
  const rig = createRig(buildStickman({ height: 180 }));
  const w = wave("hero", rig, { start: { x: 160, y: 150 } });
  const scene = SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#1e293b", duration: 3 })
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .text("caption1", "মৃত্যু অনিবার্য।", { x: 160, y: 158 }, { fontSize: 17, fill: "#ffffff", align: "center" })
    .addTracks(shiftTracks(w.tracks, 0) as never)
    .build();
  const cap = scene.nodes.find((n) => n.id === "caption1") as unknown as { fontFamily?: string; screenSpace?: boolean; weight?: string };
  cap.fontFamily = "Noto Sans Bengali";
  cap.screenSpace = true;
  cap.weight = "bold";
  return scene;
}
export function goldenSceneF(): SceneDocument {
  const scene = goldenSceneA();
  applyStylePackToScene(scene, "chalkboard");
  return scene;
}
export const GOLDEN_SCENES: Array<{ name: string; build: () => SceneDocument; times: number[] }> = [
  { name: "A-demo", build: goldenSceneA, times: [0, 0.33, 0.66, 1, 1.33, 1.66, 2, 2.33, 2.66, 3, 3.33, 3.66, 4, 4.33, 4.66, 5, 5.33, 5.66, 5.9, 6] },
  { name: "B-physics", build: goldenSceneB, times: [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8] },
  { name: "C-particles", build: goldenSceneC, times: [0.2, 0.6, 1, 1.4, 1.8, 2.2, 2.6, 2.9] },
  { name: "D-postfx", build: goldenSceneD, times: [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8] },
  { name: "E-bangla", build: goldenSceneE, times: [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8] },
  { name: "F-stylepack", build: goldenSceneF, times: [0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6] },
];
export function goldenHash(scene: SceneDocument, t: number): string {
  const width = 320, height = 180;
  const fs = renderFrame(scene, t);
  let raw = canvasToRaw(renderFrameToCanvas(fs, { width, height }));
  const postfx = (scene.style as { postfx?: Array<Record<string, unknown>> }).postfx;
  if (postfx?.length) raw = applyPostFx(raw, width, height, postfx as never, Math.round(t * 30));
  return hashFrameRaw(raw);
}
