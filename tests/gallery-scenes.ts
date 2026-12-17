import { SceneBuilder, scalarTrack, discreteTrack, type SceneDocument, type Track, renderFrame } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig, type Rig } from "@animatic/rig";
import {
  walkCycle, runCycle, sneakCycle, hopCycle, generateAction, emotionTracks,
  bounceDance, robotDance, ragdollMotion, generateCombat, dollyZoomTracks, handheldTracks,
  type BeatGrid,
} from "@animatic/motion";
import { bodyTracks, type WorldSpec } from "@animatic/physics";
import { applyStylePackToScene, listStylePacks } from "@animatic/assets";
import { particleEmitter, renderFrameToCanvas, canvasToRaw, applyPostFx, hashFrameRaw } from "@animatic/render";

const W = 320, H = 180, GROUND = 150;
const beats120: BeatGrid = { bpm: 120, period: 0.5, phase: 0, beats: [0, 0.5, 1, 1.5, 2], downbeats: [0, 1, 2], flux: [], hopSec: 0.01 };

function baseScene(name: string, background = "#dbeafe"): ReturnType<typeof SceneBuilder.create> {
  return SceneBuilder.create({ width: W, height: H, fps: 30, background, duration: 2, name })
    .shape("ground", { kind: "rect", points: [[0, GROUND], [W, GROUND], [W, H], [0, H]], fill: "#64748b" });
}
function stickScene(name: string, tracks: Track[]): SceneDocument {
  return baseScene(name)
    .character("hero", buildStickman({ height: 120 }), { x: 0, y: 0 })
    .addTracks(tracks)
    .build();
}
function humanScene(name: string, tracks: Track[]): SceneDocument {
  return baseScene(name, "#1e293b")
    .character("hero", buildHumanoid({ height: 125 }), { x: 160, y: GROUND })
    .addTracks(tracks)
    .build();
}
function rig108(): Rig { return createRig(buildStickman({ height: 120 })); }
function rigHuman(): Rig { return createRig(buildHumanoid({ height: 125 })); }

const loco = (id: string, gen: (cid: string, rig: Rig, o: never) => { tracks: Track[] }) => () =>
  stickScene(id, gen("hero", rig108(), { distance: 120, start: { x: 40, y: GROUND } } as never).tracks);
const act = (name: string) => () => {
  const g = generateAction(name, "hero", rig108(), { start: { x: 160, y: GROUND }, duration: 1.6, fps: 30 });
  return stickScene(`action-${name}`, g.tracks as Track[]);
};
const emo = (name: string) => () => {
  const tracks = [...emotionTracks("hero", name, { at: 0.2, duration: 1.4, intensity: 1 })];
  return humanScene(`emotion-${name}`, tracks);
};
function styleScene(packId: string): SceneDocument {
  const g = generateAction("wave", "hero", rig108(), { start: { x: 160, y: GROUND }, duration: 1.6, fps: 30 });
  const scene = stickScene(`style-${packId}`, g.tracks as Track[]);
  applyStylePackToScene(scene, packId);
  return scene;
}
const lang = (id: string, text: string, fontFamily?: string) => () => {
  const b = baseScene(`lang-${id}`, "#111827")
    .text("caption", text, { x: 160, y: 165 }, { fontSize: 16, fill: "#ffffff", align: "center" });
  const scene = b.build();
  if (fontFamily) {
    const cap = scene.nodes.find((n) => n.id === "caption") as unknown as { fontFamily?: string; weight?: string };
    cap.fontFamily = fontFamily; cap.weight = "bold";
  }
  return scene;
};
function physicsScene(id: string, spec: WorldSpec, shapes: Array<{ id: string; kind: "ellipse" | "rect"; x: number; y: number; rx?: number; ry?: number; points?: Array<[number, number]>; fill: string }>): SceneDocument {
  const b = baseScene(id, "#0f172a");
  for (const s of shapes) {
    if (s.kind === "ellipse") b.shape(s.id, { kind: "ellipse", points: [], rx: s.rx!, ry: s.ry!, fill: s.fill }, { x: s.x, y: s.y });
    else b.shape(s.id, { kind: "rect", points: s.points!, fill: s.fill }, { x: s.x, y: s.y });
  }
  return b.addTracks(bodyTracks(spec, 2, { fps: 30 }) as never).build();
}
function postfxScene(id: string, postfx: Array<Record<string, unknown>>): SceneDocument {
  const scene = baseScene(id, "#334155")
    .shape("sun", { kind: "ellipse", points: [], rx: 22, ry: 22, fill: "#fde047" }, { x: 260, y: 44 })
    .build();
  (scene.style as Record<string, unknown>)["postfx"] = postfx;
  return scene;
}
function cameraScene(id: string, camTracks: Track[]): SceneDocument {
  const g = generateAction("wave", "hero", rig108(), { start: { x: 160, y: GROUND }, duration: 1.6, fps: 30 });
  return baseScene(id)
    .character("hero", buildStickman({ height: 120 }), { x: 0, y: 0 })
    .camera("camera", { x: 160, y: 90, rot: 0 }, 1)
    .addTracks([...(g.tracks as Track[]), ...camTracks])
    .build();
}
function mouthScene(): SceneDocument {
  const tracks: Track[] = [
    discreteTrack("hero.mouth", [{ t: 0.2, v: "MBP" }, { t: 0.5, v: "AI" }, { t: 0.9, v: "O" }, { t: 1.3, v: "E" }, { t: 1.6, v: "REST" }]) as never,
    scalarTrack("hero.jaw", [{ t: 0.2, v: 0.05 }, { t: 0.5, v: 0.8 }, { t: 0.9, v: 0.3 }, { t: 1.3, v: 0.5 }, { t: 1.6, v: 0 }]) as never,
  ];
  return humanScene("lipsync-en", tracks);
}

export interface GalleryEntry { id: string; build: () => SceneDocument }
export const GALLERY: GalleryEntry[] = [
  { id: "loco-walk", build: loco("loco-walk", walkCycle) },
  { id: "loco-run", build: loco("loco-run", runCycle) },
  { id: "loco-sneak", build: loco("loco-sneak", sneakCycle) },
  { id: "loco-hop", build: loco("loco-hop", hopCycle) },
  { id: "action-wave", build: act("wave") },
  { id: "action-point", build: act("point") },
  { id: "action-shrug", build: act("shrug") },
  { id: "action-jump", build: act("jump") },
  { id: "action-clap", build: act("clap") },
  { id: "action-surprisePop", build: act("surprisePop") },
  { id: "emotion-happy", build: emo("happy") },
  { id: "emotion-sad", build: emo("sad") },
  { id: "emotion-angry", build: emo("angry") },
  { id: "emotion-fear", build: emo("fear") },
  { id: "emotion-surprise", build: emo("surprise") },
  { id: "emotion-disgust", build: emo("disgust") },
  ...listStylePacks().map((p) => ({ id: `style-${p.id}`, build: () => styleScene(p.id) })),
  { id: "lang-en", build: lang("en", "Death is certain.") },
  { id: "lang-bn", build: lang("bn", "মৃত্যু অনিবার্য।", "Noto Sans Bengali") },
  { id: "lang-hi", build: lang("hi", "मृत्यु निश्चित है।") },
  { id: "lang-es", build: lang("es", "La muerte es segura.") },
  { id: "dance-bounce", build: () => stickScene("dance-bounce", bounceDance("hero", rig108(), { start: { x: 160, y: GROUND }, duration: 2, beats: beats120, seed: 7 }).tracks) },
  { id: "dance-robot", build: () => stickScene("dance-robot", robotDance("hero", rig108(), { start: { x: 160, y: GROUND }, duration: 2, beats: beats120, seed: 8 }).tracks) },
  { id: "physics-bounce", build: () => physicsScene("physics-bounce", { gravity: 1200, groundY: GROUND, bodies: [{ id: "ball", kind: "circle", x: 80, y: 30, radius: 12, mass: 1, restitution: 0.65, friction: 0.4 }] }, [{ id: "ball", kind: "ellipse", x: 80, y: 30, rx: 12, ry: 12, fill: "#f97316" }]) },
  { id: "physics-collide", build: () => physicsScene("physics-collide", { gravity: 1200, groundY: GROUND, bodies: [{ id: "a", kind: "circle", x: 70, y: 60, radius: 12, vx: 180, mass: 1, restitution: 0.8, friction: 0.2 }, { id: "b", kind: "circle", x: 200, y: 60, radius: 12, vx: -60, mass: 1, restitution: 0.8, friction: 0.2 }] }, [{ id: "a", kind: "ellipse", x: 70, y: 60, rx: 12, ry: 12, fill: "#38bdf8" }, { id: "b", kind: "ellipse", x: 200, y: 60, rx: 12, ry: 12, fill: "#f472b6" }]) },
  { id: "particles-confetti", build: () => baseScene("particles-confetti", "#111827").addNode({ id: "fx", type: "particles", emitter: particleEmitter("confetti", { x: 160, y: 20, seed: 5, rate: 40 }) } as never).build() },
  { id: "particles-sparkle", build: () => baseScene("particles-sparkle", "#111827").addNode({ id: "fx", type: "particles", emitter: particleEmitter("sparkle", { x: 160, y: 80, seed: 3, rate: 30 }) } as never).build() },
  { id: "postfx-posterize", build: () => postfxScene("postfx-posterize", [{ effect: "posterize", levels: 4 }]) },
  { id: "postfx-halftone", build: () => postfxScene("postfx-halftone", [{ effect: "halftone", size: 5 }]) },
  { id: "combat-punch", build: () => stickScene("combat-punch", generateCombat("punch", "hero", rig108(), { start: { x: 160, y: GROUND }, duration: 1.2 }).tracks) },
  { id: "combat-kick", build: () => stickScene("combat-kick", generateCombat("kick", "hero", rig108(), { start: { x: 160, y: GROUND }, duration: 1.2 }).tracks) },
  { id: "camera-dollyzoom", build: () => cameraScene("camera-dollyzoom", dollyZoomTracks("camera", { subject: { x: 160, y: 90 }, from: { x: 160, y: 90, zoom: 1 }, zoomTo: 1.8, duration: 2 }).tracks) },
  { id: "camera-handheld", build: () => cameraScene("camera-handheld", handheldTracks("camera", { from: { x: 160, y: 90, zoom: 1 }, duration: 2, seed: 3 }).tracks) },
  { id: "ragdoll-fall", build: () => stickScene("ragdoll-fall", ragdollMotion("hero", rig108(), { start: { x: 160, y: 60 }, groundY: GROUND, duration: 2, impulse: { x: 60, y: -40 }, spin: 1 }).tracks) },
  { id: "lipsync-en", build: mouthScene },
];

export const GALLERY_TIMES = [0.5, 1.0, 1.5];
export function galleryHash(scene: SceneDocument, t: number): string {
  // Mirror the render pipeline fx: stepped time-snap + grade/grain/lineBoil in
  // the rasterizer, then the buffer postfx stack.
  const style = scene.style as { postfx?: Array<Record<string, unknown>>; grade?: string; grain?: number; lineBoil?: number; stepped?: number };
  const frame = Math.round(t * 30);
  const tt = style.stepped && style.stepped > 1 ? Math.floor(t * 30 / Math.round(style.stepped)) * Math.round(style.stepped) / 30 : t;
  const fs = renderFrame(scene, tt);
  let raw = canvasToRaw(renderFrameToCanvas(fs, { width: W, height: H, grade: style.grade, grain: style.grain, lineBoil: style.lineBoil, frameIndex: frame }));
  if (style.postfx?.length) raw = applyPostFx(raw, W, H, style.postfx as never, frame);
  return hashFrameRaw(raw);
}
export { rigHuman };
