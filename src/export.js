/** MP4 export. Needs @resvg/resvg-js and an ffmpeg binary on PATH. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createScene, renderScene } from "./timeline.js";

export async function exportMp4(input, file) {
  const scene = createScene(input);
  const { Resvg } = await import("@resvg/resvg-js");
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(scene.fps), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "pipe"] });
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
      const png = new Resvg(renderScene(scene, i / scene.fps), { font: { loadSystemFonts: true } }).render().asPng();
      if (!ffmpeg.stdin.write(png)) await Promise.race([once(ffmpeg.stdin, "drain"), done]);
    }
  } catch (error) {
    ffmpeg.kill("SIGKILL"); // otherwise it waits for frames forever
    throw error;
  }
  ffmpeg.stdin.end();
  await done;
  return { file, frames };
}
