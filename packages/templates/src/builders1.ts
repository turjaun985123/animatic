/**
 * Templates part 1: explainer, product-demo, story-short, news-bite,
 * quiz, tutorial. Each builder is deterministic for (data, seed) and
 * auto-fits duration to the synthesized dialogue length.
 */
import { SceneBuilder, type Track } from "@animatic/core";
import { generateAction } from "@animatic/motion";
import { DialogueSeq, addBurnedCaptions, characterDefOf, characterRig, voicePitch, shiftTracks, type CharacterSlotValue, type TemplateDef } from "./core.js";

const HOST: CharacterSlotValue = { id: "host", kind: "humanoid", height: 300, pitch: 118, x: 0, y: 0 };
function spec(data: Record<string, unknown>, key: string, fallback: CharacterSlotValue): CharacterSlotValue {
  const v = data[key] as CharacterSlotValue | undefined;
  return v?.id ? { ...fallback, ...v, id: v.id } : fallback;
}
function base(w: number, h: number, bg: string, bgTo: string, duration: number, name: string) {
  return SceneBuilder.create({ width: w, height: h, fps: 30, background: bg, backgroundTo: bgTo, duration, name })
    .shape("ground", { kind: "rect", points: [[0, h * 0.82], [w, h * 0.82], [w, h], [0, h]], fill: "#1e293b" });
}
function place(b: ReturnType<typeof base>, specv: CharacterSlotValue, x: number, y: number) {
  return b.character(specv.id, characterDefOf(specv), { x, y });
}
function fitDuration(want: unknown, needed: number, adjustments: string[]): number {
  if (typeof want === "number" && want > 0 && want < needed) {
    adjustments.push(`duration auto-fit: requested ${want}s extended to ${needed.toFixed(1)}s to fit dialogue`);
    return needed;
  }
  return typeof want === "number" && want > 0 ? want : needed;
}

export const explainer: TemplateDef = {
  id: "explainer", name: "Explainer", description: "Host presents flowing lines to camera with title card and captions.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "title", type: "text", required: true },
    { name: "lines", type: "list", required: true, item: "string", description: "narration lines" },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "narrator" },
    { name: "bgColor", type: "color", default: "#0f2a4a" },
    { name: "duration", type: "duration" },
  ],
  sampleData: { title: "How Rivers Shape Valleys", lines: ["Rivers carve valleys over thousands of years.", "Fast water cuts deep, slow water lays sediment down.", "That is why valleys widen near their mouths."], host: HOST, voice: "narrator" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const seq = new DialogueSeq(ctx);
    const pitch = voicePitch(data["voice"]);
    for (const line of (data["lines"] as string[])) await seq.speak(host.id, line, pitch, "explainer");
    const duration = fitDuration(data["duration"], seq.endTime + 0.6, adjustments);
    const rig = characterRig(host);
    const wave = generateAction("wave", host.id, rig, { start: { x: 640, y: 590 }, duration: 1.4, fps: 30 });
    const b = base(1280, 720, String(data["bgColor"] ?? "#0f2a4a"), "#1d4ed8", duration, "explainer")
      .text("title", String(data["title"]), { x: 640, y: 86 }, { fontSize: 54, fill: "#ffffff", align: "center", weight: "bold" })
      .camera("camera", { x: 640, y: 360, rot: 0 }, 1);
    place(b, host, 640, 590);
    const capTracks = addBurnedCaptions(b, 1280, 720, seq.lines, 36);
    const scene = b.addTracks([...wave.tracks, ...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const productDemo: TemplateDef = {
  id: "product-demo", name: "Product Demo", description: "Presenter demos a product prop with feature callouts and a price card.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "product", type: "text", required: true },
    { name: "features", type: "list", required: true, item: "string" },
    { name: "price", type: "text", default: "" },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "bright" },
    { name: "duration", type: "duration" },
  ],
  sampleData: { product: "TurboBlend Pro", features: ["It blends ice in eight seconds flat.", "The battery runs all week on one charge.", "And it cleans itself with one button."], price: "$129", host: HOST, voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const seq = new DialogueSeq(ctx);
    const pitch = voicePitch(data["voice"]);
    await seq.speak(host.id, `Meet ${String(data["product"])}!`, pitch, "product");
    for (const f of data["features"] as string[]) await seq.speak(host.id, f, pitch, "product");
    const duration = fitDuration(data["duration"], seq.endTime + 0.8, adjustments);
    const rig = characterRig(host);
    const point = generateAction("point", host.id, rig, { start: { x: 420, y: 590 }, duration: 1.6, fps: 30 });
    const b = base(1280, 720, "#111827", "#374151", duration, "product-demo")
      .text("title", String(data["product"]), { x: 640, y: 80 }, { fontSize: 58, fill: "#fde047", align: "center", weight: "bold" })
      .shape("product", { kind: "rect", points: [[820, 300], [980, 300], [980, 520], [820, 520]], fill: "#f59e0b", stroke: "#92400e", strokeWidth: 6 })
      .camera("camera", { x: 640, y: 360, rot: 0 }, 1);
    if (data["price"]) b.text("price", String(data["price"]), { x: 900, y: 600 }, { fontSize: 72, fill: "#34d399", align: "center", weight: "bold" });
    place(b, host, 420, 590);
    const capTracks = addBurnedCaptions(b, 1280, 720, seq.lines, 36);
    const scene = b.addTracks([...point.tracks, ...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const storyShort: TemplateDef = {
  id: "story-short", name: "Story Short", description: "Vertical two-character dialogue story with captions (default cast overridable).",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "lines", type: "list", required: true, item: "dialogue", description: "[{who,text}] or strings alternating" },
    { name: "cast", type: "character", default: { id: "hero", kind: "humanoid", height: 340, pitch: 118 } },
    { name: "duration", type: "duration" },
  ],
  sampleData: { lines: ["The door creaked open at midnight.", "Nobody was supposed to be in the library.", "But someone had left the light on."], cast: { id: "hero", kind: "humanoid", height: 340, pitch: 118 } },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const cast = spec(data, "cast", { id: "hero", kind: "humanoid", height: 340, pitch: 118 });
    const seq = new DialogueSeq(ctx);
    const pitch = cast.pitch ?? 118;
    for (const raw of data["lines"] as Array<string | { who?: string; text: string }>) {
      const line = typeof raw === "string" ? { who: cast.id, text: raw } : raw;
      await seq.speak(line.who ?? cast.id, line.text, pitch, "story");
    }
    const duration = fitDuration(data["duration"], seq.endTime + 1.2, adjustments);
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#232c3f", backgroundTo: "#0b1020", duration, name: "story-short" })
      .shape("ground", { kind: "rect", points: [[0, 1440], [1080, 1440], [1080, 1920], [0, 1920]], fill: "#3f2d20" })
      .camera("camera", { x: 540, y: 1000, rot: 0 }, 1.1);
    place(b, cast, 540, 1440);
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 44);
    const scene = b.addTracks([...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const newsBite: TemplateDef = {
  id: "news-bite", name: "News Bite", description: "Anchor at a desk with headline strap and lower-third name.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "headline", type: "text", required: true },
    { name: "anchorName", type: "text", required: true },
    { name: "line", type: "text", required: true },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "narrator" },
  ],
  sampleData: { headline: "City Library Opens New Night Wing", anchorName: "Rina Das, City Desk", line: "The library will now stay open until midnight, every single day.", host: HOST, voice: "narrator" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const seq = new DialogueSeq(ctx);
    await seq.speak(host.id, String(data["line"]), voicePitch(data["voice"]), "news");
    const duration = seq.endTime + 0.6;
    const b = base(1280, 720, "#7f1d1d", "#450a0a", duration, "news-bite")
      .text("headline", String(data["headline"]), { x: 640, y: 70 }, { fontSize: 48, fill: "#ffffff", align: "center", weight: "bold" })
      .shape("strap", { kind: "rect", points: [[240, 560], [760, 560], [760, 640], [240, 640]], fill: "#f8fafc" })
      .text("lowerThird", String(data["anchorName"]), { x: 500, y: 612 }, { fontSize: 34, fill: "#111827", align: "center", weight: "bold" })
      .shape("desk", { kind: "rect", points: [[380, 470], [900, 470], [900, 600], [380, 600]], fill: "#334155" })
      .camera("camera", { x: 640, y: 360, rot: 0 }, 1);
    place(b, host, 640, 590);
    const capTracks = addBurnedCaptions(b, 1280, 720, seq.lines, 36);
    const scene = b.addTracks([...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const quiz: TemplateDef = {
  id: "quiz", name: "Quiz", description: "Question card with two answer options and a reveal line.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "question", type: "text", required: true },
    { name: "options", type: "list", required: true, item: "string", description: "two answer strings" },
    { name: "answer", type: "text", required: true },
    { name: "host", type: "character", default: { id: "host", kind: "humanoid", height: 320, pitch: 140 } },
    { name: "voice", type: "voice", default: "bright" },
  ],
  sampleData: { question: "Which ocean is the largest?", options: ["Pacific Ocean", "Atlantic Ocean"], answer: "The Pacific Ocean — bigger than all land combined!", host: { id: "host", kind: "humanoid", height: 320, pitch: 140 }, voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", { id: "host", kind: "humanoid", height: 320, pitch: 140 });
    const pitch = Math.min(voicePitch(data["voice"]) + 20, 240);
    const seq = new DialogueSeq(ctx);
    await seq.speak(host.id, String(data["question"]), pitch, "quiz");
    const opts = data["options"] as string[];
    await seq.speak(host.id, `Option A: ${opts[0] ?? ""}. Option B: ${opts[1] ?? ""}.`, pitch, "quiz");
    await seq.speak(host.id, `The answer is: ${String(data["answer"])}`, pitch, "quiz");
    const duration = seq.endTime + 1.0;
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#1e1b4b", backgroundTo: "#312e81", duration, name: "quiz" })
      .shape("ground", { kind: "rect", points: [[0, 1600], [1080, 1600], [1080, 1920], [0, 1920]], fill: "#312e81" })
      .text("question", String(data["question"]), { x: 540, y: 300 }, { fontSize: 64, fill: "#ffffff", align: "center", weight: "bold" })
      .shape("optA", { kind: "rect", points: [[110, 520], [970, 520], [970, 700], [110, 700]], fill: "#7c3aed" })
      .text("optAtext", `A. ${opts[0] ?? ""}`, { x: 540, y: 638 }, { fontSize: 52, fill: "#ffffff", align: "center", weight: "bold" })
      .shape("optB", { kind: "rect", points: [[110, 760], [970, 760], [970, 940], [110, 940]], fill: "#0ea5e9" })
      .text("optBtext", `B. ${opts[1] ?? ""}`, { x: 540, y: 878 }, { fontSize: 52, fill: "#ffffff", align: "center", weight: "bold" })
      .camera("camera", { x: 540, y: 960, rot: 0 }, 1);
    place(b, host, 540, 1600);
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 44);
    const scene = b.addTracks([...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const tutorial: TemplateDef = {
  id: "tutorial", name: "Tutorial", description: "Step-by-step host walkthrough with numbered step cards.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "title", type: "text", required: true },
    { name: "steps", type: "list", required: true, item: "string" },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "narrator" },
  ],
  sampleData: { title: "Make Perfect Tea in 3 Steps", steps: ["Boil fresh water first.", "Pour it over the tea bag and wait two minutes.", "Remove the bag and enjoy."], host: HOST, voice: "narrator" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const seq = new DialogueSeq(ctx);
    const pitch = voicePitch(data["voice"]);
    const steps = data["steps"] as string[];
    for (let i = 0; i < steps.length; i++) await seq.speak(host.id, `Step ${i + 1}. ${steps[i]!}`, pitch, "tutorial");
    const duration = seq.endTime + 0.6;
    const rig = characterRig(host);
    const point = generateAction("point", host.id, rig, { start: { x: 240, y: 590 }, duration: 1.6, fps: 30 });
    const b = base(1280, 720, "#134e4a", "#0f766e", duration, "tutorial")
      .text("title", String(data["title"]), { x: 640, y: 76 }, { fontSize: 52, fill: "#ffffff", align: "center", weight: "bold" })
      .camera("camera", { x: 640, y: 360, rot: 0 }, 1);
    steps.slice(0, 4).forEach((s, i) => {
      const y = 170 + i * 110;
      b.shape(`step${i}`, { kind: "rect", points: [[520, y - 44], [1180, y - 44], [1180, y + 44], [520, y + 44]], fill: "#f0fdfa" });
      b.text(`steptext${i}`, `${i + 1}. ${s}`, { x: 850, y: y + 12 }, { fontSize: 34, fill: "#134e4a", align: "center", weight: "bold" });
    });
    place(b, host, 240, 590);
    const capTracks = addBurnedCaptions(b, 1280, 720, seq.lines, 36);
    const scene = b.addTracks([...point.tracks, ...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};
export { shiftTracks };
