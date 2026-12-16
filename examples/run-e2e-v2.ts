#!/usr/bin/env tsx
/**
 * Animatic v2 acceptance clips (examples/out_v2/). Usage:
 *   npx tsx examples/run-e2e-v2.ts [1|2|3|4|5|6|7|all]
 */
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SceneBuilder, renderFrame, hashSeed, type SceneDocument, type Track,
} from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import {
  walkCycle, generateAction, idleLife, ragdollMotion, bounceDance, freestyleDance, detectTempo,
  cameraShake, hitStopTracks, distanceProfile, crowdTracks, formationPositions, groupReactionWave, tracksToSample,
} from "@animatic/motion";
import { formantSynthesize, lipSyncFromAudio, encodeWav, type DecodedAudio } from "@animatic/lipsync";
import { generateMusic, synthSfx, crowdMurmur } from "@animatic/audio";
import { bodyTracks, PhysicsSim, type WorldSpec } from "@animatic/physics";
import { particleEmitter, renderVideo, hashFrameAt } from "@animatic/render";
import { applyStylePackToScene, listStylePacks } from "@animatic/assets";
import { createExecutor, registerV2Tools, registerAudioTools, executorFromScene, scoreScene } from "@animatic/agent";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "examples", "out_v2");
const workDir = join(outDir, "work");
function shift(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as unknown as Track));
}
async function writeWav(audio: DecodedAudio, name: string): Promise<string> {
  await mkdir(workDir, { recursive: true });
  const p = join(workDir, name);
  await writeFile(p, encodeWav(audio));
  return p;
}
async function clip1(): Promise<void> {
  const exec = registerAudioTools(registerV2Tools(createExecutor(workDir)));
  await exec.execute("create_project", { name: "v2-bangla-dialogue", width: 854, height: 480, fps: 30, background: "#232c3d" });
  await exec.execute("set_background", { kind: "room" });
  await exec.execute("add_character", { id: "yamdoot", kind: "humanoid", x: 250, y: 400, height: 190, colors: { skin: "#cbd5e1", shirt: "#111827", pants: "#030712", hair: "#000000", robe: "#0b0f19" } });
  await exec.execute("add_character", { id: "haripada", kind: "humanoid", x: 600, y: 400, height: 180, colors: { skin: "#cf955e", shirt: "#f3ead8", pants: "#6b6259", hair: "#9ca3af", kurta: "#f3ead8", mustache: "#6b7280" } });
  // outfit params via patch on character defs
  const setOutfit = async (id: string, params: Record<string, unknown>) => {
    const scene = exec.project.scene;
    const find = (nodes: SceneDocument["nodes"]): { params: Record<string, unknown> } | null => {
      for (const n of nodes) {
        if (n.type === "character" && n.id === id) return n.character as never;
        if (n.type === "group") { const f = find(n.children); if (f) return f; }
      }
      return null;
    };
    const ch = find(scene.nodes);
    if (ch) ch.params = { ...ch.params, ...params };
  };
  await setOutfit("yamdoot", { outfit: "robe", hairStyle: "hood", horns: true, beard: true });
  await setOutfit("haripada", { outfit: "kurta", hairStyle: "side", mustache: true });
  const lines: Array<{ who: string; text: string; emotion: string }> = [
    { who: "yamdoot", text: "হরিপদ মজুমদার! সময় শেষ।", emotion: "angry" },
    { who: "haripada", text: "অ্যাপয়েন্টমেন্ট আছে?", emotion: "calm" },
    { who: "yamdoot", text: "আমি যমদূত! চলো!", emotion: "surprised" },
    { who: "haripada", text: "পরোয়ানা দেখান। সিল কই?", emotion: "calm" },
    { who: "yamdoot", text: "যমরাজের স্বাক্ষর আছে!", emotion: "angry" },
    { who: "haripada", text: "তিন কপি লাগবে, ছবিসহ।", emotion: "calm" },
  ];
  let cursor = 0.6;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!;
    await exec.execute("set_emotion", { character: line.who, emotion: line.emotion, at: cursor, duration: 1.4 });
    const r = await exec.execute("add_dialogue", { character: line.who, text: line.text, at: cursor, emotion: line.emotion });
    if (!r.ok) throw new Error(`clip1 dialogue failed: ${JSON.stringify(r)}`);
    cursor = (r.result as { end: number }).end + 0.35;
  }
  await exec.execute("auto_direct", {});
  await exec.execute("add_captions", {});
  exec.project.scene.duration = Math.max(20, cursor + 0.6);
  await exec.execute("save_scene", { path: "../bangla-dialogue.scene.json" });
  const scored = scoreScene(exec.project.scene);
  console.log(`[v2-1] score=${scored.score} errors=${scored.errors} duration=${exec.project.scene.duration.toFixed(1)}s`);
  if (scored.errors > 0) throw new Error(`clip1 QA errors: ${scored.issues.filter((i) => i.severity === "error").map((i) => i.code).join(",")}`);
  if (scored.score < 90) console.log(`[v2-1] WARNING score ${scored.score} < 90 target`);
  const out = join(outDir, "bangla-dialogue.mp4");
  const rendered = await renderVideo(exec.project.scene, { outputPath: out, width: 854, height: 480, fps: 30, baseDir: workDir, crf: 20, encoderPreset: "medium" });
  console.log(`[v2-1] rendered ${out} duration=${rendered.duration.toFixed(1)}s encoder=${rendered.encoder}`);
}
async function clip2(): Promise<void> {
  const music = generateMusic({ bpm: 120, duration: 30, mood: "excited", seed: 21 });
  const musicPath = await writeWav(music.audio, "dance-music.wav");
  const grid = detectTempo(music.audio);
  const defs = [buildStickman({ height: 300 }), buildStickman({ height: 280 }), buildStickman({ height: 320 })];
  const ids = ["dancer1", "dancer2", "dancer3"];
  const tracks: Track[] = [];
  ids.forEach((id, i) => {
    const rig = createRig(defs[i]!);
    const gen = i === 1 ? freestyleDance(id, rig, { start: { x: 270, y: 800 }, duration: 30, beats: grid, seed: 100 + i }) : bounceDance(id, rig, { start: { x: 140 + i * 260, y: 800 }, duration: 30, beats: grid, seed: 100 + i });
    tracks.push(...gen.tracks);
  });
  const scene = SceneBuilder.create({ width: 540, height: 960, fps: 30, background: "#1e1b4b", backgroundTo: "#831843", duration: 30, name: "v2-dance" })
    .shape("floor", { kind: "rect", points: [[0, 800], [540, 800], [540, 960], [0, 960]], fill: "#312e81" })
    .character("dancer1", defs[0]!, { x: 0, y: 0 })
    .character("dancer2", defs[1]!, { x: 0, y: 0 })
    .character("dancer3", defs[2]!, { x: 0, y: 0 })
    .addNode({ id: "fx", type: "particles", emitter: particleEmitter("sparkle", { x: 270, y: 300, seed: 3, rate: 22 }) } as never)
    .camera("camera", { x: 270, y: 480, rot: 0 }, 1)
    .addTracks(tracks as never)
    .build();
  (scene.style as Record<string, unknown>)["grade"] = "cinema";
  (scene.style as Record<string, unknown>)["grain"] = 0.04;
  scene.audioTracks = [{ id: "music", src: musicPath, start: 0 }];
  await mkdir(outDir, { recursive: true });
  const scenePath = join(workDir, "dance.scene.json");
  await writeFile(scenePath, JSON.stringify(scene));
  const out = join(outDir, "beat-dance.mp4");
  const rendered = await renderVideo(scene, { outputPath: out, width: 540, height: 960, fps: 30, baseDir: workDir, workers: 4, scenePath, crf: 20 });
  console.log(`[v2-2] rendered ${out} bpm=${grid.bpm.toFixed(0)} duration=${rendered.duration.toFixed(1)}s encoder=${rendered.encoder}`);
}
async function clip3(): Promise<void> {
  const rig = createRig(buildStickman({ height: 180 }));
  const walk = walkCycle("hero", rig, { distance: 280, start: { x: 90, y: 400 } });
  const profile = distanceProfile(280, 130);
  let slipT = profile.duration / 2;
  for (let t = 0; t < profile.duration; t += 1 / 240) if (profile.distanceAt(t) >= 190) { slipT = t; break; }
  const slipPos = { x: 90 + 190, y: 400 };
  const frozenWalk = hitStopTracks(walk.tracks as never, slipT, 0.14);
  const rag = ragdollMotion("hero", rig, {
    start: slipPos, groundY: 400, duration: 2.2, impulse: { x: 150, y: -180 }, spin: 1.2,
    baseSample: (t) => tracksToSample(walk.tracks as never, slipT + 0.14 + t, "hero"),
  });
  const stand = generateAction("stand", "hero", rig, { start: { x: slipPos.x + 40, y: 400 }, duration: 0.9, fps: 30 });
  const crateSpec: WorldSpec = {
    gravity: 1200, groundY: 400,
    bodies: [{ id: "crate", kind: "box", x: 560, y: 90, w: 44, h: 44, vx: -70, mass: 2, friction: 0.6, restitution: 0.25 }],
  };
  const crateTracks = bodyTracks(crateSpec, 4, { fps: 30 });
  const crateSim = new PhysicsSim(crateSpec);
  crateSim.stateAt(4);
  const firstHit = crateSim.eventsUpTo(4).find((e) => e.b === "__ground__");
  const shake = cameraShake("camera", { duration: 0.5, amplitude: 9, seed: 2, from: { x: 427, y: 240, zoom: 1 } });
  const idle = idleLife("hero", rig, { duration: 15, start: { x: 90, y: 400 }, seed: 4, intensity: 0.7 });
  const scene = SceneBuilder.create({ width: 854, height: 480, fps: 30, background: "#232c3f", duration: 15, name: "v2-physics-gag" })
    .shape("ground", { kind: "rect", points: [[0, 400], [854, 400], [854, 480], [0, 480]], fill: "#3f2d20" })
    .shape("banana", { kind: "path", points: [[268, 396], [276, 388], [292, 390], [300, 398], [292, 402], [276, 402]], fill: "#fde047" }, {})
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .shape("crate", { kind: "rect", points: [[-22, -22], [22, -22], [22, 22], [-22, 22]], fill: "#b45309" }, { x: 560, y: 90 })
    .camera("camera", { x: 427, y: 240, rot: 0 }, 1)
    .addNode({ id: "overlay", type: "overlay" } as never)
    .addTracks([
      ...idle.tracks,
      ...frozenWalk,
      ...shift(rag.tracks as never, slipT + 0.14),
      ...shift(stand.tracks as never, slipT + 0.14 + 2.2),
      ...crateTracks,
      ...shift(shake.tracks as never, slipT + 0.14),
    ] as never)
    .build();
  // foley: slip thud + crate impact from physics contacts
  const thud = synthSfx("thud", { seed: 31 });
  const thudPath = await writeWav(thud, "slip-thud.wav");
  const hitPath = firstHit ? await writeWav(synthSfx("impact", { seed: 32 }), "crate-hit.wav") : null;
  scene.audioTracks = [
    { id: "thud", src: thudPath, start: slipT + 0.5 },
    ...(hitPath && firstHit ? [{ id: "cratehit", src: hitPath, start: firstHit.t }] : []),
  ];
  await mkdir(outDir, { recursive: true });
  const scenePath = join(workDir, "physics-gag.scene.json");
  await writeFile(scenePath, JSON.stringify(scene));
  const out = join(outDir, "physics-gag.mp4");
  const rendered = await renderVideo(scene, { outputPath: out, width: 854, height: 480, fps: 30, baseDir: workDir, workers: 4, scenePath, crf: 20 });
  console.log(`[v2-3] slipT=${slipT.toFixed(2)}s crateHit=${firstHit?.t.toFixed(2) ?? "none"} rendered ${out} duration=${rendered.duration.toFixed(1)}s`);
}
async function clip4(): Promise<void> {
  const ids = Array.from({ length: 100 }, (_, i) => `fan${i}`);
  const def = buildStickman({ height: 170 });
  const rigs = Object.fromEntries(ids.map((id) => [id, createRig(def)]));
  const positions = formationPositions("grid", 100, { center: { x: 540, y: 1180 }, spacing: 86, cols: 10 });
  const tracks: Track[] = [
    ...crowdTracks(ids, { duration: 10, formation: { kind: "grid", center: { x: 540, y: 1180 }, spacing: 86 }, groundY: 1180, height: 170 }),
    ...groupReactionWave(ids, positions, { at: 3, center: { x: 540, y: 1180 }, action: "wave", rigs }) as never,
  ];
  const ambience = crowdMurmur({ duration: 10, seed: 17 });
  const ambPath = await writeWav(ambience, "crowd-ambience.wav");
  const b = SceneBuilder.create({ width: 1080, height: 1920, fps: 30, background: "#1e1b4b", backgroundTo: "#7c2d12", duration: 10, name: "v2-crowd" });
  b.shape("ground", { kind: "rect", points: [[0, 1250], [1080, 1250], [1080, 1920], [0, 1920]], fill: "#312e81" });
  for (const id of ids) b.character(id, def, { x: 0, y: 0 });
  const scene = b.addTracks(tracks as never).build();
  scene.audioTracks = [{ id: "ambience", src: ambPath, start: 0 }];
  await mkdir(outDir, { recursive: true });
  const scenePath = join(workDir, "crowd.scene.json");
  await writeFile(scenePath, JSON.stringify(scene));
  const out = join(outDir, "crowd-cheering.mp4");
  const t0 = Date.now();
  const rendered = await renderVideo(scene, { outputPath: out, width: 1080, height: 1920, fps: 30, baseDir: workDir, workers: 6, scenePath, crf: 22, encoderPreset: "medium" });
  const wall = (Date.now() - t0) / 1000;
  console.log(`[v2-4] rendered ${out} 100 chars frames=${rendered.frames} wall=${wall.toFixed(1)}s (${(rendered.duration / wall).toFixed(2)}x realtime) encoder=${rendered.encoder}`);
}
async function clip5(): Promise<void> {
  const scenePath = join(outDir, "bangla-dialogue.scene.json");
  const scene = JSON.parse(await readFile(scenePath, "utf8")) as SceneDocument;
  const exec = registerAudioTools(registerV2Tools(executorFromScene(scene, workDir)));
  const longer = formantSynthesize("হরিপদ মজুমদার! তোমার সময় শেষ হয়ে গেছে, চলো আমার সাথে এখনই।", { seed: 99, secondsPerUnit: 0.24 });
  const wavPath = await writeWav(longer.audio, "dub-longer.wav");
  const first = scene.dialogue[0]!;
  const r = await exec.execute("retime_dialogue", { dialogueId: first.id, audio: wavPath });
  if (!r.ok) throw new Error(`clip5 retime failed: ${JSON.stringify(r)}`);
  const lint = await exec.execute("lint_scene", {});
  const issues = lint.ok ? (lint.result as { issues: Array<{ severity: string; code: string }> }).issues : [];
  const errors = issues.filter((i) => i.severity === "error");
  console.log(`[v2-5] retime delta errors=${errors.length} codes=${errors.map((e) => e.code).join(",")}`);
  if (errors.length) throw new Error("clip5 dubbing introduced QA errors");
  const out = join(outDir, "dubbing-preview.mp4");
  const rendered = await renderVideo(exec.project.scene, { outputPath: out, width: 640, height: 360, fps: 30, baseDir: workDir, crf: 22, encoderPreset: "veryfast" });
  console.log(`[v2-5] rendered ${out} duration=${rendered.duration.toFixed(1)}s`);
}
async function clip6(): Promise<void> {
  const srcPath = join(root, "examples", "out", "work", "e2e3.scene.json");
  const scene = JSON.parse(await readFile(srcPath, "utf8")) as SceneDocument;
  const audioBase = join(root, "examples", "out", "work"); // e2e3 audio lives beside its scene
  scene.duration = 12; // trimmed copy for the cache demo (same segmentation logic)
  scene.dialogue = scene.dialogue.filter((d) => d.start < 11).map((d) => ({ ...d, end: Math.min(d.end ?? d.start + 1, 12) }));
  scene.audioTracks = (scene.audioTracks ?? []).filter((a) => (a.start ?? 0) < 11);
  const cacheDir = join(outDir, "cache");
  await rm(cacheDir, { recursive: true, force: true }); // cold cache for an honest speedup measure
  const scenePath = join(workDir, "cache-demo.scene.json");
  await mkdir(workDir, { recursive: true });
  await writeFile(scenePath, JSON.stringify(scene));
  const out1 = join(outDir, "cache-run1.mp4");
  const out2 = join(outDir, "cache-run2.mp4");
  let t0 = Date.now();
  await renderVideo(scene, { outputPath: out1, width: 1080, height: 1920, fps: 30, baseDir: audioBase, workers: 4, scenePath, cacheDir, crf: 22 });
  const firstMs = Date.now() - t0;
  t0 = Date.now();
  await renderVideo(scene, { outputPath: out2, width: 1080, height: 1920, fps: 30, baseDir: audioBase, workers: 4, scenePath, cacheDir, crf: 22 });
  const secondMs = Date.now() - t0;
  const h1 = hashFrameAt(scene, 5.5, { width: 320, height: 568 });
  console.log(`[v2-6] cache demo first=${(firstMs / 1000).toFixed(1)}s second=${(secondMs / 1000).toFixed(1)}s speedup=${(firstMs / Math.max(1, secondMs)).toFixed(1)}x hash=${h1.slice(0, 12)}`);
}
async function clip7(): Promise<void> {
  const srcPath = join(outDir, "bangla-dialogue.scene.json");
  const base = JSON.parse(await readFile(srcPath, "utf8")) as SceneDocument;
  for (const pack of listStylePacks()) {
    const scene = JSON.parse(JSON.stringify(base)) as SceneDocument;
    applyStylePackToScene(scene, pack.id);
    const scored = scoreScene(scene);
    if (scored.errors > 0) throw new Error(`style ${pack.id} introduced QA errors: ${scored.issues.filter((i) => i.severity === "error").map((i) => i.code).join(",")}`);
    const out = join(outDir, `style-${pack.id}.mp4`);
    await renderVideo(scene, { outputPath: out, width: 426, height: 240, fps: 15, baseDir: workDir, crf: 24, encoderPreset: "veryfast" });
    console.log(`[v2-7] pack=${pack.id} score=${scored.score} rendered ${out}`);
  }
}
async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const which = process.argv[2] ?? "all";
  const run = async (n: string, fn: () => Promise<void>) => { if (which === "all" || which === n) await fn(); };
  await run("1", clip1);
  await run("2", clip2);
  await run("3", clip3);
  await run("4", clip4);
  await run("5", clip5);
  await run("6", clip6);
  await run("7", clip7);
  console.log(`E2E v2 done -> ${outDir}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
export { clip1 };
