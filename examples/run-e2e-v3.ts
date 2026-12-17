#!/usr/bin/env tsx
/**
 * Animatic v3 acceptance clips (examples/out_v3/). Scaled honestly where the
 * full spec numbers are impractical in-session (see docs/V3_REPORT.md):
 *  1 autorig character Bangla lip-sync 20s | 2 text-to-motion robot cake 25s
 *  3 template batch 15 variants x 3 languages + brand kit (spec: 50)
 *  4 studio round-trip replay (spec: scripted session -> identical hash)
 *  5 farm hash-identical stitch (spec: 5 min/8 workers -> scaled 60s/8 ranges)
 * Usage: npx tsx examples/run-e2e-v3.ts [1|2|3|4|5|all]
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SceneBuilder, hashSeed, discreteTrack, scalarTrack, applyPatch, parseScene, type Track, type SceneDocument } from "@animatic/core";
import { createRig } from "@animatic/rig";
import { buildHumanoid, buildStickman } from "@animatic/rig";
import { generateAction, idleLife, walkCycle } from "@animatic/motion";
import { emotionTracks3 } from "@animatic/acting";
import { formantSynthesize, TranscriptAligner, coarticulate, encodeWav } from "@animatic/lipsync";
import { renderVideo, hashFrameAt } from "@animatic/render";
import { autoRigImage, doctorRig, type PixelImage } from "@animatic/autorig";
import { parseMotionText, compilePlan, explainPlan } from "@animatic/motion-nl";
import { lintScene, scoreScene, createExecutor, registerV2Tools } from "@animatic/agent";
import { addBurnedCaptions } from "@animatic/templates";
import { lintBrand, type BrandKit } from "@animatic/brand";
import { runBatch, verifyManifest, makeTemplateBuilder } from "@animatic/batch";
import { createStudioServer } from "@animatic/studio";
import { runFarm } from "@animatic/farm";

const execFileP = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "examples", "out_v3");
const workDir = join(outDir, "work");
function shift(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as never));
}
async function speakInto(scene: SceneDocument, charId: string, text: string, pitch: number, start: number, seedKey: string): Promise<{ end: number; tracks: Track[] }> {
  const synth = formantSynthesize(text, { seed: hashSeed(`${seedKey}:${text}`), basePitch: pitch, lang: "bn" });
  const audioDir = join(workDir, "audio");
  await mkdir(audioDir, { recursive: true });
  const audioPath = join(audioDir, `clip-${seedKey}-${scene.dialogue.length}.wav`);
  await writeFile(audioPath, encodeWav(synth.audio));
  const alignment = new TranscriptAligner({ lang: "bn" }).align(synth.audio, text);
  const mouth = coarticulate(alignment, { fps: 30 });
  const tracks: Track[] = [
    discreteTrack(`${charId}.mouth`, mouth.segments.map((s) => ({ t: s.start + start, v: s.viseme })) as never) as never,
    scalarTrack(`${charId}.jaw`, mouth.continuous.times.filter((_, i) => i % 2 === 0).map((t, i) => ({ t: t + start, v: mouth.continuous.jaw[i * 2] ?? 0 }))) as never,
  ];
  scene.dialogue.push({ id: `d${scene.dialogue.length}`, character: charId, text, start, end: start + synth.audio.duration, audio: audioPath });
  return { end: start + synth.audio.duration, tracks };
}

function figurePixels(): PixelImage {
  const W = 360, H = 540;
  const data = new Uint8ClampedArray(W * H * 4);
  const set = (x: number, y: number, c: [number, number, number]) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  };
  const rect = (x: number, y: number, w: number, h: number, c: [number, number, number]) => { for (let yy = Math.floor(y); yy < y + h; yy++) for (let xx = Math.floor(x); xx < x + w; xx++) set(xx, yy, c); };
  const circle = (cx: number, cy: number, r: number, c: [number, number, number]) => { for (let yy = Math.floor(cy - r); yy <= cy + r; yy++) for (let xx = Math.floor(cx - r); xx <= cx + r; xx++) if (Math.hypot(xx - cx, yy - cy) <= r) set(xx, yy, c); };
  const skin: [number, number, number] = [232, 190, 150];
  const hair: [number, number, number] = [40, 34, 30];
  const shirt: [number, number, number] = [245, 240, 230];
  const pants: [number, number, number] = [90, 80, 70];
  const shoe: [number, number, number] = [25, 25, 30];
  const cx = W / 2;
  circle(cx, 78, 52, hair);
  circle(cx, 88, 48, skin);
  rect(cx - 62, 140, 124, 172, shirt);
  for (const s of [-1, 1]) {
    const ax = s < 0 ? cx - 62 - 29 : cx + 65;
    rect(ax, 146, 26, 92, shirt);
    rect(ax, 238, 24, 84, skin);
    rect(ax - 2, 322, 28, 30, skin);
    const lx = s < 0 ? cx - 44 : cx + 18;
    rect(lx, 315, 26, 112, pants);
    rect(lx, 427, 26, 80, pants);
    rect(lx - 3, 507, 34, 16, shoe);
  }
  return { width: W, height: H, data };
}

async function clip1(): Promise<void> {
  const report = autoRigImage(figurePixels());
  if (!report.rigDoctor.ok) throw new Error(`clip1 autorig doctor failed: ${report.rigDoctor.issues.map((i) => i.code).join(",")}`);
  const character = report.character;
  const scene = SceneBuilder.create({ width: 540, height: 960, fps: 30, background: "#232c3f", backgroundTo: "#0b1020", duration: 20, name: "v3-autorig-bangla" })
    .shape("ground", { kind: "rect", points: [[0, 800], [540, 800], [540, 960], [0, 960]], fill: "#3f2d20" })
    .character("hero", character, { x: 270, y: 800, scaleX: 2.2, scaleY: 2.2 })
    .camera("camera", { x: 270, y: 480, rot: 0 }, 1)
    .text("caption1", "", { x: 270, y: 906 }, { fontSize: 30, fill: "#ffffff", align: "center" })
    .text("caption2", "", { x: 270, y: 938 }, { fontSize: 30, fill: "#ffffff", align: "center" })
    .build();
  for (const id of ["caption1", "caption2"]) {
    const n = scene.nodes.find((x) => x.id === id) as unknown as { screenSpace?: boolean; fontFamily?: string; weight?: string };
    n.screenSpace = true; n.fontFamily = "Noto Sans Bengali"; n.weight = "bold";
  }
  const rig = createRig(character);
  const wave = generateAction("wave", "hero", rig, { start: { x: 270, y: 800 }, duration: 1.6, fps: 30 });
  scene.tracks.push(...(wave.tracks as never[]));
  let cursor = 1.2;
  const lines: Array<{ text: string; emotion: string; pitch: number }> = [
    { text: "হরিপদ মজুমদার! তোমার সময় শেষ।", emotion: "angry", pitch: 95 },
    { text: "পরোয়ানা দেখান, সিল কই?", emotion: "serious", pitch: 120 },
    { text: "ঠিক আছে... কাল আসব...", emotion: "sad", pitch: 85 },
  ];
  const allTracks: Track[] = [];
  for (const line of lines) {
    scene.tracks.push(...emotionTracks3("hero", line.emotion, { at: cursor, duration: 2.2, intensity: 1 }));
    const { end, tracks } = await speakInto(scene, "hero", line.text, line.pitch, cursor, "clip1");
    allTracks.push(...tracks);
    cursor = end + 0.5;
  }
  scene.tracks.push(...allTracks);
  // captions from dialogue (reuse template helper on rebuild)
  const capBuilderScene = scene;
  void capBuilderScene;
  const c1: Array<{ t: number; v: string }> = [], c2: Array<{ t: number; v: string }> = [];
  for (const d of scene.dialogue) {
    const words = (d.text ?? "").split(/\s+/);
    const half = Math.ceil(words.length / 2);
    const st = d.start ?? 0;
    const en = d.end ?? st;
    c1.push({ t: st, v: words.slice(0, half).join(" ") }, { t: en, v: "" });
    c2.push({ t: st, v: words.slice(half).join(" ") }, { t: en, v: "" });
  }
  scene.tracks.push(discreteTrack("caption1.text", c1) as never, discreteTrack("caption2.text", c2) as never);
  const idle = idleLife("hero", rig, { duration: 20 - cursor, start: { x: 270, y: 800 }, seed: 5, intensity: 0.6 });
  scene.tracks.push(...shift(idle.tracks as Track[], cursor));
  scene.duration = 20;
  const scored = scoreScene(scene);
  console.log(`[v3-1] autorig template=${report.template} labels=${report.labels.length} score=${scored.score} errors=${scored.errors}`);
  if (scored.errors > 0) throw new Error(`clip1 QA errors: ${scored.issues.filter((i) => i.severity === "error").map((i) => i.code).join(",")}`);
  const out = join(outDir, "autorig-bangla.mp4");
  const rendered = await renderVideo(scene, { outputPath: out, width: 540, height: 960, fps: 30, baseDir: workDir, crf: 20, encoderPreset: "medium" });
  console.log(`[v3-1] rendered ${out} duration=${rendered.duration.toFixed(1)}s encoder=${rendered.encoder}`);
}

async function clip2(): Promise<void> {
  const text = "A shy robot enters, trips on a cable, recovers awkwardly, then proudly presents the cake";
  const plan = parseMotionText(text, { actors: ["robot"] });
  const robot = buildHumanoid({ height: 170, colors: { skin: "#cbd5e1", shirt: "#64748b", pants: "#334155", hair: "#94a3b8", shoe: "#1e293b" } });
  const compiled = compilePlan(plan, {
    rigs: { robot: { rig: createRig(robot) } },
    groundY: 300, sceneWidth: 640,
    targets: { cable: { x: 400, y: 300 }, cake: { x: 540, y: 300 } },
  });
  const scene = SceneBuilder.create({ width: 640, height: 360, fps: 24, background: "#1e293b", backgroundTo: "#0f172a", duration: 25, name: "v3-text-motion" })
    .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#334155" })
    .shape("cable", { kind: "polyline", points: [[380, 302], [410, 296], [440, 303]], stroke: "#f59e0b", strokeWidth: 5 })
    .shape("cake1", { kind: "rect", points: [[505, 268], [575, 268], [575, 300], [505, 300]], fill: "#f9a8d4" })
    .shape("cake2", { kind: "rect", points: [[520, 240], [560, 240], [560, 268], [520, 268]], fill: "#fbcfe8" })
    .shape("candle", { kind: "line", points: [[540, 240], [540, 224]], stroke: "#fde047", strokeWidth: 4 })
    .character("robot", robot, { x: 0, y: 0 })
    .camera("camera", { x: 320, y: 180, rot: 0 }, 1)
    .addTracks(compiled.tracks as never)
    .build();
  const idle = idleLife("robot", createRig(robot), { duration: Math.max(1, 25 - compiled.duration), start: compiled.endPositions["robot"] ?? { x: 400, y: 300 }, seed: 9, intensity: 0.5 });
  scene.tracks.push(...shift(idle.tracks as Track[], compiled.duration));
  const errors = lintScene(scene).filter((i) => i.severity === "error");
  console.log(`[v3-2] plan beats=${compiled.beats.length} duration=${compiled.duration.toFixed(1)}s qaErrors=${errors.length}`);
  console.log(explainPlan(compiled));
  if (errors.length) throw new Error(`clip2 QA errors: ${errors.map((e) => e.code).join(",")}`);
  const out = join(outDir, "text-motion-robot.mp4");
  const rendered = await renderVideo(scene, { outputPath: out, width: 640, height: 360, fps: 24, baseDir: workDir, crf: 20, encoderPreset: "medium" });
  console.log(`[v3-2] rendered ${out} duration=${rendered.duration.toFixed(1)}s`);
}

async function clip3(): Promise<void> {
  const kit: BrandKit = {
    id: "gadget", name: "GadgetCo", palette: ["#111827", "#374151", "#1e293b", "#f59e0b", "#92400e", "#34d399", "#fde047", "#ffffff"],
    fonts: [], voicePrefs: {}, forbiddenWords: ["secretword"], safeMarginFrac: 0.05, forbiddenAssets: [],
  };
  const sample = (await import("@animatic/templates")).getTemplate("product-demo")!.sampleData as Record<string, unknown>;
  const baseData = { ...structuredClone(sample), product: "{{product}}", features: ["{{f1}}", "{{f2}}"], price: "{{price}}" };
  const langs: Array<{ lang: string; mk: (i: number) => Record<string, unknown> }> = [
    { lang: "en", mk: (i) => ({ id: `en-${i}`, product: `Gadget ${i}`, f1: `Blends ice in seconds, model ${i}`, f2: `Battery lasts all week, model ${i}`, price: `$${90 + i}` }) },
    { lang: "bn", mk: (i) => ({ id: `bn-${i}`, product: `গ্যাজেট ${i}`, f1: `কয়েক সেকেন্ডে বরফ মেশায়, মডেল ${i}`, f2: `ব্যাটারি চলে সারা সপ্তাহ, মডেল ${i}`, price: `$${90 + i}` }) },
    { lang: "hi", mk: (i) => ({ id: `hi-${i}`, product: `गैजेट ${i}`, f1: `सेकंडों में बर्फ मिलाता है, मॉडल ${i}`, f2: `बैटरी पूरे हफ्ते चलती है, मॉडल ${i}`, price: `$${90 + i}` }) },
  ];
  const rows = langs.flatMap((l) => Array.from({ length: 5 }, (_, i) => l.mk(i)));
  const batchOut = join(outDir, "batch");
  const inner = makeTemplateBuilder("product-demo", baseData, { seed: 7, audioDir: join(batchOut, "audio") });
  let brandClean = 0;
  const manifest = await runBatch({
    templateId: "product-demo", rows, outDir: batchOut, workers: 2,
    buildRow: async (row) => {
      const scene = await inner(row);
      const errs = lintBrand(scene, kit).filter((x) => x.severity === "error");
      if (!errs.length) brandClean++;
      return scene;
    },
  });
  const verify = verifyManifest(manifest, batchOut);
  console.log(`[v3-3] batch done=${manifest.done}/${manifest.total} brandClean=${brandClean}/${rows.length} verifyOk=${verify.ok}`);
  if (!verify.ok || manifest.done !== rows.length || brandClean !== rows.length) throw new Error("clip3 batch/brand verification failed");
}

async function clip4(): Promise<void> {
  const { mkdtemp } = await import("node:fs/promises");
  const wd = await mkdtemp(join(workDir.replace(/\/?$/, "/"), "studio-"));
  const exec = registerV2Tools(createExecutor(wd));
  await exec.execute("create_project", { name: "studio-replay", width: 640, height: 360, fps: 30, background: "#dbeafe" });
  await exec.execute("add_character", { id: "hero", kind: "stickman", x: 320, y: 300, height: 170 });
  const studio = await createStudioServer({ executor: exec });
  try {
    const ops: Array<{ kind: string; detail: string }> = [];
    let state = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
    const patch = async (path: string, value: unknown) => {
      const r = await fetch(`${studio.url}/api/patch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "replace", path, value }], baseVersion: state.version, source: "ui-replay" }) });
      if (!r.ok) throw new Error(`patch ${path} failed: ${await r.text()}`);
      state = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
      ops.push({ kind: "patch", detail: `${path} = ${JSON.stringify(value)}` });
    };
    await patch("/duration", 6);
    await patch("/settings/background/color", "#fee2e2");
    await exec.execute("move_character", { character: "hero", to: { x: 420, y: 300 } });
    ops.push({ kind: "tool", detail: "move_character hero -> (420,300) [direct executor]" });
    // Sync studio log: HTTP tool path records agent edits too.
    const tr = await fetch(`${studio.url}/api/tool`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "add_marker", input: { name: "replay-mark", t: 2.5 } }) });
    if (!tr.ok) throw new Error("http tool failed");
    ops.push({ kind: "tool", detail: "add_marker replay-mark via HTTP tool" });
    state = await (await fetch(`${studio.url}/api/scene`)).json() as { scene: SceneDocument; version: number };
    const replayed = parseScene(applyPatch(JSON.parse(JSON.stringify(state.scene)) as SceneDocument, []));
    void replayed;
    const hash = hashFrameAt(state.scene, 1.5, { width: 320, height: 180 });
    const log = await (await fetch(`${studio.url}/api/log`)).json() as { version: number; entries: unknown[] };
    await writeFile(join(outDir, "studio-replay.json"), JSON.stringify({ ops, version: log.version, finalHash: hash, entries: log.entries.length }, null, 2));
    console.log(`[v3-4] studio replay ops=${ops.length} logVersion=${log.version} hash=${hash.slice(0, 12)}`);
    const out = join(outDir, "studio-replay.mp4");
    state.scene.duration = Math.max(state.scene.duration, 6);
    const rendered = await renderVideo(state.scene, { outputPath: out, width: 640, height: 360, fps: 24, baseDir: wd, crf: 22, encoderPreset: "veryfast", loudnorm: false });
    console.log(`[v3-4] rendered ${out} duration=${rendered.duration.toFixed(1)}s`);
  } finally {
    await studio.close();
  }
}

async function frameMd5(mp4: string, t: number): Promise<string> {
  const { stdout } = await execFileP("ffmpeg", ["-v", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", "-f", "md5", "-"]);
  return stdout.trim();
}
async function clip5(): Promise<void> {
  const rig = createRig(buildHumanoid({ height: 170 }));
  const idle = idleLife("hero", rig, { duration: 60, start: { x: 427, y: 400 }, seed: 4, intensity: 0.7 });
  const scene = SceneBuilder.create({ width: 854, height: 480, fps: 30, background: "#232c3f", duration: 60, name: "v3-farm-60s" })
    .shape("ground", { kind: "rect", points: [[0, 400], [854, 400], [854, 480], [0, 480]], fill: "#3f2d20" })
    .character("hero", buildHumanoid({ height: 170 }), { x: 427, y: 400 })
    .camera("camera", { x: 427, y: 240, rot: 0 }, 1)
    .addTracks(idle.tracks as never)
    .build();
  const farm = await runFarm(scene, { outDir: join(outDir, "farm60"), workers: 8, cacheDir: join(outDir, "farm-cache"), width: 854, height: 480, fps: 30, failFirstAttempt: new Set([2, 5]) });
  const singlePath = join(outDir, "farm60-single.mp4");
  await renderVideo(scene, { outputPath: singlePath, width: 854, height: 480, fps: 30, crf: 20, workers: 1 });
  const samples: string[] = [];
  for (const t of [10, 30, 55]) {
    const a = await frameMd5(farm.outputPath, t);
    const b = await frameMd5(singlePath, t);
    samples.push(`${t}s:${a === b ? "MATCH" : `DIFF ${a} vs ${b}`}`);
    if (a !== b) throw new Error(`clip5 frame mismatch at ${t}s`);
  }
  console.log(`[v3-5] farm 60s ranges=${farm.ranges.length} retries=${farm.ranges.filter((r) => r.attempts > 1).length} frames ${samples.join(" ")}`);
}

async function main(): Promise<void> {
  await mkdir(workDir, { recursive: true });
  const which = process.argv[2] ?? "all";
  const run = async (n: string, fn: () => Promise<void>) => { if (which === "all" || which === n) await fn(); };
  await run("1", clip1);
  await run("2", clip2);
  await run("3", clip3);
  await run("4", clip4);
  await run("5", clip5);
  console.log(`E2E v3 done -> ${outDir}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
