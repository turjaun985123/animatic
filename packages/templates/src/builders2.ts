/**
 * Templates part 2: comedy-skit, lyric-video, testimonial, countdown-list,
 * before-after, announcement.
 */
import { SceneBuilder, discreteTrack, type Track } from "@animatic/core";
import { generateAction } from "@animatic/motion";
import { particleEmitter } from "@animatic/render";
import { DialogueSeq, addBurnedCaptions, characterDefOf, characterRig, voicePitch, type CharacterSlotValue, type TemplateDef } from "./core.js";

function spec(data: Record<string, unknown>, key: string, fallback: CharacterSlotValue): CharacterSlotValue {
  const v = data[key] as CharacterSlotValue | undefined;
  return v?.id ? { ...fallback, ...v, id: v.id } : fallback;
}
function fitDuration(want: unknown, needed: number, adjustments: string[]): number {
  if (typeof want === "number" && want > 0 && want < needed) { adjustments.push(`duration auto-fit: extended ${want}s -> ${needed.toFixed(1)}s`); return needed; }
  return typeof want === "number" && want > 0 ? want : needed;
}
const HOST: CharacterSlotValue = { id: "host", kind: "humanoid", height: 300, pitch: 118 };

export const comedySkit: TemplateDef = {
  id: "comedy-skit", name: "Comedy Skit", description: "Two-character alternating dialogue with a punchline freeze card.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "lines", type: "list", required: true, item: "dialogue", description: "[{who,text}] alternating cast ids" },
    { name: "punchline", type: "text", default: "" },
    { name: "castA", type: "character", default: { id: "a", kind: "humanoid", height: 330, pitch: 105 } },
    { name: "castB", type: "character", default: { id: "b", kind: "humanoid", height: 320, pitch: 150 } },
    { name: "duration", type: "duration" },
  ],
  sampleData: { lines: [{ who: "a", text: "I brought the warranty card!" }, { who: "b", text: "Sir, this is a coffee shop." }, { who: "a", text: "Exactly. Warranty for my coffee." }], punchline: "নিয়ম তো নিয়মই!", castA: { id: "a", kind: "humanoid", height: 330, pitch: 105 }, castB: { id: "b", kind: "humanoid", height: 320, pitch: 150 } },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const castA = spec(data, "castA", { id: "a", kind: "humanoid", height: 330, pitch: 105 });
    const castB = spec(data, "castB", { id: "b", kind: "humanoid", height: 320, pitch: 150 });
    const byId = new Map([[castA.id, castA], [castB.id, castB]]);
    const seq = new DialogueSeq(ctx);
    for (const raw of data["lines"] as Array<string | { who?: string; text: string }>) {
      const line = typeof raw === "string" ? { who: castA.id, text: raw } : raw;
      const who = line.who && byId.has(line.who) ? line.who : castA.id;
      await seq.speak(who, line.text, byId.get(who)!.pitch ?? 118, "skit");
    }
    const punch = String(data["punchline"] ?? "");
    const duration = fitDuration(data["duration"], seq.endTime + (punch ? 2.6 : 0.8), adjustments);
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#292524", backgroundTo: "#1c1917", duration, name: "comedy-skit" })
      .shape("ground", { kind: "rect", points: [[0, 1440], [1080, 1440], [1080, 1920], [0, 1920]], fill: "#44403c" })
      .camera("camera", { x: 540, y: 1000, rot: 0 }, 1.1);
    b.character(castA.id, characterDefOf(castA), { x: 300, y: 1440 });
    b.character(castB.id, characterDefOf(castB), { x: 780, y: 1440 });
    if (punch) b.text("punchline", "", { x: 540, y: 700 }, { fontSize: 72, fill: "#fde047", align: "center", weight: "bold" });
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 44);
    const tracks: Track[] = [...seq.tracks, ...capTracks] as never[];
    if (punch) tracks.push(discreteTrack("punchline.text", [{ t: seq.endTime, v: punch }]) as never);
    const scene = b.addTracks(tracks as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const lyricVideo: TemplateDef = {
  id: "lyric-video", name: "Lyric Video", description: "Big line-by-line lyrics over a gradient; spoken when a voice slot is given, timed-from-text otherwise.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "lines", type: "list", required: true, item: "string" },
    { name: "title", type: "text", default: "" },
    { name: "voice", type: "voice" },
    { name: "bgColor", type: "color", default: "#111827" },
  ],
  sampleData: { lines: ["Under the same old moonlight", "We promised we'd never fall apart", "Every road leads back to you"], title: "Moonlight Promise", voice: "narrator", bgColor: "#111827" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const lines = data["lines"] as string[];
    const seq = new DialogueSeq(ctx);
    const hasVoice = typeof data["voice"] === "string" && data["voice"].length > 0;
    const timings: Array<{ start: number; end: number; text: string }> = [];
    if (hasVoice) {
      const pitch = voicePitch(data["voice"]);
      for (const line of lines) {
        const start = seq.cursor;
        const dur = await seq.speak("singer", line, pitch, "lyric");
        timings.push({ start, end: start + dur, text: line });
      }
    } else {
      let cursor = 0.8;
      for (const line of lines) {
        const dur = Math.max(1.2, line.split(/\s+/).length * 0.42);
        timings.push({ start: cursor, end: cursor + dur, text: line });
        cursor += dur + 0.25;
      }
      seq.cursor = cursor;
    }
    const duration = (hasVoice ? seq.endTime : seq.cursor) + 0.8;
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: String(data["bgColor"] ?? "#111827"), backgroundTo: "#4c1d95", duration, name: "lyric-video" })
      .text("lyric", "", { x: 540, y: 980 }, { fontSize: 68, fill: "#ffffff", align: "center", weight: "bold" })
      .camera("camera", { x: 540, y: 960, rot: 0 }, 1);
    if (data["title"]) b.text("title", String(data["title"]), { x: 540, y: 240 }, { fontSize: 56, fill: "#fde047", align: "center", weight: "bold" });
    if (hasVoice) b.character("singer", characterDefOf({ id: "singer", kind: "humanoid", height: 300 }), { x: 540, y: 1500 });
    const tracks: Track[] = [...seq.tracks];
    tracks.push(discreteTrack("lyric.text", timings.flatMap((t) => [{ t: t.start, v: t.text }, { t: t.end, v: "" }])) as never);
    if (hasVoice) tracks.push(...addBurnedCaptions(b, 1080, 1920, seq.lines, 40));
    const scene = b.addTracks(tracks as never[] as Track[]).build();
    if (hasVoice) scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const testimonial: TemplateDef = {
  id: "testimonial", name: "Testimonial", description: "Close-up speaker with a big quote card and name strap.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "quote", type: "text", required: true },
    { name: "speaker", type: "character", default: HOST },
    { name: "name", type: "text", default: "" },
    { name: "voice", type: "voice", default: "narrator" },
  ],
  sampleData: { quote: "This little machine changed how our whole team works.", speaker: HOST, name: "Rina Das — Happy Customer", voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "speaker", HOST);
    const seq = new DialogueSeq(ctx);
    await seq.speak(host.id, String(data["quote"]), voicePitch(data["voice"]), "testimonial");
    const duration = seq.endTime + 0.8;
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#f8fafc", backgroundTo: "#e2e8f0", duration, name: "testimonial" })
      .shape("ground", { kind: "rect", points: [[0, 1500], [1080, 1500], [1080, 1920], [0, 1920]], fill: "#cbd5e1" })
      .text("quote", `"${String(data["quote"])}"`, { x: 540, y: 420 }, { fontSize: 58, fill: "#1e293b", align: "center", weight: "bold" })
      .camera("camera", { x: 540, y: 960, rot: 0 }, 1.5);
    if (data["name"]) b.text("name", String(data["name"]), { x: 540, y: 1760 }, { fontSize: 44, fill: "#334155", align: "center", weight: "bold" });
    b.character(host.id, characterDefOf(host), { x: 540, y: 1500 });
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 40);
    const scene = b.addTracks([...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const countdownList: TemplateDef = {
  id: "countdown-list", name: "Countdown / List", description: "Numbered countdown beats with a host reveal line.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "items", type: "list", required: true, item: "string" },
    { name: "title", type: "text", default: "Top 3" },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "bright" },
  ],
  sampleData: { items: ["Best sunrise spot in the city", "Cheapest great coffee nearby", "Hidden rooftop garden"], title: "Top 3 Hidden Gems", host: HOST, voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const items = (data["items"] as string[]).slice(0, 5);
    const seq = new DialogueSeq(ctx);
    const pitch = voicePitch(data["voice"]);
    for (let i = items.length - 1; i >= 0; i--) await seq.speak(host.id, `${items.length - i}. ${items[i]!}`, pitch, "countdown");
    const duration = seq.endTime + 0.8;
    const numKeys: Array<{ t: number; v: string }> = [];
    items.forEach((item, i) => {
      const t = 0.8 + i * ((seq.endTime - 0.8) / Math.max(1, items.length));
      numKeys.push({ t, v: `${items.length - i}` });
    });
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#7c2d12", backgroundTo: "#431407", duration, name: "countdown-list" })
      .text("title", String(data["title"] ?? "Top 3"), { x: 540, y: 260 }, { fontSize: 72, fill: "#ffffff", align: "center", weight: "bold" })
      .text("count", "", { x: 540, y: 760 }, { fontSize: 260, fill: "#fde047", align: "center", weight: "bold" })
      .shape("ground", { kind: "rect", points: [[0, 1440], [1080, 1440], [1080, 1920], [0, 1920]], fill: "#431407" })
      .camera("camera", { x: 540, y: 960, rot: 0 }, 1);
    b.character(host.id, characterDefOf(host), { x: 540, y: 1440 });
    const rig = characterRig(host);
    const point = generateAction("point", host.id, rig, { start: { x: 540, y: 1440 }, duration: 1.4, fps: 30 });
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 40);
    const tracks: Track[] = [...point.tracks, ...seq.tracks, ...capTracks] as never[];
    tracks.push(discreteTrack("count.text", numKeys) as never);
    const scene = b.addTracks(tracks as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const beforeAfter: TemplateDef = {
  id: "before-after", name: "Before / After", description: "Same character dull vs vivid side-by-side with labels and a spoken verdict.",
  width: 1280, height: 720, fps: 30,
  slots: [
    { name: "character", type: "character", default: HOST },
    { name: "verdict", type: "text", required: true },
    { name: "voice", type: "voice", default: "bright" },
  ],
  sampleData: { character: HOST, verdict: "Same person, brand new confidence!", voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const base = spec(data, "character", HOST);
    const before: CharacterSlotValue = { ...base, id: "before", colors: { skin: "#9ca3af", shirt: "#6b7280", pants: "#4b5563", hair: "#6b7280", shoe: "#374151" } };
    const after: CharacterSlotValue = { ...base, id: "after", colors: { skin: "#f2c29b", shirt: "#f59e0b", pants: "#2563eb", hair: "#3a2a1e", shoe: "#111827" } };
    const seq = new DialogueSeq(ctx);
    await seq.speak(after.id, String(data["verdict"]), voicePitch(data["voice"]), "beforeafter");
    const duration = seq.endTime + 0.6;
    const b = SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#f8fafc", backgroundTo: "#e2e8f0", duration, name: "before-after" })
      .shape("ground", { kind: "rect", points: [[0, 590], [1280, 590], [1280, 720], [0, 720]], fill: "#cbd5e1" })
      .text("beforeLabel", "BEFORE", { x: 340, y: 120 }, { fontSize: 56, fill: "#6b7280", align: "center", weight: "bold" })
      .text("afterLabel", "AFTER", { x: 940, y: 120 }, { fontSize: 56, fill: "#16a34a", align: "center", weight: "bold" })
      .camera("camera", { x: 640, y: 360, rot: 0 }, 1);
    b.character(before.id, characterDefOf(before), { x: 340, y: 590 });
    b.character(after.id, characterDefOf(after), { x: 940, y: 590 });
    const rig = characterRig(after);
    const wave = generateAction("wave", after.id, rig, { start: { x: 940, y: 590 }, duration: 1.4, fps: 30 });
    const capTracks = addBurnedCaptions(b, 1280, 720, seq.lines, 36);
    const scene = b.addTracks([...wave.tracks, ...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};

export const announcement: TemplateDef = {
  id: "announcement", name: "Announcement", description: "Big center announcement with confetti and a spoken reveal.",
  width: 1080, height: 1920, fps: 30,
  slots: [
    { name: "headline", type: "text", required: true },
    { name: "line", type: "text", required: true },
    { name: "host", type: "character", default: HOST },
    { name: "voice", type: "voice", default: "bright" },
  ],
  sampleData: { headline: "WE ARE OPEN!", line: "Our new night library is open from today, every single day!", host: HOST, voice: "bright" },
  async build(data, ctx) {
    const adjustments: string[] = [];
    const host = spec(data, "host", HOST);
    const seq = new DialogueSeq(ctx);
    await seq.speak(host.id, String(data["line"]), voicePitch(data["voice"]), "announce");
    const duration = seq.endTime + 1.2;
    const rig = characterRig(host);
    const wave = generateAction("wave", host.id, rig, { start: { x: 540, y: 1440 }, duration: 1.8, fps: 30 });
    const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#7c2d12", backgroundTo: "#9a3412", duration, name: "announcement" })
      .text("headline", String(data["headline"]), { x: 540, y: 420 }, { fontSize: 96, fill: "#fde047", align: "center", weight: "bold" })
      .shape("ground", { kind: "rect", points: [[0, 1440], [1080, 1440], [1080, 1920], [0, 1920]], fill: "#431407" })
      .addNode({ id: "confetti", type: "particles", emitter: particleEmitter("confetti", { x: 540, y: 200, seed: 3, rate: 30 }) } as never)
      .camera("camera", { x: 540, y: 960, rot: 0 }, 1);
    b.character(host.id, characterDefOf(host), { x: 540, y: 1440 });
    const capTracks = addBurnedCaptions(b, 1080, 1920, seq.lines, 44);
    const scene = b.addTracks([...wave.tracks, ...seq.tracks, ...capTracks] as never[] as Track[]).build();
    scene.dialogue = seq.lines;
    scene.duration = duration;
    return { scene, adjustments };
  },
};
