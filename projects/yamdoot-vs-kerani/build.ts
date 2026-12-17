#!/usr/bin/env tsx
/**
 * যমদূত বনাম সরকারি কেরানি — Animatic project builder.
 *
 * Usage:
 *   npx tsx projects/yamdoot-vs-kerani/build.ts [--preview|--final] [--eleven] [--synth]
 *
 * Voices:
 *   - ElevenLabs (default when ELEVENLABS_API_KEY + voice IDs are configured):
 *     per-character voices from voices.json (or ELEVENLABS_VOICE_* env vars).
 *   - Local fallback: Animatic Bangla formant synth (no key needed) so the
 *     project always renders. Force with --synth.
 * Outputs: out/scene.json, out/voices/*.wav (cached), out/*.mp4, out/contact-sheet.png
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SceneBuilder, renderFrame, scalarTrack, discreteTrack, hashSeed,
  type SceneDocument, type Track, type Vec2, type FrameCharacter,
} from "@animatic/core";
import { buildHumanoid, createRig, type Rig } from "@animatic/rig";
import {
  generateAction, idleLife, cameraPan, propFollowTracks, type MotionOutput,
} from "@animatic/motion";
import {
  formantSynthesize, lipSyncFromAudio, ElevenLabsTTSAdapter,
  decodeAudioFile, writeWavFile, type DecodedAudio,
} from "@animatic/lipsync";
import { makeBackground } from "@animatic/assets";
import { addRoomDressing } from "./dressing.js";
import { getLineAudio, loadProjectEnv } from "./voice.js";
import { renderVideo, contactSheet } from "@animatic/render";
import { lintScene, emotionTracks } from "@animatic/agent";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
const voicesDir = join(outDir, "voices");
const W = 1080, H = 1920, FPS = 30;
const GROUND_Y = 1440;
const BN_FONT = "Noto Sans Bengali";

interface ScriptLine { who?: string; text?: string; stage?: string; action?: string; direction?: 1 | -1; camera?: string; emotion?: string; duration?: number }
interface Script { title: string; characters: Record<string, { nameBn: string; pitch: number; description: string }>; lines: ScriptLine[]; punchline: string }
interface VoicesConfig { modelId: string; outputFormat: string; languageCode: string; characters: Record<string, { voiceId: string; stability?: number; similarityBoost?: number; style?: number; env?: string }> }

const args = process.argv.slice(2);
const modeFinal = args.includes("--final");
const forceEleven = args.includes("--eleven");
const forceSynth = args.includes("--synth");

function shiftTracks(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as unknown as Track));
}
function mergeOutputs(outputs: MotionOutput[], dt = 0): Track[] {
  return outputs.flatMap((o) => shiftTracks(o.tracks, dt));
}

interface ScheduledLine { line: ScriptLine; who: string; start: number; end: number; audio: DecodedAudio; file?: string }

async function main(): Promise<void> {
  const envLoaded = await loadProjectEnv(here);
  if (envLoaded.length) console.log(`[yamdoot] loaded env keys from .env: ${envLoaded.join(", ")}`);
  const script = JSON.parse(await readFile(join(here, "script.json"), "utf8")) as Script;
  const voices = JSON.parse(await readFile(join(here, "voices.json"), "utf8")) as VoicesConfig;
  const hasKey = !!process.env["ELEVENLABS_API_KEY"];
  const useEleven = forceEleven || (!forceSynth && hasKey && Object.values(voices.characters).some((c) => c.voiceId || (c.env && process.env[c.env])));
  if (forceEleven && !hasKey) throw new Error("--eleven requires ELEVENLABS_API_KEY env var. Unset it (or pass --synth) for local fallback.");
  console.log(`[yamdoot] voice mode: ${useEleven ? "ElevenLabs" : "local Bangla formant synth (fallback)"}`);
  if (!useEleven && hasKey) console.log("[yamdoot] NOTE: an ElevenLabs key was found but no voice IDs are configured (voices.json / ELEVENLABS_VOICE_*), so local synth is being used. Run list-voices.ts to pick Bangla voices, fill voices.json, then rebuild with --eleven.");

  // --- Pass 1: voice + timing (scale synth pace to land ~54s of speech) ---
  const gap = 0.28;
  let synthUnit = 0.145;
  let scheduled: ScheduledLine[] = [];
  const scheduleWith = async (unit: number): Promise<{ lines: ScheduledLine[]; totalSpeech: number }> => {
    let cursor = 0.9;
    const out: ScheduledLine[] = [];
    let totalSpeech = 0;
    for (const line of script.lines) {
      if (line.stage || !line.text) {
        out.push({ line, who: line.who ?? "yamdoot", start: cursor, end: cursor + (line.duration ?? 1.2), audio: { samples: new Float32Array(0), sampleRate: 22050, channelCount: 1, duration: line.duration ?? 1.2 } });
        cursor += (line.duration ?? 1.2) + gap;
        continue;
      }
      const who = line.who!;
      const { audio, source, file } = await getLineAudio(line, who, script, voices, useEleven, unit);
      if (out.length === 0 || source !== "cache") console.log(`  voice[${source}] ${who}: ${audio.duration.toFixed(1)}s — ${line.text.slice(0, 32)}…`);
      out.push({ line, who, start: cursor, end: cursor + audio.duration, audio, file });
      totalSpeech += audio.duration;
      cursor += audio.duration + gap;
    }
    return { lines: out, totalSpeech };
  };
  let first = await scheduleWith(synthUnit);
  if (!useEleven) {
    const targetSpeech = 45;
    const factor = Math.min(1.35, Math.max(0.45, targetSpeech / Math.max(1, first.totalSpeech)));
    if (Math.abs(factor - 1) > 0.04) {
      synthUnit = synthUnit * factor;
      console.log(`[yamdoot] scaling synth pace x${factor.toFixed(2)} (unit=${synthUnit.toFixed(3)}) to target ~60s total`);
      first = await scheduleWith(synthUnit);
    }
  }
  scheduled = first.lines;
  const punchStart = scheduled[scheduled.length - 1]!.end + 0.5;
  const totalDuration = punchStart + 3.2;
  console.log(`[yamdoot] ${scheduled.filter((s) => s.line.text).length} spoken lines, total ~${totalDuration.toFixed(1)}s`);

  // --- Characters ---
  const yamdootDef = buildHumanoid({
    height: 620, hair: false, eyeStyle: "dot",
    colors: { skin: "#cbd5e1", shirt: "#111827", pants: "#030712", hair: "#000000", shoe: "#000000", line: "#000000", robe: "#0b0f19" },
  });
  yamdootDef.params = { ...yamdootDef.params, outfit: "robe", hairStyle: "hood", horns: true, beard: true };
  yamdootDef.springs = [];
  const haripadaDef = buildHumanoid({
    height: 560, hair: false,
    colors: { skin: "#cf955e", shirt: "#f3ead8", pants: "#6b6259", hair: "#9ca3af", shoe: "#292524", line: "#1c1917", kurta: "#f3ead8", mustache: "#6b7280" },
  });
  haripadaDef.params = { ...haripadaDef.params, outfit: "kurta", hairStyle: "side", mustache: true };
  const yamrajDef = buildHumanoid({
    height: 520, hair: true,
    colors: { skin: "#c9b8a3", shirt: "#312e81", pants: "#1e1b4b", hair: "#6b7280", shoe: "#000000", line: "#000000", robe: "#241d4f" },
  });
  yamrajDef.params = { ...yamrajDef.params, outfit: "robe", hairStyle: "cap", beard: true };
  yamrajDef.springs = []; // background character: hair springs are invisible here and cost a full-scene sim per substep
  const rigs: Record<string, Rig> = { yamdoot: createRig(yamdootDef), haripada: createRig(haripadaDef), yamraj: createRig(yamrajDef) };
  const starts: Record<string, Vec2> = {
    yamdoot: { x: 300, y: GROUND_Y },
    haripada: { x: 770, y: GROUND_Y },
    yamraj: { x: 150, y: GROUND_Y },
  };

  const builder = SceneBuilder.create({ width: W, height: H, fps: FPS, background: "#232c3f", backgroundTo: "#0b1020", name: script.title, duration: totalDuration, seed: 7 });
  for (const n of makeBackground("room", "bg", W, H, { skyTop: "#2e3a4f", ground: "#4a3220" })) builder.addNode(n);
  addRoomDressing(builder, W, H);
  builder.camera("camera", { x: 540, y: 1120, rot: 0 }, 1.15);
  builder.addNode({ id: "overlay", type: "overlay" } as never);
  builder.character("yamdoot", yamdootDef, { x: starts.yamdoot!.x, y: GROUND_Y });
  builder.character("haripada", haripadaDef, { x: starts.haripada!.x, y: GROUND_Y });
  builder.character("yamraj", yamrajDef, { x: starts.yamraj!.x, y: GROUND_Y });
  // props (positions driven by follow tracks below)
  builder.group("glasses", { x: 0, y: 0 }, [
    { id: "glassL", type: "shape", shape: { kind: "ellipse", points: [], rx: 27, ry: 21, stroke: "#111827", strokeWidth: 4 }, transform: { x: -21, y: 0 } } as never,
    { id: "glassR", type: "shape", shape: { kind: "ellipse", points: [], rx: 27, ry: 21, stroke: "#111827", strokeWidth: 4 }, transform: { x: 21, y: 0 } } as never,
    { id: "glassBridge", type: "shape", shape: { kind: "line", points: [[-6, -3], [6, -3]], stroke: "#111827", strokeWidth: 4 } } as never,
  ]);
  builder.group("teacup", { x: 0, y: 0 }, [
    { id: "cupSaucer", type: "shape", shape: { kind: "ellipse", points: [], rx: 30, ry: 9, fill: "#e7e5e4", stroke: "#57534e", strokeWidth: 3 }, transform: { x: 0, y: 16 } } as never,
    { id: "cupBody", type: "shape", shape: { kind: "rect", points: [[-20, -18], [20, -18], [16, 14], [-16, 14]], fill: "#fafaf9", stroke: "#57534e", strokeWidth: 3 } } as never,
    { id: "cupTea", type: "shape", shape: { kind: "ellipse", points: [], rx: 17, ry: 6, fill: "#92400e" }, transform: { x: 0, y: -16 } } as never,
  ]);
  builder.group("warrant", { x: 0, y: 0 }, [
    { id: "scroll", type: "shape", shape: { kind: "rect", points: [[-15, -78], [15, -78], [15, 78], [-15, 78]], fill: "#fef3c7", stroke: "#92400e", strokeWidth: 3 } } as never,
    { id: "scrollSeal", type: "shape", shape: { kind: "ellipse", points: [], rx: 10, ry: 10, fill: "#b91c1c" }, transform: { x: 0, y: 52 } } as never,
  ]);
  builder.group("phone", { x: 0, y: 0 }, [
    { id: "phoneBody", type: "shape", shape: { kind: "rect", points: [[-14, -30], [14, -30], [14, 30], [-14, 30]], fill: "#111827", stroke: "#000000", strokeWidth: 3 } } as never,
    { id: "phoneScreen", type: "shape", shape: { kind: "rect", points: [[-9, -22], [9, -22], [9, 18], [-9, 18]], fill: "#67e8f9" } } as never,
  ]);
  // dawn warm overlay + captions + punchline
  builder.shape("dawn", { kind: "rect", points: [[0, 0], [W, 0], [W, H], [0, H]], fill: "#f59e0b" }, {});
  (builder.findNode("dawn") as unknown as { opacity?: number }).opacity = 0;
  const cap1 = builder.text("caption1", "", { x: W / 2, y: 1744 }, { fontSize: 40, fill: "#ffffff", align: "center" });
  void cap1;
  builder.text("caption2", "", { x: W / 2, y: 1798 }, { fontSize: 40, fill: "#ffffff", align: "center" });
  builder.text("punchline", script.punchline, { x: W / 2, y: 880 }, { fontSize: 46, fill: "#fde68a", align: "center" });
  for (const id of ["caption1", "caption2", "punchline"]) {
    const node = builder.findNode(id) as unknown as { screenSpace?: boolean };
    node.screenSpace = true; // burned-in subtitles: always on screen regardless of camera cuts
  }
  for (const id of ["caption1", "caption2", "punchline"]) {
    const node = builder.findNode(id) as unknown as { fontFamily?: string; weight?: string; z?: number };
    node.fontFamily = BN_FONT;
    node.weight = "bold";
    node.z = 60;
  }

  const allTracks: Track[] = [];
  // idle life for everyone (full duration; gestures/dialogue layer on top)
  for (const who of ["yamdoot", "haripada"] as const) {
    const idle = idleLife(who, rigs[who]!, { duration: totalDuration, start: starts[who]!, seed: who === "yamdoot" ? 11 : 23, intensity: who === "yamdoot" ? 1 : 0.55 });
    allTracks.push(...idle.tracks);
  }
  // yamraj hidden except during his phone line
  const yamrajLine = scheduled.find((s) => s.who === "yamraj");
  const visKeys: Array<{ t: number; v: boolean }> = [{ t: 0, v: false }];
  if (yamrajLine) visKeys.push({ t: yamrajLine.start - 0.3, v: true }, { t: yamrajLine.end + 0.2, v: false });
  allTracks.push(discreteTrack("yamraj.visible", visKeys) as unknown as Track);
  // subdued idle for yamraj
  allTracks.push(...idleLife("yamraj", rigs.yamraj!, { duration: totalDuration, start: starts.yamraj!, seed: 5, intensity: 0.4 }).tracks);

  // dialogue (lip-sync + performance) with emotion presets first
  for (const s of scheduled) {
    if (!s.line.text) continue;
    const who = s.who;
    if (s.line.emotion) allTracks.push(...emotionTracks(who, s.start, s.end, s.line.emotion));
    const result = await lipSyncFromAudio(s.audio, s.line.text, who, {
      fps: FPS, speakerOffset: s.start, visemeSet: "vis9", performance: true,
      ...(who === "yamdoot" ? { articulationStrength: 1.25 } : { articulationStrength: 0.8 }),
    });
    allTracks.push(...result.tracks);
    console.log(`  lipsync ${who} @${s.start.toFixed(1)}s qa=${JSON.stringify({ off: Math.round(result.qa.offsetMs), closed: Math.round(result.qa.closedOnSpeechPct), flicker: +result.qa.flickerPerSec.toFixed(1) })}`);
  }
  // gestures / stage actions
  const addGesture = (who: string, action: string, at: number, opts: { duration?: number; direction?: 1 | -1; intensity?: number; seatHeight?: number; writing?: boolean } = {}) => {
    const out = generateAction(action, who, rigs[who]!, {
      start: starts[who]!, duration: opts.duration, direction: opts.direction,
      intensity: opts.intensity ?? (who === "yamdoot" ? 1.15 : 0.6), fps: FPS,
      seatHeight: opts.seatHeight, writing: opts.writing,
    });
    allTracks.push(...shiftTracks(out.tracks, at));
    return out.duration;
  };
  for (const s of scheduled) {
    const line = s.line;
    if (line.action) {
      const who = s.who;
      if (line.action === "sit") {
        const legLen = (rigs[who]!.def.params["legLen"] as number) ?? 280;
        addGesture(who, "sit", s.start, { duration: line.duration ?? 3.2, seatHeight: legLen * 0.82, writing: true });
      } else {
        addGesture(who, line.action, s.start + 0.12, { direction: line.direction, duration: line.duration });
      }
    }
  }
  // entrance: yamdoot emerges at hook (walk a few px in + surprise pop at line 1 handled by point)
  allTracks.push(...shiftTracks(generateAction("surprisePop", "yamdoot", rigs.yamdoot!, { start: starts.yamdoot!, fps: FPS, intensity: 0.9 }).tracks, 0.15));

  // camera: wide base, closeups on cue words
  const camWide = { x: 540, y: 1120, zoom: 1.15, rot: 0 };
  const camYam = { x: 300, y: 1010, zoom: 2.05, rot: 0 };
  const camHari = { x: 770, y: 1010, zoom: 2.05, rot: 0 };
  let curCam = camWide;
  const panTo = (to: typeof camWide, at: number, dur = 0.45) => {
    const out = cameraPan("camera", to, { duration: dur, fps: FPS, from: curCam });
    allTracks.push(...shiftTracks(out.tracks, at));
    curCam = to;
  };
  for (const s of scheduled) {
    const cam = s.line.camera;
    if (!cam) continue;
    const mid = s.start + (s.end - s.start) * 0.52;
    if (cam === "yamClose") panTo(camYam, s.start);
    else if (cam === "yamCloseAtThirdCopy") panTo(camYam, mid);
    else if (cam === "hariClose") panTo(camHari, s.start);
    else if (cam === "wide") panTo(camWide, s.start);
  }
  // dawn segment: back wide as sun rises
  const dawnLine = scheduled.find((s) => s.line.stage?.includes("আবেদন"));
  const dawnStart = dawnLine ? dawnLine.start : totalDuration * 0.7;
  panTo(camWide, Math.max(0, dawnStart - 0.4), 0.8);
  allTracks.push(scalarTrack("dawn.opacity", [
    { t: 0, v: 0 }, { t: dawnStart - 0.5, v: 0 }, { t: dawnStart + 4, v: 0.16 }, { t: totalDuration, v: 0.1 },
  ]) as unknown as Track);
  // clock hands spin fast at dawn; sun rises in the window; door glow fades after entrance
  allTracks.push(scalarTrack("clockMin.rot", [
    { t: 0, v: 0.7 }, { t: dawnStart, v: 1.5 }, { t: dawnStart + 4, v: 1.5 + Math.PI * 8 }, { t: totalDuration, v: 1.5 + Math.PI * 8 },
  ]) as unknown as Track);
  allTracks.push(scalarTrack("clockHour.rot", [
    { t: 0, v: 2.4 }, { t: dawnStart, v: 2.7 }, { t: dawnStart + 4, v: 2.7 + (Math.PI * 2) / 3 }, { t: totalDuration, v: 2.7 + (Math.PI * 2) / 3 },
  ]) as unknown as Track);
  allTracks.push(scalarTrack("sunrise.y", [
    { t: 0, v: 775 }, { t: dawnStart - 1, v: 775 }, { t: dawnStart + 5, v: 520 }, { t: totalDuration, v: 520 },
  ]) as unknown as Track);
  allTracks.push(scalarTrack("sunrise.opacity", [
    { t: 0, v: 0 }, { t: dawnStart - 1, v: 0 }, { t: dawnStart + 1, v: 1 }, { t: totalDuration, v: 1 },
  ]) as unknown as Track);
  allTracks.push(scalarTrack("doorGlow.opacity", [
    { t: 0, v: 0.28 }, { t: 3, v: 0 }, { t: totalDuration, v: 0 },
  ]) as unknown as Track);

  // captions: chunk each line into <=2 caption rows
  const cap1Keys: Array<{ t: number; v: string }> = [{ t: 0, v: "" }];
  const cap2Keys: Array<{ t: number; v: string }> = [{ t: 0, v: "" }];
  for (const s of scheduled) {
    if (!s.line.text) continue;
    const chunks = chunkBangla(s.line.text, 18);
    cap1Keys.push({ t: s.start, v: chunks[0] ?? "" });
    cap2Keys.push({ t: s.start, v: chunks[1] ?? "" });
    cap1Keys.push({ t: s.end + 0.05, v: "" });
    cap2Keys.push({ t: s.end + 0.05, v: "" });
  }
  allTracks.push(discreteTrack("caption1.text", cap1Keys) as unknown as Track);
  allTracks.push(discreteTrack("caption2.text", cap2Keys) as unknown as Track);
  allTracks.push(discreteTrack("punchline.visible", [{ t: 0, v: false }, { t: punchStart, v: true }]) as unknown as Track);

  // yamdoot fades into smoke at the end (opacity + sag)
  allTracks.push(scalarTrack("yamdoot.opacity", [
    { t: 0, v: 1 }, { t: punchStart - 2.5, v: 1 }, { t: totalDuration - 0.4, v: 0.1 },
  ]) as unknown as Track);
  allTracks.push(scalarTrack("yamdoot.root.y", [
    { t: punchStart - 2.5, v: GROUND_Y }, { t: totalDuration - 0.4, v: GROUND_Y + 46 },
  ]) as unknown as Track);

  builder.addTracks(allTracks);
  builder.marker("hook", 0.9);
  builder.marker("dawn", dawnStart);
  builder.marker("punchline", punchStart);
  let scene: SceneDocument = builder.build();

  // prop follow tracks sampled from the built scene (hands / eyes)
  // Single-pass sampling of all prop anchor points over the whole timeline.
  const sampledPoints: Array<{ t: number; hariEyes: Vec2; hariHandR: Vec2; yamHandL: Vec2; yamHandR: Vec2 }> = [];
  {
    const step = 2 / FPS;
    const getFc = (fs: ReturnType<typeof renderFrame>, id: string) => fs.nodes.find((n) => n.id === id)?.character;
    const tipOf = (fc: FrameCharacter | undefined, side: string): Vec2 => (fc ? (fc.bones[fc.roles[`hand_${side}`] ?? `hand_${side}`]?.tip ?? { x: 0, y: 0 }) : { x: 0, y: 0 });
    for (let t = 0; t <= totalDuration + 1e-9; t += step) {
      const fs = renderFrame(scene, t);
      const hari = getFc(fs, "haripada");
      const yam = getFc(fs, "yamdoot");
      sampledPoints.push({
        t,
        hariEyes: hari ? { x: (hari.head.eyeL.x + hari.head.eyeR.x) / 2, y: (hari.head.eyeL.y + hari.head.eyeR.y) / 2 } : { x: 0, y: 0 },
        hariHandR: tipOf(hari, "R"),
        yamHandL: tipOf(yam, "L"),
        yamHandR: tipOf(yam, "R"),
      });
    }
  }
  const pointAt = (key: "hariEyes" | "hariHandR" | "yamHandL" | "yamHandR") => (t: number): Vec2 => {
    const step = 2 / FPS;
    const tt = Math.max(0, Math.min(totalDuration, t));
    const idx = Math.min(sampledPoints.length - 1, Math.floor(tt / step));
    const a = sampledPoints[idx]!, b = sampledPoints[Math.min(sampledPoints.length - 1, idx + 1)]!;
    const u = b.t > a.t ? (tt - a.t) / (b.t - a.t) : 0;
    const pa = a[key], pb = b[key];
    return { x: pa.x + (pb.x - pa.x) * u, y: pa.y + (pb.y - pa.y) * u };
  };
  const propTracks: Track[] = [
    ...propFollowTracks("glasses", pointAt("hariEyes"), { duration: totalDuration, fps: FPS }),
    ...propFollowTracks("teacup", (t) => { const p = pointAt("hariHandR")(t); return { x: p.x, y: p.y - 6 }; }, { duration: totalDuration, fps: FPS }),
    ...propFollowTracks("warrant", pointAt("yamHandL"), { duration: totalDuration, fps: FPS }),
    ...propFollowTracks("phone", pointAt("yamHandR"), { duration: totalDuration, fps: FPS }),
  ];
  const phoneStart = scheduled.find((s) => s.who === "yamdoot" && s.line.text?.startsWith("প্রভু"))?.start ?? dawnStart;
  const phoneEnd = (scheduled.find((s) => s.who === "yamraj")?.end ?? phoneStart + 4) + 0.3;
  propTracks.push(discreteTrack("phone.visible", [{ t: 0, v: false }, { t: phoneStart - 0.2, v: true }, { t: phoneEnd, v: false }]) as unknown as Track);
  const audioEntries = scheduled.filter((l) => l.line.text && l.file).map((l, i) => ({ id: `audio-${i + 1}`, character: l.who, text: l.line.text!, src: l.file!, start: l.start, end: l.end }));
  scene = {
    ...scene,
    style: { grade: "cinema", grain: 0.055 },
    tracks: [...scene.tracks, ...(propTracks as unknown as SceneDocument["tracks"])],
    audioTracks: audioEntries.map((a) => ({ id: a.id, src: a.src, start: a.start })),
    dialogue: audioEntries.map((a, i) => ({ id: `dlg${i + 1}`, character: a.character, text: a.text, audio: a.src, start: a.start, end: a.end })),
  } as SceneDocument;
  console.log(`[yamdoot] audio tracks: ${audioEntries.length} cues muxed at render`);

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "scene.json"), JSON.stringify(scene, null, 2));
  const issues = lintScene(scene);
  const errs = issues.filter((i) => i.severity === "error");
  console.log(`[yamdoot] lint: ${errs.length} errors, ${issues.filter((i) => i.severity === "warning").length} warnings`);
  for (const i of issues) console.log(`  ${i.severity} ${i.code}: ${i.message}`);

  const sheetTimes = [0.5, 3, 10, 20, 30, dawnStart + 2, punchStart + 1].filter((t) => t < totalDuration);
  await contactSheet(scene, sheetTimes, { path: join(outDir, "contact-sheet.png"), cellWidth: 270, cols: 3 });
  console.log(`[yamdoot] contact sheet written (${sheetTimes.length} frames)`);

  // SRT sidecar (soft subtitle track) from the same schedule as burned-in captions
  const srtPath = join(outDir, "subtitles.srt");
  const fmtTs = (t: number) => {
    const ms = Math.round(t * 1000);
    const hh = String(Math.floor(ms / 3600000)).padStart(2, "0");
    const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
    const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
    return `${hh}:${mm}:${ss},${String(ms % 1000).padStart(3, "0")}`;
  };
  const srtBlocks: string[] = [];
  let srtIdx = 1;
  for (const line of scheduled) {
    if (!line.line.text) continue;
    const speaker = script.characters[line.who]?.nameBn ?? line.who;
    srtBlocks.push(`${srtIdx++}\n${fmtTs(line.start)} --> ${fmtTs(line.end)}\n${speaker}: ${line.line.text}\n`);
  }
  srtBlocks.push(`${srtIdx}\n${fmtTs(punchStart)} --> ${fmtTs(totalDuration)}\n${script.punchline}\n`);
  await writeFile(srtPath, srtBlocks.join("\n"));
  console.log(`[yamdoot] subtitles.srt written (${srtBlocks.length} cues)`);
  const isFinal = modeFinal;
  const outPath = join(outDir, isFinal ? "yamdoot-vs-kerani-1080x1920.mp4" : "yamdoot-vs-kerani-preview-540x960.mp4");
  const scenePath = join(outDir, "scene.json");
  const rendered = await renderVideo(scene, {
    outputPath: outPath,
    width: isFinal ? W : 540, height: isFinal ? H : 960, fps: FPS,
    crf: isFinal ? 19 : 26, encoderPreset: isFinal ? "medium" : "veryfast",
    // NOTE: no soft subtitle track muxed in — burned-in screen-space captions are
    // the single subtitle presentation (muxing mov_text too makes players show
    // both at once = double subtitles). subtitles.srt is kept as a sidecar.
    baseDir: here, workers: isFinal ? 6 : 4, scenePath,
  });
  console.log(`[yamdoot] rendered ${outPath} ${rendered.width}x${rendered.height} frames=${rendered.frames} duration=${rendered.duration.toFixed(1)}s warnings=${JSON.stringify(rendered.warnings)}`);
  if (errs.length) { console.error("[yamdoot] QA errors present — fix before publishing (see above)"); process.exitCode = 2; }
}
function chunkBangla(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) { lines.push(cur.trim()); cur = w; }
    else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur.trim()) lines.push(cur.trim());
  if (lines.length <= 2) return lines;
  // Balanced split into exactly 2 rows (never one overflowing row + one stub).
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(" "), words.slice(half).join(" ")];
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
