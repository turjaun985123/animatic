#!/usr/bin/env node
/** animatic <input.json> <output.mp4|.png> [--audio folder] [--tts]. A .png output is a storyboard. Input: a scene, a film {shots} or a script {cast, lines}. */
import { readFile, writeFile, mkdir, mkdtemp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { espeakProvider } from "../src/tts.js";
import { toPng } from "../src/raster.js";
import { exportFilm, scriptToScene, storyboard, toSrt } from "../src/index.js";

const args = process.argv.slice(2);
const speaking = args.indexOf("--tts");
if (speaking >= 0) args.splice(speaking, 1);
const flag = args.indexOf("--audio");
let audioDir = flag >= 0 ? args.splice(flag, 2)[1] : undefined;
const tts = speaking >= 0 ? espeakProvider() : undefined;
if (tts) audioDir ??= await mkdtemp(join(tmpdir(), "animatic-tts-"));
const [input, output] = args;
if (!input || !output) {
  console.error("Usage: animatic <input.json> <output.mp4|.png> [--audio folder] [--tts]");
  process.exit(1);
}
try {
  const data = JSON.parse(await readFile(input, "utf8"));
  const toShot = (s) => (s.lines ? scriptToScene(s, { audioDir, tts }) : s);
  const film = data.shots ? { ...data, shots: await Promise.all(data.shots.map(toShot)) } : { shots: [await toShot(data)], fade: 0 };
  await mkdir(dirname(output), { recursive: true });
  if (output.endsWith(".png")) {
    await writeFile(output, await toPng(storyboard(film)));
    console.log({ file: output });
  } else {
    console.log(await exportFilm(film, output, { audioDir }));
    const srt = toSrt(film.shots);
    if (srt) await writeFile(output.replace(/\.[^./\\]*$/, "") + ".srt", srt);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
