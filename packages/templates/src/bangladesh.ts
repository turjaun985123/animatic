import { SceneBuilder, type SceneNode, type Track } from "@animatic/core";
import { generateAction } from "@animatic/motion";
import type { BangladeshiCharacterId } from "@animatic/assets";
import { buildBangladeshiCharacter } from "@animatic/assets";
import { addBurnedCaptions, characterRig, DialogueSeq, shiftTracks, voicePitch, type CharacterSlotValue, type TemplateDef } from "./core.js";

const DEFAULT_CAST: CharacterSlotValue[] = [
  { id: "haripada", preset: "haripada-babu", pitch: 104 },
  { id: "ayesha", preset: "ayesha", pitch: 168 },
  { id: "rafi", preset: "rafi", pitch: 184 },
];

function backdrop(b: ReturnType<typeof SceneBuilder.create>): void {
  const shape = (id: string, kind: string, points: Array<[number, number]>, fill: string, z: number, extra: Record<string, unknown> = {}) =>
    b.addNode({ id, type: "shape", z, shape: { kind, points, fill, ...extra } } as SceneNode);
  const ellipse = (id: string, x: number, y: number, rx: number, ry: number, fill: string, z: number) =>
    b.addNode({ id, type: "shape", z, transform: { x, y }, shape: { kind: "ellipse", points: [], rx, ry, fill } } as SceneNode);

  // Far skyline, river and shore are separate depth planes for camera moves.
  shape("far-skyline", "polygon", [[0, 330], [0, 264], [85, 264], [85, 218], [142, 218], [142, 280], [218, 280], [218, 238], [286, 238], [286, 300], [365, 300], [365, 224], [418, 224], [418, 276], [516, 276], [516, 246], [594, 246], [594, 308], [690, 308], [690, 232], [755, 232], [755, 285], [840, 285], [840, 215], [902, 215], [902, 270], [990, 270], [990, 238], [1080, 238], [1080, 336]], "#6da8a4", -90);
  shape("far-windows", "polyline", [[112, 237], [112, 254], [129, 254], [129, 237], [249, 254], [267, 254], [267, 270], [387, 244], [405, 244], [405, 260], [714, 252], [734, 252], [734, 270], [860, 238], [880, 238], [880, 254], [1020, 255], [1042, 255], [1042, 271]], "#d5e9c6", -89, { stroke: "#d5e9c6", strokeWidth: 3 });
  shape("river", "polygon", [[0, 332], [1080, 332], [1080, 492], [0, 474]], "#328f9c", -80);
  shape("river-light-band", "polygon", [[0, 353], [1080, 363], [1080, 371], [0, 361]], "#79c7bd", -79);
  shape("riverboat-hull", "polygon", [[666, 416], [742, 416], [728, 431], [678, 431]], "#b7603a", -75);
  shape("riverboat-sail", "polygon", [[702, 380], [702, 414], [727, 414]], "#fff0c2", -74, { stroke: "#8c6946", strokeWidth: 2 });
  shape("riverboat-mast", "line", [[702, 378], [702, 417]], "#6e4c36", -73, { stroke: "#6e4c36", strokeWidth: 3 });
  for (let i = 0; i < 7; i++) {
    const x = 48 + i * 155;
    shape(`river-ripple-${i}`, "line", [[x, 402 + (i % 2) * 24], [x + 80, 404 + (i % 2) * 24]], "#a5dbca", -77, { stroke: "#a5dbca", strokeWidth: 3 });
  }
  shape("near-bank", "polygon", [[0, 455], [170, 433], [323, 458], [486, 440], [650, 458], [822, 436], [1080, 459], [1080, 600], [0, 600]], "#67935e", -65);
  shape("stage-ground", "rect", [[0, 592], [1080, 592], [1080, 720], [0, 720]], "#d4a76a", -50);
  shape("ground-edge", "line", [[0, 592], [1080, 592]], "#f3d09a", -49, { stroke: "#f3d09a", strokeWidth: 5 });

  // Sun and soft foliage frame the cast without hiding faces or captions.
  ellipse("sun-glow", 950, 112, 72, 72, "#ffe39b", -95);
  ellipse("sun-core", 950, 112, 48, 48, "#fff3c2", -94);
  for (const [i, x] of [42, 1020].entries()) {
    shape(`leaf-stem-${i}`, "line", [[x, 575], [x + (i ? -20 : 24), 430]], "#426f4e", 7, { stroke: "#426f4e", strokeWidth: 8 });
    for (let j = 0; j < 4; j++) ellipse(`leaf-${i}-${j}`, x + (i ? -28 : 32) * (j % 2 ? 1 : -1), 470 - j * 25, 22, 10, j % 2 ? "#518558" : "#7da86b", 8);
  }
  ellipse("foreground-shadow", 540, 611, 380, 25, "rgba(38,56,45,0.20)", -5);
}

export const bangladeshStarter: TemplateDef = {
  id: "bangladesh-starter",
  name: "A Morning in Dhaka",
  description: "A bright layered riverfront scene with three built-in Bangladeshi characters, Bengali dialogue, captions and a friendly wave.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "title", type: "text", default: "শুভ সকাল, ঢাকা!" },
    { name: "subtitle", type: "text", default: "একটি ছোট্ট গল্প, আমাদের বাংলাদেশ থেকে" },
    { name: "lines", type: "list", required: true, item: "dialogue", description: "Bengali dialogue lines as strings or {who,text} records." },
    { name: "cast", type: "list", default: DEFAULT_CAST, item: "character", description: "Character slots with preset IDs: haripada-babu, ayesha, rafi, nusrat." },
    { name: "duration", type: "duration" },
  ],
  validate(values) {
    const errors: string[] = [];
    const cast = Array.isArray(values["cast"]) ? values["cast"] as CharacterSlotValue[] : [];
    const ids = new Set(cast.map((c) => c.id));
    const lines = Array.isArray(values["lines"]) ? values["lines"] as Array<string | { who?: string; text: string }> : [];
    lines.forEach((raw, i) => {
      if (raw && typeof raw === "object" && typeof raw.who === "string" && raw.who && !ids.has(raw.who)) {
        errors.push(`slot "lines"[${i}] references unknown speaker "${raw.who}" (cast ids: ${[...ids].join(", ") || "none"})`);
      }
    });
    return errors;
  },
  sampleData: {
    title: "শুভ সকাল, ঢাকা!",
    subtitle: "একটি ছোট্ট গল্প, আমাদের বাংলাদেশ থেকে",
    lines: [
      { who: "haripada", text: "সুপ্রভাত, ঢাকা!" },
      { who: "ayesha", text: "চলো, শিখি!" },
      { who: "rafi", text: "চলো, সবাই!" },
    ],
    cast: DEFAULT_CAST,
  },
  async build(data, ctx) {
    const cast = data["cast"] as CharacterSlotValue[];
    const byId = new Map(cast.map((c) => [c.id, c]));
    const defaultSpeaker = cast[0]?.id ?? "haripada";
    const seq = new DialogueSeq({ ...ctx, lang: ctx.lang ?? "bn" });
    const dialogue = data["lines"] as Array<string | { who?: string; text: string }>;
    for (const raw of dialogue) {
      const line = typeof raw === "string" ? { who: defaultSpeaker, text: raw } : raw;
      const speaker = byId.get(line.who ?? defaultSpeaker) ?? cast[0] ?? DEFAULT_CAST[0]!;
      await seq.speak(speaker.id, line.text, speaker.pitch ?? voicePitch("narrator"), "bangladesh-starter");
    }
    const duration = Math.max(typeof data["duration"] === "number" ? data["duration"] : 0, seq.endTime + 0.65);
    const b = SceneBuilder.create({ width: 1280, height: 720, fps: ctx.fps ?? 30, background: "#93d4e2", backgroundTo: "#f4d59a", duration, name: "bangladesh-starter" });
    backdrop(b);
    b.text("title", String(data["title"] ?? "শুভ সকাল, ঢাকা!"), { x: 64, y: 92 }, { fontSize: 56, fill: "#123f4a", align: "left", weight: "bold", fontFamily: "Noto Sans Bengali" });
    b.text("subtitle", String(data["subtitle"] ?? ""), { x: 66, y: 132 }, { fontSize: 24, fill: "#315e61", align: "left", fontFamily: "Noto Sans Bengali" });
    b.shape("title-accent", { kind: "rect", points: [[64, 151], [174, 151], [174, 157], [64, 157]], fill: "#f29c4b" });
    b.camera("camera", { x: 640, y: 360, rot: 0 }, 1);

    const positions: Record<string, { x: number; y: number }> = { haripada: { x: 350, y: 590 }, ayesha: { x: 590, y: 590 }, rafi: { x: 823, y: 590 }, nusrat: { x: 730, y: 590 } };
    const motion: Track[] = [...seq.tracks];
    cast.forEach((spec, i) => {
      const preset = spec.preset ?? "rafi";
      const character = buildBangladeshiCharacter(preset as BangladeshiCharacterId, { height: spec.height });
      const pos = positions[spec.id] ?? { x: 330 + i * 190, y: 590 };
      b.character(spec.id, character, pos);
      const node = b.findNode(spec.id);
      if (node) node.z = i * 2;
      if (i === 1 || (cast.length === 1 && i === 0)) {
        const wave = generateAction("wave", spec.id, characterRig({ ...spec, preset }), { start: pos, duration: 1.5, fps: ctx.fps ?? 30, personality: "confident", seed: ctx.seed ?? 17 });
        motion.push(...shiftTracks(wave.tracks as Track[], 1.0));
      }
    });
    b.shape("caption-scrim", { kind: "rect", points: [[0, 620], [1080, 620], [1080, 720], [0, 720]], fill: "#173b3b" });
    const scrim = b.findNode("caption-scrim"); if (scrim) scrim.z = -1;
    const capTracks = addBurnedCaptions(b, 1080, 680, seq.lines, 27);
    const scene = b.addTracks([...motion, ...capTracks] as never[] as Track[]).build();
    const camera = scene.nodes.filter((n) => n.type === "camera");
    const content = scene.nodes.filter((n) => n.type !== "camera" && n.type !== "overlay");
    scene.nodes = [
      { id: "wide-layout", type: "group", transform: { scaleX: 1280 / 1080, scaleY: 1 }, children: content } as SceneNode,
      ...camera,
    ];
    scene.dialogue = seq.lines;
    scene.duration = duration;
    scene.style = { ...scene.style, preset: "bangladesh-starter", locale: "bn-BD", depthPlanes: ["far-skyline", "river", "near-bank", "stage-ground", "actors"], palette: "dhaka-morning" };
    return { scene, adjustments: [] };
  },
};
