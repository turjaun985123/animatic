import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { z } from "zod";
import { hashSeed, renderFrame } from "@animatic/core";
import { decodeAudioFile, encodeWav, type DecodedAudio as AudioT } from "@animatic/lipsync";
import { generateMusic, synthSfx, footstepSfx, mixdown, measureLoudness, normalizeLoudness, type Surface, type SfxKind, type MusicMood } from "@animatic/audio";
import { snapshot, ToolError, type ProjectState } from "./actions.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

async function writeAudio(project: ProjectState, audio: AudioT, name: string): Promise<string> {
  const dir = join(project.workDir, ".animatic-audio");
  await mkdir(dir, { recursive: true });
  const file = join(dir, name);
  await writeFile(file, encodeWav(audio));
  return relative(project.workDir, file);
}
function uniqueId(project: ProjectState, prefix: string): string {
  let n = project.scene.audioTracks.length + 1;
  let id = `${prefix}-${n}`;
  while (project.scene.audioTracks.some((a) => a.id === id)) { n++; id = `${prefix}-${n}`; }
  return id;
}
export function registerAudioTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);
  add({
    name: "add_music",
    description: "Generate license-free procedural music (seeded) and add it as an audio track. Known BPM enables beat sync.",
    inputSchema: z.object({
      mood: z.enum(["happy", "calm", "tense", "sad", "excited"]).optional(),
      bpm: z.number().positive().optional(), key: z.string().optional(),
      duration: z.number().positive().optional(), gainDb: z.number().optional(),
      start: z.number().min(0).optional(), seed: z.union([z.number(), z.string()]).optional(),
      drums: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      const music = generateMusic({ mood: input.mood as MusicMood | undefined, bpm: input.bpm, key: input.key, duration: input.duration ?? 16, seed: input.seed ?? "music", drums: input.drums });
      const rel = await writeAudio(P, music.audio, `music-${hashSeed(`${input.mood ?? "happy"}:${input.bpm ?? 100}:${input.seed ?? "music"}`).toString(36)}.wav`);
      snapshot(P);
      const id = uniqueId(P, "music");
      const start = input.start ?? 0;
      P.scene.audioTracks.push({ id, src: rel, start, ...(input.gainDb !== undefined ? { gain: input.gainDb } : {}) });
      P.scene.duration = Math.max(P.scene.duration, start + music.audio.duration);
      return { id, path: rel, bpm: music.bpm, beatsSec: music.beatsSec, duration: music.audio.duration, beatTimes: music.beatTimes.slice(0, 16) };
    },
  });
  add({
    name: "add_sfx",
    description: "Synthesize a sound effect (footstep/impact/whoosh/pop/boing/ding/click/laser/door/rustle/thud/splash) and place it on the timeline.",
    inputSchema: z.object({
      kind: z.string(), at: z.number().min(0).optional(), surface: z.enum(["wood", "grass", "stone", "snow", "sand"]).optional(),
      gainDb: z.number().optional(), seed: z.union([z.number(), z.string()]).optional(), freq: z.number().positive().optional(),
    }),
    execute: async (_p, input) => {
      const valid = ["footstep", "impact", "whoosh", "pop", "boing", "ding", "click", "laser", "door", "rustle", "thud", "splash"];
      if (!valid.includes(input.kind)) throw new ToolError("VALIDATION", `Unknown SFX kind "${input.kind}"`, `Available: ${valid.join(", ")}`);
      const audio = input.kind === "footstep"
        ? footstepSfx((input.surface ?? "wood") as Surface, { seed: input.seed ?? "sfx" })
        : synthSfx(input.kind as SfxKind, { seed: input.seed ?? "sfx", freq: input.freq });
      const rel = await writeAudio(P, audio, `sfx-${input.kind}-${hashSeed(`${input.kind}:${input.seed ?? "sfx"}:${input.at ?? 0}`).toString(36)}.wav`);
      snapshot(P);
      const id = uniqueId(P, "sfx");
      const at = input.at ?? 0;
      P.scene.audioTracks.push({ id, src: rel, start: at, ...(input.gainDb !== undefined ? { gain: input.gainDb } : {}) });
      return { id, path: rel, at, duration: audio.duration };
    },
  });
  add({
    name: "auto_foley",
    description: "Generate footstep sounds from detected foot-plant events in the scene's motion (surface-aware).",
    inputSchema: z.object({ surface: z.enum(["wood", "grass", "stone", "snow", "sand"]).optional(), character: z.string().optional(), gainDb: z.number().optional() }),
    execute: async (_p, input) => {
      const scene = P.scene;
      const duration = scene.duration || 4;
      const fps = scene.settings.fps;
      interface Plant { t: number; strength: number }
      const plants: Plant[] = [];
      const charNodes = scene.nodes.filter((n) => n.type === "character" && (!input.character || n.id === input.character));
      const series = new Map<string, Array<{ t: number; y: number }>>();
      const step = Math.max(1, Math.floor(fps / 30));
      for (let f = 0; f <= Math.floor(duration * fps); f += step) {
        const t = f / fps;
        const fs = renderFrame(scene, t);
        for (const node of fs.nodes) {
          if (node.type !== "character" || !node.character) continue;
          for (const foot of ["foot_L", "foot_R"]) {
            const b = node.character.bones[node.character.roles[foot] ?? foot];
            if (!b) continue;
            const key = `${node.id}.${foot}`;
            const arr = series.get(key) ?? [];
            arr.push({ t, y: b.origin.y });
            series.set(key, arr);
          }
        }
      }
      for (const [, arr] of series) {
        const maxY = Math.max(...arr.map((s) => s.y));
        for (let i = 2; i < arr.length - 1; i++) {
          const prev = arr[i - 1]!, cur = arr[i]!, next = arr[i + 1]!;
          // touchdown: foot descending (y increasing) then levelling at ground
          const vyBefore = cur.y - prev.y;
          const vyAfter = next.y - cur.y;
          if (cur.y >= maxY - 3 && vyBefore > 0.5 && Math.abs(vyAfter) < Math.abs(vyBefore) * 0.6 && cur.t > 0.1) {
            plants.push({ t: cur.t, strength: Math.min(1, Math.abs(vyBefore) / 8) });
          }
        }
      }
      plants.sort((a, b) => a.t - b.t);
      if (!plants.length) return { plants: 0, path: null, hint: "No foot plants detected (character may be floating or airborne)." };
      const mixTracks = plants.slice(0, 80).map((pl, i) => ({
        id: `step${i}`,
        audio: footstepSfx((input.surface ?? "wood") as Surface, { seed: `step-${i}`, gain: 0.4 + pl.strength * 0.6 }),
        start: pl.t,
        gainDb: input.gainDb ?? -4,
      }));
      const mixed = mixdown(mixTracks);
      const rel = await writeAudio(P, { samples: mixed.samples, sampleRate: mixed.sampleRate, channelCount: 1, duration: mixed.duration }, `foley-${hashSeed(`foley:${plants.length}:${input.surface ?? "wood"}`).toString(36)}.wav`);
      snapshot(P);
      const id = uniqueId(P, "foley");
      P.scene.audioTracks.push({ id, src: rel, start: 0 });
      return { plants: plants.length, path: rel, id, duration: mixed.duration };
    },
  });
  add({
    name: "duck_music",
    description: "Regenerate the music track with dialogue-activated ducking (sidechain from dialogue tracks).",
    inputSchema: z.object({ musicId: z.string().optional(), maxReductionDb: z.number().positive().optional(), thresholdDb: z.number().optional() }),
    execute: async (_p, input) => {
      const scene = P.scene;
      const musicTrack = input.musicId
        ? scene.audioTracks.find((a) => a.id === input.musicId)
        : scene.audioTracks.find((a) => a.id.startsWith("music")) ?? scene.audioTracks[scene.audioTracks.length - 1];
      if (!musicTrack) throw new ToolError("NOT_FOUND", "No music audio track found", "Add music first with add_music, or pass musicId.");
      const dialogueTracks = scene.audioTracks.filter((a) => a.id !== musicTrack.id);
      if (!dialogueTracks.length) throw new ToolError("VALIDATION", "No dialogue tracks to duck under", "Add dialogue first (add_dialogue), then duck_music.");
      const musicAudio = await decodeAudioFile(resolve(P.workDir, musicTrack.src));
      const dialogueMix = mixdown(await Promise.all(dialogueTracks.map(async (tr, i) => ({
        id: `dlg${i}`, audio: await decodeAudioFile(resolve(P.workDir, tr.src)), start: tr.start,
      }))));
      const sidechain: AudioT = { samples: dialogueMix.samples, sampleRate: dialogueMix.sampleRate, channelCount: 1, duration: dialogueMix.duration };
      const ducked = mixdown([{ id: musicTrack.id, audio: musicAudio, start: musicTrack.start, duck: { sidechain, sidechainStart: 0, thresholdDb: input.thresholdDb ?? -30, ratio: 6, maxReductionDb: input.maxReductionDb ?? 12 } }]);
      const rel = await writeAudio(P, { samples: ducked.samples, sampleRate: ducked.sampleRate, channelCount: 1, duration: ducked.duration }, `ducked-${musicTrack.id}.wav`);
      snapshot(P);
      musicTrack.src = rel;
      return { musicId: musicTrack.id, path: rel, duration: ducked.duration };
    },
  });
  add({
    name: "normalize_loudness",
    description: "Measure the scene mix loudness (BS.1770) and rewrite it as a single normalized track at the target LUFS.",
    inputSchema: z.object({ targetLufs: z.number().optional(), apply: z.boolean().optional() }),
    execute: async (_p, input) => {
      const scene = P.scene;
      if (!scene.audioTracks.length) return { applied: false, hint: "No audio tracks in scene." };
      const decoded = await Promise.all(scene.audioTracks.map(async (tr, i) => ({
        id: tr.id, audio: await decodeAudioFile(resolve(P.workDir, tr.src)), start: tr.start, gainDb: tr.gain,
      })));
      const mix = mixdown(decoded);
      const before = measureLoudness(mix.samples, mix.sampleRate);
      const target = input.targetLufs ?? -14;
      if (input.apply === false) return { applied: false, before, target };
      const normalized = normalizeLoudness(mix.samples, mix.sampleRate, target);
      const rel = await writeAudio(P, { samples: normalized.samples, sampleRate: mix.sampleRate, channelCount: 1, duration: normalized.samples.length / mix.sampleRate }, `normalized-${hashSeed(`norm:${target}:${decoded.length}`).toString(36)}.wav`);
      snapshot(P);
      scene.audioTracks = [{ id: "mix-normalized", src: rel, start: 0 }];
      return { applied: true, path: rel, before, after: normalized.report };
    },
  });
  return executor;
}
export type { AudioT };