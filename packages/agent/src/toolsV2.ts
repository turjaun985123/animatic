import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { scalarTrack, discreteTrack, type Track, type SceneDocument } from "@animatic/core";
import { createRig } from "@animatic/rig";
import { emotionTracks, blendEmotions, emotionFromValenceArousal, PERSONALITIES, personalityFx, generateAction, ragdollMotion, bounceDance, headBobTracks, cameraPulseTracks, autoCutFromDialogue, type MotionOutput, type GenOptions } from "@animatic/motion";
import { decodeAudioFile, lipSyncFromAudio, retimeDialogueTracks } from "@animatic/lipsync";
import { detectTempo as detectTempoFromBeat } from "@animatic/motion";
import { bodyTracks, type WorldSpec } from "@animatic/physics";
import { particleEmitter, PARTICLE_PRESET_KINDS, type ParticlePresetKind } from "@animatic/render";
import { exportGif, exportWebM, exportApng, exportPngSequence, exportSpriteSheet, exportLottie, exportAnimatedSvg } from "@animatic/render";
import { applyStylePackToScene, listStylePacks, importSvgLayered, importSpine, importLottie, importPngSequence, instantiateClipTracks } from "@animatic/assets";
import { captionsFromAlignment } from "@animatic/audio";
import { TranscriptAligner, diarize } from "@animatic/lipsync";
import { snapshot, characterNode, characterRootAt, ToolError, cloneScene } from "./actions.js";
import { findNodePath } from "./perceive.js";
import type { ToolExecutor, ToolDef } from "./tools.js";
import { registerV2ToolsB } from "./toolsV3.js";
import { parseMotionText, compilePlan, explainPlan, MotionParseError } from "@animatic/motion-nl";
import { fillTemplate, TemplateFillError } from "@animatic/templates";
import { lintScene } from "./qa.js";

function shiftTracksBy(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as unknown as Track));
}
export function registerV2Tools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);
  add({
    name: "set_emotion",
    description: "Apply an emotion (or blend / valence-arousal point) to a character's face via action-unit tracks, with overshoot easing.",
    inputSchema: z.object({
      character: z.string(),
      emotion: z.string().optional(),
      blend: z.object({ a: z.string(), b: z.string(), weight: z.number().min(0).max(1) }).optional(),
      valenceArousal: z.object({ valence: z.number(), arousal: z.number() }).optional(),
      at: z.union([z.number(), z.string()]).optional(),
      duration: z.number().positive().optional(),
      intensity: z.number().min(0).max(2).optional(),
      returnToNeutral: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      characterNode(P.scene, input.character);
      const at = input.at !== undefined ? (typeof input.at === "number" ? input.at : (P.scene.markers.find((m) => m.name === input.at)?.t ?? 0)) : 0;
      const au = input.blend
        ? blendEmotions(input.blend.a, input.blend.b, input.blend.weight)
        : input.valenceArousal
          ? emotionFromValenceArousal(input.valenceArousal.valence, input.valenceArousal.arousal).au
          : null;
      const tracks = au
        ? emotionTracks(input.character, au, { at, duration: input.duration ?? 1.2, intensity: input.intensity ?? 1, returnToNeutral: input.returnToNeutral })
        : emotionTracks(input.character, input.emotion ?? "neutral", { at, duration: input.duration ?? 1.2, intensity: input.intensity ?? 1, returnToNeutral: input.returnToNeutral });
      snapshot(P);
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      P.scene.duration = Math.max(P.scene.duration, at + (input.duration ?? 1.2));
      return { character: input.character, at, tracks: tracks.length };
    },
  });
  add({
    name: "set_personality",
    description: "Apply a personality profile (confident/nervous/lazy/energetic/elderly/child) as sustained posture tracks + scene record for future actions.",
    inputSchema: z.object({ character: z.string(), personality: z.string(), at: z.number().min(0).optional(), duration: z.number().positive().optional() }),
    execute: (_p, input) => {
      characterNode(P.scene, input.character);
      const fx = personalityFx({ personality: input.personality });
      const at = input.at ?? 0;
      const duration = input.duration ?? 4;
      snapshot(P);
      const style = P.scene.style as Record<string, unknown>;
      const personalities = (style["personalities"] as Record<string, string> | undefined) ?? {};
      personalities[input.character] = input.personality;
      style["personalities"] = personalities;
      P.scene.style = style;
      const tracks: Track[] = [
        scalarTrack(`${input.character}.torso.rot`, [{ t: at, v: (fx.leanDeg * Math.PI) / 180 }, { t: at + duration, v: (fx.leanDeg * Math.PI) / 180 }]) as unknown as Track,
        scalarTrack(`${input.character}.head.rot`, [{ t: at, v: (-fx.leanDeg * 0.5 * Math.PI) / 180 }, { t: at + duration, v: (-fx.leanDeg * 0.5 * Math.PI) / 180 }]) as unknown as Track,
      ];
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      return { character: input.character, personality: input.personality, fx, at, duration };
    },
  });
  add({
    name: "auto_direct",
    description: "Propose + apply a camera plan from the scene's dialogue beats (shot/reverse-shot closeups, wide joins) using autoCutFromDialogue.",
    inputSchema: z.object({ apply: z.boolean().optional() }),
    execute: (_p, input) => {
      const scene = P.scene;
      const segs = scene.dialogue.map((d) => {
        const node = scene.nodes.find((n) => n.id === d.character);
        const x = node?.transform?.x ?? scene.settings.width / 2;
        const y = node?.transform?.y ?? scene.settings.height * 0.8;
        return { start: d.start, end: d.end ?? d.start + 2, speaker: d.character, speakerPos: { x, y }, speakerHeadY: y - 220 };
      }).filter((s) => s.end > s.start);
      if (!segs.length) throw new ToolError("VALIDATION", "auto_direct needs dialogue in the scene", "Add dialogue first (add_dialogue), then auto_direct.");
      const cut = autoCutFromDialogue("camera", segs, { canvas: { w: scene.settings.width, h: scene.settings.height }, fps: scene.settings.fps });
      if (input.apply !== false) {
        snapshot(P);
        scene.tracks.push(...(cut.tracks as unknown as SceneDocument["tracks"]));
      }
      return { applied: input.apply !== false, shots: cut.shots, violations: cut.violations };
    },
  });
  add({
    name: "add_captions",
    description: "Generate SRT/VTT/ASS captions from dialogue alignments and add burned-in screen-space caption tracks to the scene.",
    inputSchema: z.object({ srtPath: z.string().optional(), speakerNames: z.record(z.string()).optional() }),
    execute: async (_p, input) => {
      const scene = P.scene;
      const allCues: Array<{ start: number; end: number; text: string }> = [];
      for (const d of scene.dialogue) {
        let alignment;
        if (d.audio) {
          const audio = await decodeAudioFile(resolve(P.workDir, d.audio));
          alignment = d.text ? new TranscriptAligner().align(audio, d.text) : new TranscriptAligner().align(audio, d.text ?? "");
          allCues.push(...alignment.words.map((w) => ({ start: w.start + d.start, end: w.end + d.start, text: `${input.speakerNames?.[d.character] ?? d.character}: ${w.word.trim()}` })));
        } else if (d.text) {
          allCues.push({ start: d.start, end: d.end ?? d.start + 2, text: `${input.speakerNames?.[d.character] ?? d.character}: ${d.text}` });
        }
      }
      const fmt = (t: number) => {
        const ms = Math.round(t * 1000);
        const hh = String(Math.floor(ms / 3600000)).padStart(2, "0");
        const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
        const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
        return `${hh}:${mm}:${ss},${String(ms % 1000).padStart(3, "0")}`;
      };
      const srt = allCues.map((c, i) => `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}\n`).join("\n");
      const srtPath = resolve(P.workDir, input.srtPath ?? "subtitles.srt");
      await mkdir(dirname(srtPath), { recursive: true });
      await writeFile(srtPath, srt);
      // burned-in caption nodes (screen-space, 2 rows chunked)
      snapshot(P);
      const hasCap = scene.nodes.some((n) => n.id === "caption1");
      if (!hasCap) {
        scene.nodes.push(
          { id: "caption1", type: "text", text: "", fontSize: 42, fill: "#ffffff", align: "center", fontFamily: "Noto Sans Bengali", weight: "bold", screenSpace: true, z: 60, transform: { x: scene.settings.width / 2, y: scene.settings.height - 172 } } as never,
          { id: "caption2", type: "text", text: "", fontSize: 42, fill: "#ffffff", align: "center", fontFamily: "Noto Sans Bengali", weight: "bold", screenSpace: true, z: 60, transform: { x: scene.settings.width / 2, y: scene.settings.height - 118 } } as never,
        );
      }
      const cap1Keys: Array<{ t: number; v: string }> = [{ t: 0, v: "" }];
      const cap2Keys: Array<{ t: number; v: string }> = [{ t: 0, v: "" }];
      for (const cue of allCues) {
        const body = cue.text;
        const mid = Math.ceil(body.length / 2);
        const splitAt = body.lastIndexOf(" ", mid);
        const row1 = splitAt > 4 ? body.slice(0, splitAt) : body;
        const row2 = splitAt > 4 ? body.slice(splitAt + 1) : "";
        cap1Keys.push({ t: cue.start, v: row1 }, { t: cue.end + 0.05, v: "" });
        cap2Keys.push({ t: cue.start, v: row2 }, { t: cue.end + 0.05, v: "" });
      }
      scene.tracks.push(
        discreteTrack("caption1.text", cap1Keys) as unknown as Track,
        discreteTrack("caption2.text", cap2Keys) as unknown as Track,
      );
      return { cues: allCues.length, srtPath, burnedIn: true };
    },
  });
  add({
    name: "add_particles",
    description: "Add a deterministic particle emitter node (dustPuff/sparkle/confetti/smoke/rain/snow/fire/impactBurst/speedLines/hearts/stars).",
    inputSchema: z.object({
      id: z.string().optional(), preset: z.string(), x: z.number().optional(), y: z.number().optional(),
      rate: z.number().positive().optional(), seed: z.union([z.number(), z.string()]).optional(),
    }),
    execute: (_p, input) => {
      if (!(PARTICLE_PRESET_KINDS as readonly string[]).includes(input.preset)) {
        throw new ToolError("VALIDATION", `Unknown particle preset "${input.preset}"`, `Available: ${PARTICLE_PRESET_KINDS.join(", ")}`);
      }
      const id = input.id ?? `particles-${P.scene.nodes.length}`;
      if (P.scene.nodes.some((n) => n.id === id)) throw new ToolError("DUPLICATE_ID", `Node "${id}" exists`, "Choose a different id via the id param.");
      const emitter = particleEmitter(input.preset as ParticlePresetKind, { x: input.x ?? 0, y: input.y ?? 0, rate: input.rate, seed: input.seed });
      snapshot(P);
      P.scene.nodes.push({ id, type: "particles", emitter } as never);
      return { id, preset: input.preset, emitter };
    },
  });
  add({
    name: "apply_postfx",
    description: "Set the scene post-FX stack (blur/bloom/posterize/halftone/crt/outline/chromaticAberration/radialBlur/dof/lut).",
    inputSchema: z.object({ stack: z.array(z.record(z.unknown())), grade: z.string().optional(), grain: z.number().min(0).optional(), lineBoil: z.number().min(0).optional() }),
    execute: (_p, input) => {
      snapshot(P);
      const style = { ...(P.scene.style as Record<string, unknown>) };
      style["postfx"] = input.stack;
      if (input.grade) style["grade"] = input.grade;
      if (input.grain !== undefined) style["grain"] = input.grain;
      if (input.lineBoil !== undefined) style["lineBoil"] = input.lineBoil;
      P.scene.style = style;
      return { postfx: input.stack.length, style: P.scene.style };
    },
  });
  add({
    name: "set_style_pack",
    description: "Apply a style pack (flat/papercut/sketchy/rubberhose/neon/chalkboard): palette + grade + grain + boil + postfx in one call.",
    inputSchema: z.object({ pack: z.string() }),
    execute: (_p, input) => {
      snapshot(P);
      try { applyStylePackToScene(P.scene, input.pack); }
      catch (e) { throw new ToolError("VALIDATION", e instanceof Error ? e.message : String(e), `Available packs: ${listStylePacks().map((p) => p.id).join(", ")}`); }
      return { pack: input.pack, style: P.scene.style };
    },
  });
  add({
    name: "import_asset",
    description: "Import an asset file into the scene: layered SVG, Spine JSON, Lottie JSON, or PNG-sequence manifest.",
    inputSchema: z.object({
      kind: z.enum(["svg", "spine", "lottie", "pngseq"]),
      path: z.string(), id: z.string().optional(), animation: z.string().optional(),
    }),
    execute: async (_p, input) => {
      const filePath = resolve(P.workDir, input.path);
      const text = await readFile(filePath, "utf8").catch(() => { throw new ToolError("NOT_FOUND", `Asset file "${input.path}" cannot be read`, "Check the path relative to the project workDir."); });
      snapshot(P);
      if (input.kind === "svg") {
        const { value, warnings } = importSvgLayered(text);
        P.scene.nodes.push(...(value as never[]));
        return { imported: value.length, warnings };
      }
      if (input.kind === "lottie") {
        const { value, warnings } = importLottie(text);
        P.scene.nodes.push(...(value.nodes as never[]));
        P.scene.tracks.push(...(value.tracks as unknown as SceneDocument["tracks"]));
        return { imported: value.nodes.length, tracks: value.tracks.length, warnings };
      }
      if (input.kind === "spine") {
        const { value, warnings } = importSpine(text);
        const id = input.id ?? "spine-char";
        P.scene.nodes.push({ id, type: "character", character: value.character, transform: { x: P.scene.settings.width / 2, y: P.scene.settings.height * 0.82 } } as never);
        let applied = 0;
        if (input.animation && value.animations[input.animation]) {
          const tracks = instantiateClipTracks(value.animations[input.animation]!, id);
          P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
          applied = tracks.length;
        }
        return { imported: id, animations: Object.keys(value.animations), appliedTracks: applied, warnings };
      }
      const manifest = JSON.parse(text) as { frames: string[]; fps?: number; width?: number; height?: number };
      const { value, warnings } = importPngSequence(manifest, { id: input.id ?? "pngseq", baseDir: dirname(filePath) });
      P.scene.nodes.push(value.node as never);
      P.scene.tracks.push(...(value.tracks as unknown as SceneDocument["tracks"]));
      return { imported: (value.node as { id: string }).id, tracks: value.tracks.length, warnings };
    },
  });
  add({
    name: "export_as",
    description: "Export the scene as gif/webm/apng/pngseq/sprite/lottie/svg (animated SMIL subset).",
    inputSchema: z.object({
      format: z.enum(["gif", "webm", "apng", "pngseq", "sprite", "lottie", "svg"]),
      output: z.string(), fps: z.number().positive().optional(),
      width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), alpha: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      const out = resolve(P.workDir, input.output);
      await mkdir(dirname(out), { recursive: true });
      const base = { output: out, fps: input.fps, width: input.width, height: input.height };
      const scene = P.scene;
      switch (input.format) {
        case "gif": return exportGif(scene, base);
        case "webm": return exportWebM(scene, { ...base, alpha: input.alpha });
        case "apng": return exportApng(scene, base);
        case "pngseq": return exportPngSequence(scene, { ...base, dir: dirname(out) });
        case "sprite": return exportSpriteSheet(scene, base);
        case "lottie": return exportLottie(scene, base);
        case "svg": return exportAnimatedSvg(scene, base);
      }
    },
  });
  add({
    name: "retime_dialogue",
    description: "Replace a dialogue line's voice with a new audio file (longer/shorter), re-running lip-sync and shifting later lines to avoid overlaps.",
    inputSchema: z.object({ dialogueId: z.string().optional(), character: z.string().optional(), audio: z.string(), at: z.number().min(0).optional() }),
    execute: async (_p, input) => {
      const scene = P.scene;
      const entry = input.dialogueId
        ? scene.dialogue.find((d) => d.id === input.dialogueId)
        : [...scene.dialogue].reverse().find((d) => !input.character || d.character === input.character);
      if (!entry) throw new ToolError("NOT_FOUND", "Dialogue entry not found", "Pass dialogueId from describe_scene, or character name of the last line.");
      const audioPath = resolve(P.workDir, input.audio);
      const audio = await decodeAudioFile(audioPath).catch(() => { throw new ToolError("AUDIO_LOAD_FAILED", `Cannot load "${input.audio}"`, "Provide a WAV (or mp3/ogg via ffmpeg fallback)."); });
      const start = input.at ?? entry.start;
      const oldStart = entry.start, oldEnd = entry.end ?? entry.start + 2;
      const result = await lipSyncFromAudio(audio, entry.text, entry.character, { fps: scene.settings.fps, speakerOffset: start, visemeSet: characterNode(scene, entry.character).character.mouthSet, performance: true });
      snapshot(P);
      const mouthFamily = (target: string) => ["mouth", "jaw", "lipWidth", "lipRound", "teeth", "blink", "gazeX", "gazeY", "brow"].some((c) => target === `${entry.character}.${c}` || target.startsWith(`${entry.character}.head.`));
      const kept = scene.tracks.filter((tr) => {
        if (!mouthFamily(tr.target)) return true;
        const keys = tr.keys as Array<{ t: number }>;
        return !keys.some((k) => k.t >= oldStart - 0.6 && k.t <= oldEnd + 0.6);
      });
      const retimed = retimeDialogueTracks(kept as never, entry.character, { start: oldStart, end: oldEnd }, 1);
      void retimed;
      const delta = start + audio.duration - oldEnd;
      // shift later dialogue + their audio tracks by delta (cascade)
      for (const d of scene.dialogue) {
        if (d.id === entry.id) continue;
        if (d.start >= oldStart) { d.start += delta; if (d.end !== undefined) d.end += delta; }
      }
      for (const a of scene.audioTracks) {
        if (a.start >= oldStart && a.start !== oldStart) a.start += delta;
      }
      void delta;
      scene.tracks = [...(kept as unknown as SceneDocument["tracks"]), ...(result.tracks as unknown as SceneDocument["tracks"])];
      const relAudio = input.audio;
      entry.audio = relAudio;
      entry.start = start;
      entry.end = start + audio.duration;
      const maxDialogueEnd = Math.max(0, ...scene.dialogue.map((d) => d.end ?? d.start));
      scene.duration = Math.max(scene.duration, maxDialogueEnd + 0.3);
      const at = scene.audioTracks.find((a) => a.src === entry.audio && a.start === oldStart);
      if (at) { at.src = relAudio; at.start = start; }
      else scene.audioTracks.push({ id: `audio-${entry.id}-dub`, src: relAudio, start });
      return { dialogueId: entry.id, start, end: entry.end, duration: audio.duration };
    },
  });
  add({
    name: "diarize_audio",
    description: "Diarize a mixed mono recording into speaker turns (pitch/MFCC k-means) and bind them to character ids in order.",
    inputSchema: z.object({ audio: z.string(), characters: z.array(z.string()).min(1), speakers: z.number().int().positive().optional() }),
    execute: async (_p, input) => {
      const audio = await decodeAudioFile(resolve(P.workDir, input.audio));
      const turns = diarize(audio, { speakers: input.speakers ?? input.characters.length });
      const bound = turns.map((t) => ({ ...t, character: input.characters[Math.min(t.speaker, input.characters.length - 1)]! }));
      return { turns: bound, speakers: input.characters };
    },
  });
  add({
    name: "sync_to_beat",
    description: "Detect tempo from an audio file and lock a dance/head-bob/camera-pulse to the beat grid.",
    inputSchema: z.object({
      audio: z.string(), character: z.string().optional(), action: z.enum(["dance", "bob", "cameraPulse"]).default("dance"),
      duration: z.number().positive().optional(), style: z.string().optional(),
    }),
    execute: async (_p, input) => {
      const audio = await decodeAudioFile(resolve(P.workDir, input.audio));
      const grid = detectTempoFromBeat(audio);
      snapshot(P);
      let tracks: Track[] = [];
      if (input.action === "bob" && input.character) {
        tracks = headBobTracks(input.character, grid, { duration: input.duration });
      } else if (input.action === "cameraPulse") {
        tracks = cameraPulseTracks("camera", grid, { duration: input.duration });
      } else if (input.character) {
        const rig = createRig(characterNode(P.scene, input.character).character);
        const start = characterRootAt(P.scene, input.character, 0);
        const out = bounceDance(input.character, rig, { start, duration: input.duration ?? Math.min(audio.duration, 16), beats: grid, style: input.style as never });
        tracks = out.tracks;
      }
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      return { bpm: grid.bpm, beats: grid.beats.length, downbeats: grid.downbeats.length, tracksApplied: tracks.length };
    },
  });
  add({
    name: "add_physics_body",
    description: "Add a rigid-body prop simulated deterministically (circle/box, ground collision) with x/y/rot tracks.",
    inputSchema: z.object({
      id: z.string(), kind: z.enum(["circle", "box"]), x: z.number(), y: z.number(),
      radius: z.number().positive().optional(), w: z.number().positive().optional(), h: z.number().positive().optional(),
      vx: z.number().optional(), vy: z.number().optional(), mass: z.number().min(0).optional(),
      restitution: z.number().min(0).max(1).optional(), friction: z.number().min(0).max(1).optional(),
      groundY: z.number().optional(), duration: z.number().positive().optional(), angle: z.number().optional(),
    }),
    execute: (_p, input) => {
      const duration = input.duration ?? 3;
      const spec: WorldSpec = {
        gravity: 1200, groundY: input.groundY ?? null,
        bodies: [{
          id: input.id, kind: input.kind, x: input.x, y: input.y, angle: input.angle,
          radius: input.radius, w: input.w, h: input.h, vx: input.vx, vy: input.vy,
          mass: input.mass ?? 1, friction: input.friction, restitution: input.restitution,
        }],
      };
      const tracks = bodyTracks(spec, duration, { fps: P.scene.settings.fps });
      const radius = input.radius ?? 16;
      const wdt = input.w ?? radius * 1.6, hgt = input.h ?? radius * 1.6;
      snapshot(P);
      P.scene.nodes.push({
        id: input.id, type: "shape",
        shape: input.kind === "circle"
          ? { kind: "ellipse", points: [], rx: radius, ry: radius, fill: "#f59e0b" }
          : { kind: "rect", points: [[-wdt / 2, -hgt / 2], [wdt / 2, -hgt / 2], [wdt / 2, hgt / 2], [-wdt / 2, hgt / 2]], fill: "#3b82f6" },
        transform: { x: input.x, y: input.y },
      } as never);
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      P.scene.duration = Math.max(P.scene.duration, duration);
      return { id: input.id, tracks: tracks.length, duration };
    },
  });
  add({
    name: "enable_ragdoll",
    description: "Blend a character into a deterministic verlet ragdoll (impulse + ground collision) and back.",
    inputSchema: z.object({
      character: z.string(), at: z.number().min(0).optional(), duration: z.number().positive().optional(),
      impulseX: z.number().optional(), impulseY: z.number().optional(), spin: z.number().optional(),
    }),
    execute: (_p, input) => {
      const scene = P.scene;
      const charNode = characterNode(scene, input.character);
      const rig = createRig(charNode.character);
      const at = input.at ?? 0;
      const start = characterRootAt(scene, input.character, at);
      const out = ragdollMotion(input.character, rig, {
        start, groundY: start.y, duration: input.duration ?? 1.6,
        impulse: { x: input.impulseX ?? 160, y: input.impulseY ?? -240 },
        spin: input.spin ?? 1.5, fps: scene.settings.fps,
      });
      snapshot(P);
      const shifted = out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + at })) } as unknown as Track));
      scene.tracks.push(...(shifted as unknown as SceneDocument["tracks"]));
      scene.duration = Math.max(scene.duration, at + out.duration);
      return { character: input.character, at, duration: out.duration, tracks: shifted.length };
    },
  });
  add({
    name: "plan_motion",
    description: "Natural-language motion: parse text into a validated MotionPlan, compile with deterministic generators, lint-check prospectively, and optionally apply tracks to the scene. Actors default to scene characters.",
    inputSchema: z.object({
      text: z.string().min(1),
      actors: z.array(z.string()).optional(),
      apply: z.boolean().optional(),
      groundY: z.number().optional(),
      sceneWidth: z.number().optional(),
    }),
    execute: (_p, input) => {
      const scene = P.scene;
      const collect = (nodes: SceneDocument["nodes"], out: string[] = []): string[] => {
        for (const n of nodes) {
          if (n.type === "character") out.push(n.id);
          if (n.type === "group") collect(n.children, out);
        }
        return out;
      };
      const actors = input.actors?.length ? input.actors : collect(scene.nodes);
      if (!actors.length) throw new ToolError("NO_ACTORS", "No actors supplied and the scene has no characters.", "Add a character first (add_character) or pass actors explicitly.");
      let plan;
      try { plan = parseMotionText(input.text, { actors }); }
      catch (e) {
        if (e instanceof MotionParseError) throw new ToolError("MOTION_PARSE_INVALID", `${e.what}: ${e.why}`, e.fix);
        throw e;
      }
      const rigs: Record<string, { rig: ReturnType<typeof createRig> }> = {};
      for (const a of actors) {
        try { rigs[a] = { rig: createRig(characterNode(scene, a).character) }; }
        catch { throw new ToolError("ACTOR_NOT_FOUND", `Actor "${a}" is not a character in the scene.`, `Add ${a} with add_character, or pass only existing character ids as actors.`); }
      }
      const groundY = input.groundY ?? (() => { try { return characterRootAt(scene, actors[0]!, 0).y; } catch { return scene.settings.height * 0.8; } })();
      const compiled = compilePlan(plan, { rigs, groundY, fps: scene.settings.fps, sceneWidth: input.sceneWidth ?? scene.settings.width });
      // Prospective lint on a clone with tracks applied (auto-repair surface).
      const prospective = cloneScene(scene);
      prospective.tracks.push(...(compiled.tracks as unknown as SceneDocument["tracks"]));
      prospective.duration = Math.max(prospective.duration, compiled.duration + 0.3);
      const lintErrors = lintScene(prospective).filter((i) => i.severity === "error");
      let applied = false;
      if (input.apply) {
        snapshot(P);
        scene.tracks.push(...(compiled.tracks as unknown as SceneDocument["tracks"]));
        scene.duration = Math.max(scene.duration, compiled.duration + 0.3);
        applied = true;
      }
      return { plan, beats: compiled.beats, duration: compiled.duration, lintErrors, applied, explanation: explainPlan(compiled) };
    },
  });
  add({
    name: "fill_template",
    description: "Instantiate a template (bangladesh-starter, explainer, product-demo, story-short, news-bite, quiz, tutorial, comedy-skit, lyric-video, testimonial, countdown-list, before-after, announcement) with slot data. Validates slots, auto-fits duration, lints prospectively; optionally replaces the project scene.",
    inputSchema: z.object({
      template: z.string(),
      data: z.record(z.unknown()).optional(),
      apply: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      let filled;
      try {
        filled = await fillTemplate(input.template, input.data ?? {}, { audioDir: join(P.workDir, "template-audio"), fps: P.scene.settings.fps, seed: 7 });
      } catch (e) {
        if (e instanceof TemplateFillError) throw new ToolError("TEMPLATE_FILL_INVALID", e.message, "Fix slot data per the template slot list (see list_capabilities templates) and retry.");
        throw e;
      }
      const lintErrors = lintScene(filled.scene).filter((i) => i.severity === "error");
      let applied = false;
      if (input.apply) {
        snapshot(P);
        P.scene = filled.scene;
        applied = true;
      }
      return { templateId: filled.templateId, duration: filled.scene.duration, adjustments: filled.adjustments, lintErrors, applied };
    },
  });
  registerV2ToolsB(executor);
  return executor;
}
