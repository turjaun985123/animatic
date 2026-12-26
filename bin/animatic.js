#!/usr/bin/env node
/** animatic <input.json> <output.mp4> [--audio folder]. Input: a scene, a film {shots} or a script {cast, lines}. */
import { readFile } from "node:fs/promises";
import { exportFilm, scriptToScene } from "../src/index.js";

const args = process.argv.slice(2);
const flag = args.indexOf("--audio");
const audioDir = flag >= 0 ? args.splice(flag, 2)[1] : undefined;
const [input, output] = args;
if (!input || !output) {
  console.error("Usage: animatic <input.json> <output.mp4> [--audio folder]");
  process.exit(1);
}
try {
  const data = JSON.parse(await readFile(input, "utf8"));
  const toShot = (s) => (s.lines ? scriptToScene(s, { audioDir }) : s);
  const film = data.shots ? { ...data, shots: await Promise.all(data.shots.map(toShot)) } : { shots: [await toShot(data)], fade: 0 };
  console.log(await exportFilm(film, output, { audioDir }));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
