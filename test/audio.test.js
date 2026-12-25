import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportMp4 } from "../src/index.js";
import { envelope, resolveAudio } from "../src/audio.js";

const tone = (on) => Array.from({ length: 16000 }, (_, i) => (on(i / 16000) ? Math.sin(i / 5) * 0.5 : 0));
test("mouth follows loudness", () => {
  const v = envelope(tone((t) => t < 0.5), 16000);
  assert.ok(v[25] > 0.6);
  assert.ok(v[90] < 0.01);
});
test("only audio inside the chosen folder is readable", async () => {
  const root = mkdtempSync(join(tmpdir(), "a-")), dir = mkdtempSync(join(root, "in-"));
  writeFileSync(join(root, "secret.wav"), "x");
  await assert.rejects(resolveAudio("../secret.wav", dir), /outside/);
  await assert.rejects(resolveAudio("notes.txt", dir), /audio must be/);
  await assert.rejects(resolveAudio("a.wav", undefined), /audioDir/);
});
const can = await import("@resvg/resvg-js").then(() => { execFileSync("ffmpeg", ["-version"]); return true; }).catch(() => false);
test("export includes a sound track", { skip: !can }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "b-")), out = join(dir, "o.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=0.5", join(dir, "v.wav")]);
  const scene = { width: 320, height: 240, fps: 10, duration: 1, characters: [{ id: "a", x: 160, size: 30, actions: [{ type: "say", at: 0.2, duration: 0.6, text: "hi", audio: "v.wav" }] }] };
  assert.deepEqual((await exportMp4(scene, out, { audioDir: dir })).warnings, []);
  const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", out]).toString();
  assert.match(streams, /video/);
  assert.match(streams, /audio/);
});
