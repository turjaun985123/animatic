/** Deterministic, bounded-memory MP4 export. Requires Sharp and ffmpeg on PATH. */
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

/**
 * Export with a bounded in-flight frame queue. `workers` controls memory use;
 * `signal` cancels safely; `onProgress` receives {frames, total, ratio}.
 */
export async function exportFilm(input, file, {
  audioDir,
  workers = Math.min(2, availableParallelism()),
  quality = "standard",
  signal,
  onProgress,
} = {}) {
  if (!Number.isInteger(workers) || workers < 1 || workers > 8) throw new Error("workers must be an integer from 1 to 8");
  const profiles = { draft: { crf: 28, preset: "ultrafast" }, standard: { crf: 20, preset: "veryfast" }, high: { crf: 16, preset: "medium" } };
  if (!profiles[quality]) throw new Error('quality must be "draft", "standard" or "high"');
  if (signal?.aborted) throw new Error("Export cancelled");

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
  const profile = profiles[quality];
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(film.fps), "-i", "-", ...soundArgs(clips, music, film.duration), "-c:v", "libx264", "-preset", profile.preset, "-crf", String(profile.crf), "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "pipe"] });
  let log = "";
  ffmpeg.stderr.on("data", (d) => (log += d));
  ffmpeg.stdin.on("error", () => {});
  const done = new Promise((resolve, reject) => {
    ffmpeg.on("error", (e) => reject(new Error(`Could not start ffmpeg: ${e.message}`)));
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${log}`))));
  });
  done.catch(() => {});

  const total = film.shots.reduce((sum, shot) => sum + shot.frames, 0);
  let frames = 0;
  const queue = [];
  const draw = (shotIndex, time) => {
    const job = toPng(renderShot(film, shotIndex, time, voices));
    job.catch(() => {});
    return job;
  };
  const checkCancelled = () => {
    if (signal?.aborted) throw new Error("Export cancelled");
    if (ffmpeg.exitCode !== null) throw new Error(`ffmpeg exited early (${ffmpeg.exitCode}): ${log}`);
  };
  try {
    for (let shotIndex = 0; shotIndex < film.shots.length; shotIndex++) {
      const shot = film.shots[shotIndex];
      for (let frame = 0; frame < shot.frames; frame++) {
        checkCancelled();
        queue.push(draw(shotIndex, frame / film.fps));
        if (queue.length >= workers) {
          const png = await queue.shift();
          checkCancelled();
          if (!ffmpeg.stdin.write(png)) await Promise.race([once(ffmpeg.stdin, "drain"), done]);
          frames++;
          onProgress?.({ frames, total, ratio: frames / total });
        }
      }
    }
    while (queue.length) {
      checkCancelled();
      const png = await queue.shift();
      if (!ffmpeg.stdin.write(png)) await Promise.race([once(ffmpeg.stdin, "drain"), done]);
      frames++;
      onProgress?.({ frames, total, ratio: frames / total });
    }
  } catch (error) {
    ffmpeg.kill("SIGKILL");
    await done.catch(() => {});
    throw error;
  }
  ffmpeg.stdin.end();
  await done;
  return { file, frames, warnings, quality, workers };
}

/** One scene, no fades. */
export const exportMp4 = (scene, file, options) => exportFilm({ shots: [scene], fade: 0 }, file, options);
