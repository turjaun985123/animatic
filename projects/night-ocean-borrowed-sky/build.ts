#!/usr/bin/env tsx
/**
 * "The Night the Ocean Borrowed the Sky" — build + render.
 *
 * Each shot is its own scene (fresh ids, own camera tracks, own audio mix).
 * Shots are rendered as clips and joined into one film.
 *
 * Usage:
 *   npx tsx projects/night-ocean-borrowed-sky/build.ts --preview
 *   npx tsx projects/night-ocean-borrowed-sky/build.ts --final
 *   npx tsx projects/night-ocean-borrowed-sky/build.ts --sheet
 *   npx tsx projects/night-ocean-borrowed-sky/build.ts --shots=09A,09B --preview --no-concat
 * Options: --shots=id,id  --no-render  --no-concat  --workers=N  --sheet
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { SceneBuilder, type SceneDocument, type Track } from "@animatic/core";
import { renderVideo, contactSheet } from "@animatic/render";
import { lintScene } from "@animatic/agent";
import { W, H, FPS, cameraTracks, addOverlayFade } from "./lib/core.js";
import type { Film, ShotCtx, ShotDef, SceneDef } from "./lib/types.js";
import type { TimingFile } from "./lib/audio.js";
import { buildShotAudio } from "./lib/audio.js";
import { dialogueTracks } from "./lib/shot.js";
import * as A from "./lib/shotsA.js";
import * as B from "./lib/shotsB.js";
import * as C from "./lib/shotsC.js";
import * as D from "./lib/shotsD.js";
import * as E from "./lib/shotsE.js";

const execFileP = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
const args = process.argv.slice(2);
const has = (f: string) => args.includes(f);
const opt = (name: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};
const modeFinal = has("--final");
const noRender = has("--no-render");
const noConcat = has("--no-concat");
const doSheet = has("--sheet");
const only = opt("shots")?.split(",").map((s) => s.trim()).filter(Boolean);
const workers = Number(opt("workers") ?? (modeFinal ? 6 : 4));

const SHOTS: Record<string, (c: ShotCtx) => void> = {
  "01A": A.shot01A, "01B": A.shot01B, "01C": A.shot01C, "02A": A.shot02A, "02B": A.shot02B, "02C": A.shot02C,
  "03A": B.shot03A, "03B": B.shot03B, "03C": B.shot03C, "04A": B.shot04A, "04B": B.shot04B, "04C": B.shot04C,
  "05A": C.shot05A, "05B": C.shot05B, "05C": C.shot05C, "06A": C.shot06A, "06B": C.shot06B, "06C": C.shot06C,
  "07A": D.shot07A, "07B": D.shot07B, "07C": D.shot07C, "08A": D.shot08A, "08B": D.shot08B, "08C": D.shot08C,
  "09A": E.shot09A, "09B": E.shot09B, "09C": E.shot09C, "10A": E.shot10A, "10B": E.shot10B, "10C": E.shot10C,
  "11A": E.shot11A, "11B": E.shot11B, "12A": E.shot12A,
};

function seedOf(id: string): number {
  let s = 7;
  for (const ch of id) s = (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0;
  return s || 7;
}

interface ShotEntry { sceneDef: SceneDef; shot: ShotDef }

async function main(): Promise<void> {
  const film = JSON.parse(await readFile(join(here, "film.json"), "utf8")) as Film;
  const timing = JSON.parse(await readFile(join(here, "out/voice/timing.json"), "utf8")) as TimingFile;
  const entries: ShotEntry[] = [];
  for (const sd of film.scenes) for (const sh of sd.shots) entries.push({ sceneDef: sd, shot: sh });
  const selected = entries.filter((e) => !only || only.includes(e.shot.id));
  for (const id of only ?? []) if (!SHOTS[id]) throw new Error(`unknown shot ${id}`);
  await mkdir(join(outDir, "shots"), { recursive: true });
  await mkdir(join(outDir, "clips"), { recursive: true });
  await mkdir(join(outDir, "audio"), { recursive: true });

  const clips: string[] = [];
  let totalErrors = 0;
  const rw = modeFinal ? W : 640, rh = modeFinal ? H : 360;
  const tag = modeFinal ? "final" : "preview";

  for (const { sceneDef, shot } of selected) {
    const fn = SHOTS[shot.id];
    if (!fn) throw new Error(`no builder for shot ${shot.id}`);
    const dur = shot.duration;
    const builder = SceneBuilder.create({
      width: W, height: H, fps: FPS, background: "#000000", name: `${film.title} — ${shot.id}`, duration: dur, seed: seedOf(shot.id),
    });
    builder.addNode({ id: "camera", type: "camera", zoom: 1, transform: { x: W / 2, y: H / 2 } } as never);
    const tracks: Track[] = [];
    const added: Array<Record<string, any>> = [];
    const b = { addNode: (n: unknown) => { added.push(n as Record<string, any>); builder.addNode(n as never); }, addTracks: (t: Track[]) => builder.addTracks(t) };
    const ctx: ShotCtx = { film, sceneDef, shot, b, tracks, W, H, f: FPS, dur, t: (fr: number) => fr * dur };
    fn(ctx);
    // Camera move from the shot spec.
    const cs = shot.cameraSpec;
    cameraTracks(tracks, cs.from, cs.to, dur);
    // If the camera move shows past the 1920x1080 frame, clone the background
    // gradient as an oversized bleed so no black edges appear.
    const viewL = Math.min(cs.from[0]! - W / 2 / cs.from[2]!, cs.to[0]! - W / 2 / cs.to[2]!);
    const viewR = Math.max(cs.from[0]! + W / 2 / cs.from[2]!, cs.to[0]! + W / 2 / cs.to[2]!);
    const viewT = Math.min(cs.from[1]! - H / 2 / cs.from[2]!, cs.to[1]! - H / 2 / cs.to[2]!);
    const viewB = Math.max(cs.from[1]! + H / 2 / cs.from[2]!, cs.to[1]! + H / 2 / cs.to[2]!);
    if (viewL < -1 || viewR > W + 1 || viewT < -1 || viewB > H + 1) {
      const bg = added.find((n) => {
        if (!n || n.type !== "shape" || !n.shape || !Array.isArray(n.shape.points) || n.shape.points.length !== 4) return false;
        const xs = n.shape.points.map((p: number[]) => p[0]!), ys = n.shape.points.map((p: number[]) => p[1]!);
        return Math.min(...xs) <= 0 && Math.max(...xs) >= W && Math.min(...ys) <= 0 && Math.max(...ys) >= H;
      });
      const x0 = Math.min(0, viewL) - 240, x1 = Math.max(W, viewR) + 240;
      const y0 = Math.min(0, viewT) - 240, y1 = Math.max(H, viewB) + 240;
      const bleed = bg
        ? { ...bg, id: "bleedBackdrop", z: -200, shape: { ...bg.shape, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] } }
        : { id: "bleedBackdrop", type: "shape", z: -200, shape: { kind: "rect", points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fill: "#040a18" } };
      builder.addNode(bleed as never);
    }
    // Dialogue lip-sync + emotion tracks.
    const dlg = await dialogueTracks(shot, timing, here);
    tracks.push(...dlg);
    // Shot-level fades.
    if (shot.id === "01A") addOverlayFade(b, tracks, dur, [[0, 1], [0.5, 0]]);
    if (shot.id === "12A") addOverlayFade(b, tracks, dur, [[0, 0], [dur - 0.5, 0], [dur, 1]]);
    builder.addTracks(tracks);
    const scene = builder.build() as SceneDocument;
    scene.style = { ...scene.style, grade: "cinema", grain: 0.04 };
    const shotDir = join(outDir, "shots", shot.id);
    await mkdir(shotDir, { recursive: true });
    await writeFile(join(shotDir, "scene.json"), JSON.stringify(scene, null, 2));

    // Lint.
    const issues = lintScene(scene);
    const errs = issues.filter((i) => i.severity === "error");
    const warns = issues.filter((i) => i.severity === "warning");
    totalErrors += errs.length;
    console.log(`[${shot.id}] nodes=${scene.nodes.length} tracks=${scene.tracks.length} lint: ${errs.length} errors, ${warns.length} warnings`);
    for (const i of errs.slice(0, 8)) console.log(`   ERROR ${i.code}: ${i.message}`);

    if (doSheet) {
      const times = [0.1, 0.35, 0.6, 0.85].map((f) => f * dur);
      await mkdir(join(outDir, "sheets"), { recursive: true });
      await contactSheet(scene, times, { path: join(outDir, "sheets", `${shot.id}.png`), cellWidth: 480, cols: 2 });
    }
    if (noRender) continue;

    // Audio mix for this shot.
    const aud = await buildShotAudio(here, outDir, { id: shot.id, duration: dur, sound: shot.sound, music: shot.music as never, bpm: shot.bpm }, sceneDef.music as never, sceneDef.bpm, timing);
    const clipPath = join(outDir, "clips", `${shot.id}-${tag}.mp4`);
    const sheetPath = join(outDir, "shots", shot.id, "scene.json");
    const res = await renderVideo(scene, {
      outputPath: clipPath,
      width: rw, height: rh, fps: FPS,
      crf: modeFinal ? 18 : 27, encoderPreset: modeFinal ? "medium" : "veryfast",
      audioTracks: [{ src: aud.rel, start: 0 }],
      baseDir: here, workers, scenePath: sheetPath, loudnorm: false,
    });
    console.log(`[${shot.id}] rendered ${rw}x${rh} frames=${res.frames} audioLufs=${aud.lufs.toFixed(1)} lines=${aud.lines}`);
    clips.push(clipPath);
  }

  if (totalErrors) console.error(`[build] ${totalErrors} lint errors total — fix before publishing`);

  if (!noRender && !noConcat && clips.length && clips.length === entries.length && !only) {
    const listPath = join(outDir, "clips", `list-${tag}.txt`);
    await writeFile(listPath, clips.map((p) => `file '${p}'`).join("\n"));
    const rawPath = join(outDir, `film-${tag}-raw.mp4`);
    const finalPath = join(outDir, modeFinal ? "night-ocean-borrowed-sky-1080p.mp4" : "night-ocean-borrowed-sky-preview.mp4");
    await execFileP("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", rawPath], { maxBuffer: 64 * 1024 * 1024 });
    // One loudness pass on the finished film (target -16 LUFS).
    await execFileP("ffmpeg", ["-y", "-i", rawPath, "-c:v", "copy", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "192k", finalPath], { maxBuffer: 64 * 1024 * 1024 });
    await rm(rawPath, { force: true });
    console.log(`[build] film written: ${finalPath}`);
  }
  if (totalErrors) process.exitCode = 2;
}

main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
