/** MP4 export. Needs @resvg/resvg-js and an ffmpeg binary on PATH. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createScene, renderScene } from "./timeline.js";
import { resolveAudio, loadEnvelope } from "./audio.js";

export async function exportMp4(input, file, { audioDir } = {}) {
  const scene = createScene(input);
  const { Resvg } = await import("@resvg/resvg-js");
  const voices = new Map(), clips = [], warnings = [];
  for (const ch of scene.characters) for (const a of ch.actions ?? []) {
    if (a.audio === undefined) continue;
    const path = await resolveAudio(a.audio, audioDir), voice = await loadEnvelope(path);
    voices.set(a, voice.values);
    clips.push({ path, at: a.at, duration: a.duration });
    if (voice.seconds > a.duration + 0.05) warnings.push(`${a.audio} is ${voice.seconds.toFixed(2)}s but its say lasts ${a.duration}s, so it is cut off`);
  }
  const inputs = clips.flatMap((c) => ["-protocol_whitelist", "file,pipe", "-t", String(c.duration), "-i", c.path]);
  const mix = clips.map((c, i) => `[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(c.at * 1000)}:all=1[a${i}]`).join(";") +
    `;${clips.map((_, i) => `[a${i}]`).join("")}amix=inputs=${clips.length}:normalize=0,apad[mix]`;
  const sound = clips.length ? ["-filter_complex", mix, "-map", "0:v", "-map", "[mix]", "-c:a", "aac", "-t", String(scene.duration)] : [];
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(scene.fps), "-i", "-", ...inputs, ...sound, "-c:v", "libx264", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "pipe"] });
  let log = "";
  ffmpeg.stderr.on("data", (d) => (log += d));
  ffmpeg.stdin.on("error", () => {});
  const done = new Promise((resolve, reject) => {
    ffmpeg.on("error", (e) => reject(new Error(`Could not start ffmpeg: ${e.message}`)));
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${log}`))));
  });
  done.catch(() => {});
  const frames = Math.round(scene.duration * scene.fps);
  try {
    for (let i = 0; i < frames && ffmpeg.exitCode === null; i++) {
      const png = new Resvg(renderScene(scene, i / scene.fps, voices), { font: { loadSystemFonts: true } }).render().asPng();
      if (!ffmpeg.stdin.write(png)) await Promise.race([once(ffmpeg.stdin, "drain"), done]);
    }
  } catch (error) {
    ffmpeg.kill("SIGKILL"); // otherwise it waits for frames forever
    throw error;
  }
  ffmpeg.stdin.end();
  await done;
  return { file, frames, warnings };
}
