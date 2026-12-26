/** MP4 export. Needs sharp and an ffmpeg binary on PATH. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { availableParallelism } from "node:os";
import { createFilm, renderShot } from "./film.js";
import { resolveAudio, loadEnvelope } from "./audio.js";
import { toPng } from "./raster.js";

/** Build ffmpeg audio arguments: voice clips at their times, music looped and lowered under speech. */
export function soundArgs(clips, music, duration) {
  if (!clips.length && !music) return [];
  const inputs = [], parts = [], labels = [];
  clips.forEach((c, i) => {
    inputs.push("-protocol_whitelist", "file,pipe", "-t", String(c.duration), "-i", c.path);
    parts.push(`[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(c.at * 1000)}:all=1[a${i}]`);
    labels.push(`[a${i}]`);
  });
  if (music) {
    inputs.push("-protocol_whitelist", "file,pipe", "-stream_loop", "-1", "-i", music.path);
    const speaking = clips.map((c) => `between(t,${c.at.toFixed(2)},${(c.at + c.duration).toFixed(2)})`).join("+") || "0";
    parts.push(`[${clips.length + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${duration},volume='if(gt(${speaking},0),${(music.volume * 0.35).toFixed(3)},${music.volume})':eval=frame,afade=t=out:st=${Math.max(0, duration - 1).toFixed(2)}:d=1[m]`);
    labels.push("[m]");
  }
  parts.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0,apad[mix]`);
  return [...inputs, "-filter_complex", parts.join(";"), "-map", "0:v", "-map", "[mix]", "-c:a", "aac", "-t", String(duration)];
}

export async function exportFilm(input, file, { audioDir } = {}) {
  const film = createFilm(input);
  const voices = new Map(), clips = [], warnings = [];
  for (const shot of film.shots) for (const ch of shot.scene.characters) for (const a of ch.actions ?? []) {
    if (a.audio === undefined) continue;
    const path = await resolveAudio(a.audio, audioDir), voice = await loadEnvelope(path);
    voices.set(a, voice.values);
    clips.push({ path, at: shot.start + a.at, duration: a.duration });
    if (voice.seconds > a.duration + 0.05) warnings.push(`${a.audio} is ${voice.seconds.toFixed(2)}s but its say lasts ${a.duration}s, so it is cut off`);
  }
  const music = film.music && { path: await resolveAudio(film.music.file, audioDir), volume: film.music.volume };
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(film.fps), "-i", "-", ...soundArgs(clips, music, film.duration), "-c:v", "libx264", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "pipe"] });
  let log = "";
  ffmpeg.stderr.on("data", (d) => (log += d));
  ffmpeg.stdin.on("error", () => {});
  const done = new Promise((resolve, reject) => {
    ffmpeg.on("error", (e) => reject(new Error(`Could not start ffmpeg: ${e.message}`)));
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${log}`))));
  });
  done.catch(() => {});
  let frames = 0;
  // draw several frames at once, but always write them in order
  const lanes = Math.max(1, Math.min(8, availableParallelism()));
  const jobs = film.shots.flatMap((shot, index) => Array.from({ length: shot.frames }, (_, i) => [index, i / film.fps]));
  const queue = [];
  const draw = ([index, t]) => {
    const job = toPng(renderShot(film, index, t, voices));
    job.catch(() => {}); // the error is raised when this frame's turn comes
    return job;
  };
  try {
    for (let next = 0; frames < jobs.length && ffmpeg.exitCode === null; frames++) {
      while (next < jobs.length && queue.length < lanes) queue.push(draw(jobs[next++]));
      const png = await queue.shift();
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
/** One scene, no fades. */
export const exportMp4 = (scene, file, options) => exportFilm({ shots: [scene], fade: 0 }, file, options);
