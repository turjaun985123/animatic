import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import {
  renderFrame, resolveTime, sceneEnd, scalarTrack, discreteTrack, hashSeed,
  type SceneDocument, type Track, type CharacterNodeT,
} from "@animatic/core";
import { buildCharacter, createRig, type Rig } from "@animatic/rig";
import {
  generateAction, locomotion, idleLife, moveTo, applyPrinciples,
  type MotionOutput, type GenOptions, type LocomotionKind, type MotionStyle,
} from "@animatic/motion";
import {
  formantSynthesize, lipSyncFromAudio, decodeAudioFile, encodeWav,
  createKokoroAdapter, detectKokoroLang, kokoroAvailable, kokoroCacheKey, defaultKokoroVoice,
  getVoiceAdapter, listVoiceAdapters, VOICE_ADAPTER_NAMES,
} from "@animatic/lipsync";
import { makeProp } from "@animatic/assets";
import { getActionSkill, getCharacterSkill } from "./skills.js";
import type { ActionMeta } from "./perceive.js";

export class ToolError extends Error {
  constructor(public code: string, message: string, public hint: string, public fixCall?: { tool: string; input: unknown }) { super(message); this.name = "ToolError"; }
}
export interface ProjectState {
  scene: SceneDocument;
  undoStack: SceneDocument[];
  redoStack: SceneDocument[];
  actionsMeta: ActionMeta[];
  workDir: string;
  checkpoints?: Map<string, SceneDocument>;
  branches?: Map<string, SceneDocument>;
  servers?: Array<{ close: () => Promise<void> }>;
}
export function cloneScene(scene: SceneDocument): SceneDocument { return JSON.parse(JSON.stringify(scene)) as SceneDocument; }
export function snapshot(project: ProjectState): void {
  project.undoStack.push(cloneScene(project.scene));
  if (project.undoStack.length > 60) project.undoStack.shift();
  project.redoStack = [];
}
export function findNode(scene: SceneDocument, id: string): { node: SceneDocument["nodes"][number]; parentList: SceneDocument["nodes"] } | null {
  const walk = (nodes: SceneDocument["nodes"]): { node: SceneDocument["nodes"][number]; parentList: SceneDocument["nodes"] } | null => {
    for (const n of nodes) {
      if (n.id === id) return { node: n, parentList: nodes };
      if (n.type === "group") { const f = walk(n.children); if (f) return f; }
    }
    return null;
  };
  return walk(scene.nodes);
}
export function characterNode(scene: SceneDocument, id: string): CharacterNodeT {
  const found = findNode(scene, id);
  if (!found || found.node.type !== "character") throw new ToolError("NOT_FOUND", `Character "${id}" not found`, "Add it first with add_character, or check the id spelling (ids are case-sensitive).");
  return found.node as CharacterNodeT;
}
export function characterRootAt(scene: SceneDocument, charId: string, t: number): { x: number; y: number } {
  try {
    const fs = renderFrame(scene, Math.max(0, t));
    const n = fs.nodes.find((x) => x.id === charId);
    if (n?.character) {
      // Generators take `start` as the GROUND point under the character, not the
      // (bobbing) root origin: estimate ground from the lower foot ankle.
      const footL = n.character.bones[n.character.roles["foot_L"] ?? "foot_L"];
      const footR = n.character.bones[n.character.roles["foot_R"] ?? "foot_R"];
      const groundY = Math.max(footL?.origin.y ?? n.character.root.y, footR?.origin.y ?? n.character.root.y);
      return { x: n.character.root.x, y: groundY };
    }
    if (n) return { x: n.decomposed.x, y: n.decomposed.y };
  } catch { /* fall through */ }
  const node = characterNode(scene, charId);
  return { x: node.transform?.x ?? 0, y: node.transform?.y ?? 0 };
}
function shiftTracks(tracks: Track[], dt: number, loop = false): Track[] {
  return tracks.map((tr) => ({
    ...tr,
    loop: loop ? "loop" : tr.loop,
    keys: (tr.keys as Array<{ t: number; v: unknown; ease?: unknown; hold?: boolean }>).map((k) => ({ ...k, t: k.t + dt })),
  } as unknown as Track));
}
function endOfCharacter(scene: SceneDocument, charId: string): number {
  let end = 0;
  for (const tr of scene.tracks) if (tr.target.startsWith(`${charId}.`)) for (const k of tr.keys as Array<{ t: number }>) end = Math.max(end, k.t);
  return end;
}
export const LOCOMOTION_KINDS: LocomotionKind[] = ["walk", "run", "sneak", "hop"];
const LOCOMOTION_ALIASES: Record<string, LocomotionKind> = { walk: "walk", walking: "walk", run: "run", running: "run", sneak: "sneak", sneaking: "sneak", hop: "hop", hopping: "hop" };
export const BUILTIN_ACTIONS = [
  "walk", "run", "sneak", "hop", "idle", "wave", "point", "shrug", "nod", "headShake", "jump", "fall",
  "sit", "stand", "pickUp", "throw", "clap", "dance", "surprisePop", "fearShake", "turnInPlace",
];
export interface AddActionInput {
  character: string; action: string; at?: number | string;
  params?: {
    intensity?: number; speed?: number; style?: MotionStyle; seed?: number | string;
    duration?: number; distance?: number; direction?: 1 | -1; strideLength?: number;
    height?: number; loop?: boolean; exaggeration?: number; to?: { x: number; y: number };
    targetDirection?: 1 | -1;
  };
}
export function addActionInternal(project: ProjectState, input: AddActionInput): { action: string; at: number; duration: number; tracksAdded: number } {
  const scene = project.scene;
  const charNode = characterNode(scene, input.character);
  const at = input.at !== undefined ? resolveTime(scene, input.at) : endOfCharacter(scene, input.character);
  const start = characterRootAt(scene, input.character, at);
  const rig: Rig = createRig(charNode.character);
  const p = input.params ?? {};
  const genOpts: GenOptions = { intensity: p.intensity, speed: p.speed, style: p.style, seed: p.seed ?? 1, fps: scene.settings.fps };
  const height = charNode.character.height;
  let out: MotionOutput;
  const skill = getActionSkill(input.action);
  if (skill) {
    out = skill(input.character, rig, { ...genOpts, start, ...(p as unknown as Record<string, unknown>) });
  } else if (LOCOMOTION_ALIASES[input.action]) {
    const kind = LOCOMOTION_ALIASES[input.action]!;
    const presetSpeedF = kind === "run" ? 2.1 : kind === "sneak" ? 0.5 : kind === "hop" ? 1.25 : 0.85;
    const speedMult = p.speed !== undefined && p.speed <= 5 ? p.speed : 1;
    const speedPx = p.speed !== undefined && p.speed > 5 ? p.speed : height * presetSpeedF * speedMult;
    out = locomotion(input.character, rig, {
      kind, distance: p.distance ?? height * 2.2, direction: p.direction ?? 1,
      start, speed: speedPx, strideLength: p.strideLength,
      intensity: genOpts.intensity, style: genOpts.style, seed: genOpts.seed, fps: genOpts.fps,
    });
  } else if (input.action === "idle" || input.action === "breathe" || input.action === "breathing") {
    out = idleLife(input.character, rig, { duration: p.duration ?? 3, start, seed: p.seed ?? 7, intensity: genOpts.intensity, fps: genOpts.fps });
  } else if (input.action === "moveTo" || input.action === "move_to") {
    const to = p.to ?? { x: start.x + height * 2, y: start.y };
    out = moveTo(input.character, rig, { from: start, to, kind: "walk", speed: p.speed, intensity: genOpts.intensity, style: genOpts.style, seed: genOpts.seed, fps: genOpts.fps });
  } else {
    try {
      const actionOpts = { start, intensity: genOpts.intensity, speed: genOpts.speed, style: genOpts.style, seed: genOpts.seed, fps: genOpts.fps, duration: p.duration, height: p.height, direction: p.direction, targetDirection: p.targetDirection };
      out = generateAction(input.action, input.character, rig, actionOpts);
    } catch (e) {
      throw new ToolError("UNKNOWN_ACTION", e instanceof Error ? e.message : String(e), `Available actions: ${[...BUILTIN_ACTIONS, ...LOCOMOTION_KINDS].join(", ")} (plus skills from list_capabilities).`);
    }
  }
  if (p.exaggeration !== undefined) out = applyPrinciples(out, { exaggeration: p.exaggeration, fps: scene.settings.fps });
  const shifted = shiftTracks(out.tracks, at, p.loop ?? false);
  snapshot(project);
  scene.tracks.push(...(shifted as unknown as SceneDocument["tracks"]));
  project.actionsMeta.push({ character: input.character, action: input.action, at, duration: out.duration });
  scene.duration = Math.max(scene.duration, at + out.duration);
  return { action: input.action, at, duration: out.duration, tracksAdded: shifted.length };
}
export function emotionTracks(charId: string, start: number, end: number, emotion: string): Track[] {
  const dur = Math.max(0.1, end - start);
  const brow = (v: number) => [scalarTrack(`${charId}.brow`, [{ t: start, v: 0.3 }, { t: start + Math.min(0.2, dur * 0.3), v }, { t: end, v }]) as unknown as Track];
  switch (emotion.toLowerCase()) {
    case "happy": case "joy": case "excited": return [...brow(0.85)];
    case "surprised": case "surprise": case "shocked": return [
      ...brow(1),
      scalarTrack(`${charId}.jaw`, [{ t: start, v: 0.5 }, { t: end, v: 0.1 }]) as unknown as Track,
    ];
    case "angry": case "annoyed": return [...brow(0), scalarTrack(`${charId}.head.rot`, [{ t: start, v: 0 }, { t: start + 0.15, v: 0.12 }, { t: end, v: 0.03 }]) as unknown as Track];
    case "sad": case "worried": return [...brow(0.65), scalarTrack(`${charId}.head.rot`, [{ t: start, v: 0 }, { t: end, v: 0.18 }]) as unknown as Track];
    case "fear": case "scared": return [...brow(1), scalarTrack(`${charId}.blink`, [{ t: start, v: 0 }, { t: start + 0.1, v: 0.8 }, { t: start + 0.2, v: 0 }]) as unknown as Track];
    case "neutral": case "calm": return [...brow(0.35)];
    default: return [];
  }
}
export interface AddDialogueInput { character: string; text?: string; audio?: string; emotion?: string; at?: number | string; offset?: number; voice?: string; engine?: "auto" | "kokoro" | "formant" | "local-command" | "http" | "elevenlabs"; lang?: string; speed?: number }
export async function addDialogueInternal(project: ProjectState, input: AddDialogueInput): Promise<{ id: string; character: string; start: number; end: number; duration: number; audio: string; engine: string; voice: string | null; lang: string | null; fallbackReason?: string }> {
  const scene = project.scene;
  const charNode = characterNode(scene, input.character);
  if (!input.text && !input.audio) throw new ToolError("VALIDATION", "add_dialogue needs text or audio", "Pass {character, text, emotion?} — speech is synthesized locally (Kokoro when installed, formant synth fallback incl. Bangla) — or {character, audio: 'path/to.wav'} to lip-sync a real recording.");
  let at: number;
  if (input.at !== undefined) at = resolveTime(scene, input.at);
  else at = sceneEnd(scene); // append after everything currently on the timeline
  at += input.offset ?? 0;
  let audio!: Awaited<ReturnType<typeof decodeAudioFile>>; // assigned in every branch below
  let relAudioPath = "";
  let engineUsed = "file";
  let voiceUsedOut: string | null = null;
  let langUsedOut: string | null = input.lang ?? null;
  let fallbackReasonOut: string | undefined;
  const seqId = `dlg${scene.dialogue.length + 1}`;
  if (input.audio) {
    const abs = resolve(project.workDir, input.audio);
    try { audio = await decodeAudioFile(abs); }
    catch (e) { throw new ToolError("AUDIO_LOAD_FAILED", `Could not load audio "${input.audio}": ${e instanceof Error ? e.message : String(e)}`, "Provide a WAV file, or an mp3/ogg/m4a (ffmpeg fallback). Set the project workDir so relative paths resolve."); }
    relAudioPath = relative(project.workDir, abs) || input.audio;
  } else {
    const text = input.text!;
    const dir = join(project.workDir, ".animatic-audio");
    await mkdir(dir, { recursive: true });
    // Voice engine selection: explicit `engine` > ANIMATIC_VOICE env > auto.
    // Auto uses Kokoro when installed for a supported language, else the
    // formant synth (which covers Bangla; Kokoro v1.0 has no bn voice).
    const envVoice = process.env["ANIMATIC_VOICE"];
    const engineReq = input.engine ?? (envVoice && (envVoice === "auto" || (VOICE_ADAPTER_NAMES as readonly string[]).includes(envVoice)) ? envVoice : "auto");
    let engine = "formant";
    let voiceUsed: string | null = null;
    let langUsed: string | null = null;
    let fallbackReason: string | undefined;
    if (engineReq === "local-command" || engineReq === "http" || engineReq === "elevenlabs") {
      // Registered voice adapters (P5): explicit selection only — never auto.
      const info = listVoiceAdapters().find((a) => a.name === engineReq);
      const adapter = getVoiceAdapter(engineReq, { voice: input.voice });
      if (!adapter || !info?.available) {
        throw new ToolError("VOICE_ADAPTER_UNAVAILABLE", `Voice adapter "${engineReq}" is not available: ${info?.detail ?? "not configured."}`, "Run list_voices to see adapter status, set the documented env vars, or use engine:\"auto\"/\"formant\".");
      }
      const speed = Math.max(0.5, Math.min(2, input.speed ?? 1));
      voiceUsed = input.voice ?? null;
      langUsed = input.lang ?? null;
      const cacheName = `${engineReq}-${kokoroCacheKey(text, `${engineReq}:${voiceUsed ?? ""}`, langUsed ?? "auto", speed)}.wav`;
      const cachePath = join(dir, cacheName);
      try {
        if (existsSync(cachePath)) {
          audio = await decodeAudioFile(cachePath);
        } else {
          const result = await adapter.synthesize(text, input.voice);
          audio = result.audio;
          await writeFile(cachePath, encodeWav(audio));
        }
        relAudioPath = relative(project.workDir, cachePath) || cacheName;
        engine = engineReq;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        throw new ToolError("VOICE_ADAPTER_FAILED", `Voice adapter "${engineReq}" failed: ${message}`, "Check the adapter configuration (see list_voices), or retry with engine:\"formant\".");
      }
    } else if (engineReq !== "formant") {
      const detected = detectKokoroLang(text, input.lang);
      if (!detected.ok) {
        if (engineReq === "kokoro") {
          throw new ToolError("KOKORO_UNSUPPORTED_LANG", detected.reason, "Omit engine (auto) to fall back to the formant synth, or pass a supported lang (en-us, en-gb, hi, es, fr, it, ja, pt, zh).");
        }
        fallbackReason = detected.reason;
      } else {
        const avail = kokoroAvailable();
        if (!avail.available) {
          if (engineReq === "kokoro") {
            throw new ToolError("KOKORO_UNAVAILABLE", avail.reason ?? "Kokoro engine is not available.", "Install kokoro-onnx (see AGENTS.md \"Voice (Kokoro)\"), set ANIMATIC_KOKORO_PYTHON/_MODEL/_VOICES, or omit engine to use the formant synth.");
          }
          fallbackReason = avail.reason;
        } else {
          const speed = Math.max(0.5, Math.min(2, input.speed ?? 1));
          voiceUsed = input.voice ?? process.env["ANIMATIC_KOKORO_VOICE"] ?? defaultKokoroVoice(detected.lang);
          const cacheName = `kokoro-${kokoroCacheKey(text, voiceUsed, detected.lang, speed)}.wav`;
          const cachePath = join(dir, cacheName);
          try {
            if (existsSync(cachePath)) {
              audio = await decodeAudioFile(cachePath);
            } else {
              const adapter = createKokoroAdapter({ voice: voiceUsed, lang: detected.lang, speed });
              const result = await adapter.synthesize(text);
              audio = result.audio;
              await writeFile(cachePath, encodeWav(audio));
            }
            relAudioPath = relative(project.workDir, cachePath) || cacheName;
            engine = "kokoro";
            langUsed = detected.lang;
          } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            throw new ToolError("KOKORO_FAILED", `Kokoro synthesis failed for voice "${voiceUsed}" (${detected.lang}): ${message}`, "Check the Kokoro install (ANIMATIC_KOKORO_* env, see AGENTS.md), or retry with engine:\"formant\".");
          }
        }
      }
    }
    if (engine === "formant") {
      const synth = formantSynthesize(text, { seed: hashSeed(`${input.character}:${text}`) });
      audio = synth.audio;
      const fileName = `${seqId}-${input.character.replace(/[^A-Za-z0-9_-]/g, "_")}.wav`;
      await writeFile(join(dir, fileName), encodeWav(audio));
      relAudioPath = relative(project.workDir, join(dir, fileName));
      langUsed = input.lang ?? null;
      voiceUsed = null;
    }
    engineUsed = engine;
    voiceUsedOut = voiceUsed;
    langUsedOut = langUsed;
    fallbackReasonOut = fallbackReason;
  }
  const result = await lipSyncFromAudio(audio, input.text, input.character, {
    fps: scene.settings.fps, speakerOffset: at, visemeSet: charNode.character.mouthSet, performance: true,
  });
  snapshot(project);
  if (input.emotion) scene.tracks.push(...(emotionTracks(input.character, at, at + audio.duration, input.emotion) as unknown as SceneDocument["tracks"]));
  scene.tracks.push(...(result.tracks as unknown as SceneDocument["tracks"]));
  const end = at + audio.duration;
  scene.dialogue.push({ id: seqId, character: input.character, ...(input.text ? { text: input.text } : {}), audio: relAudioPath, start: at, end, ...(input.emotion ? { emotion: input.emotion } : {}) });
  scene.audioTracks.push({ id: `audio-${seqId}`, src: relAudioPath, start: at });
  // Lip-sync tracks are frame-quantized and may extend slightly past the audio
  // end (notably at low fps); keep scene duration covering every track key.
  let trackEnd = end;
  for (const tr of result.tracks as unknown as SceneDocument["tracks"]) for (const k of tr.keys as Array<{ t: number }>) trackEnd = Math.max(trackEnd, k.t);
  scene.duration = Math.max(scene.duration, trackEnd);
  return {
    id: seqId, character: input.character, start: at, end, duration: audio.duration, audio: relAudioPath,
    engine: engineUsed, voice: voiceUsedOut, lang: langUsedOut,
    ...(fallbackReasonOut ? { fallbackReason: fallbackReasonOut } : {}),
  };
}
export function buildCharacterDef(kind: string, opts: Record<string, unknown>): ReturnType<typeof buildCharacter> {
  const skill = getCharacterSkill(kind);
  if (skill) return skill(opts);
  const valid = ["stickman", "blob", "humanoid"];
  if (!valid.includes(kind)) throw new ToolError("UNKNOWN_CHARACTER", `Unknown character kind "${kind}"`, `Built-in kinds: ${valid.join(", ")}. Register a character skill with registerSkill().`);
  return buildCharacter(kind as "stickman" | "blob" | "humanoid", opts as never);
}
export function makePropNode(input: { id: string; kind: string; x?: number; y?: number; scale?: number; color?: string }): ReturnType<typeof makeProp> {
  const valid = ["ball", "box", "pointer", "microphone", "chair", "table", "lamp", "heart", "star", "arrow", "coin", "tree"];
  if (!valid.includes(input.kind)) throw new ToolError("UNKNOWN_PROP", `Unknown prop "${input.kind}"`, `Available props: ${valid.join(", ")}`);
  return makeProp(input.kind as never, { id: input.id, x: input.x, y: input.y, scale: input.scale, color: input.color });
}
export { sceneEnd };
export const _dt = discreteTrack;
