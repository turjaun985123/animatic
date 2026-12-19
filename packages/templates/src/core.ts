/**
 * Template core: typed slots, slot validation, dialogue sequencing with
 * formant-synth voices + lip tracks, burned-in captions, and character
 * construction from slot specs. Builders in builders1/2 compose these.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SceneBuilder, hashSeed, discreteTrack, scalarTrack, type SceneDocument, type Track } from "@animatic/core";
import { buildHumanoid, buildStickman, buildBlob, createRig } from "@animatic/rig";
import { buildBangladeshiCharacter, type BangladeshiCharacterId } from "@animatic/assets";
import { formantSynthesize, TranscriptAligner, coarticulate, encodeWav } from "@animatic/lipsync";

export type SlotType = "text" | "character" | "asset" | "color" | "voice" | "duration" | "list";
export interface SlotDef { name: string; type: SlotType; required?: boolean; default?: unknown; description?: string }
export interface CharacterSlotValue { id: string; preset?: BangladeshiCharacterId; kind?: "humanoid" | "stickman" | "blob"; height?: number; pitch?: number; colors?: Record<string, string>; x?: number; y?: number }
export interface TemplateContext { seed?: number | string; audioDir?: string; lang?: string; fps?: number }
export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  fps: number;
  slots: SlotDef[];
  sampleData: Record<string, unknown>;
  build(data: Record<string, unknown>, ctx: TemplateContext): Promise<{ scene: SceneDocument; adjustments: string[] }>;
}
export type TemplateData = Record<string, unknown>;

export function validateSlotData(template: TemplateDef, data: TemplateData): { errors: string[]; values: TemplateData } {
  const errors: string[] = [];
  const values: TemplateData = { ...data };
  for (const slot of template.slots) {
    if (values[slot.name] === undefined) {
      if (slot.default !== undefined) values[slot.name] = slot.default;
      else if (slot.required) errors.push(`missing required slot "${slot.name}" (${slot.type})`);
      continue;
    }
    const v = values[slot.name];
    if (slot.type === "text" && typeof v !== "string") errors.push(`slot "${slot.name}" must be text`);
    else if (slot.type === "color" && (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v))) errors.push(`slot "${slot.name}" must be a #RRGGBB color`);
    else if (slot.type === "duration" && (typeof v !== "number" || !(v > 0))) errors.push(`slot "${slot.name}" must be a positive duration`);
    else if (slot.type === "list" && !Array.isArray(v)) errors.push(`slot "${slot.name}" must be a list`);
    else if (slot.type === "character" && (typeof v !== "object" || v === null || !(v as CharacterSlotValue).id)) errors.push(`slot "${slot.name}" must be a character spec {id, ...}`);
    else if (slot.type === "voice" && typeof v !== "string") errors.push(`slot "${slot.name}" must be a voice preset name`);
  }
  return { errors, values };
}

export interface VoicePreset { name: string; pitch: number }
export const VOICE_PRESETS: VoicePreset[] = [
  { name: "narrator", pitch: 118 },
  { name: "deep", pitch: 88 },
  { name: "bright", pitch: 165 },
  { name: "elderly", pitch: 132 },
  { name: "childlike", pitch: 210 },
];
export function voicePitch(name: unknown): number {
  const hit = VOICE_PRESETS.find((v) => v.name === String(name ?? "narrator"));
  return hit?.pitch ?? 118;
}

export function characterDefOf(spec: CharacterSlotValue): import("@animatic/core").CharacterDef {
  if (spec.preset) return buildBangladeshiCharacter(spec.preset, { height: spec.height, colors: spec.colors });
  const kind = spec.kind ?? "humanoid";
  const height = spec.height ?? 300;
  return kind === "stickman" ? buildStickman({ height, colors: spec.colors }) : kind === "blob" ? buildBlob({ height, colors: spec.colors }) : buildHumanoid({ height, colors: spec.colors });
}
export function makeCharacterDef(spec: CharacterSlotValue): SceneDocument["nodes"][number] {
  return { id: spec.id, type: "character", character: characterDefOf(spec), transform: { x: spec.x ?? 0, y: spec.y ?? 0, rot: 0 } } as never;
}
export function characterRig(spec: CharacterSlotValue) {
  return createRig(characterDefOf(spec));
}

/** Sequential dialogue sequencer with synth voices + lip tracks + optional wav files. */
export class DialogueSeq {
  readonly lines: SceneDocument["dialogue"] = [];
  readonly tracks: Track[] = [];
  cursor = 0.8;
  private counter = 0;
  constructor(private readonly ctx: TemplateContext) {}
  async speak(charId: string, text: string, pitch: number, seedKey: string): Promise<number> {
    const fps = this.ctx.fps ?? 30;
    const synth = formantSynthesize(text, { seed: hashSeed(`${seedKey}:${text}`), basePitch: pitch, lang: this.ctx.lang });
    const start = this.cursor;
    const end = start + synth.audio.duration;
    let audioPath: string | undefined;
    if (this.ctx.audioDir) {
      await mkdir(this.ctx.audioDir, { recursive: true });
      audioPath = join(this.ctx.audioDir, `dlg-${this.counter}-${charId}.wav`);
      await writeFile(audioPath, encodeWav(synth.audio));
    }
    const alignment = new TranscriptAligner({ lang: this.ctx.lang }).align(synth.audio, text);
    const mouth = coarticulate(alignment, { fps });
    this.tracks.push(discreteTrack(`${charId}.mouth`, mouth.segments.map((s) => ({ t: s.start + start, v: s.viseme })) as never) as never);
    const jawKeys = mouth.continuous.times.filter((_, i) => i % 2 === 0).map((t, i) => ({ t: t + start, v: mouth.continuous.jaw[i * 2] ?? 0 }));
    if (jawKeys.length) this.tracks.push(scalarTrack(`${charId}.jaw`, jawKeys) as never);
    this.lines.push({ id: `d${this.counter}`, character: charId, text, start, end, ...(audioPath ? { audio: audioPath } : {}) });
    this.counter++;
    this.cursor = end + 0.3;
    return synth.audio.duration;
  }
  get endTime(): number { return this.cursor; }
}

export function chunkCaption(text: string, maxChars = 34): [string, string] {
  const words = text.split(/\s+/).filter(Boolean);
  const line1: string[] = [];
  const line2: string[] = [];
  let target = line1;
  for (const w of words) {
    const joined = [...target, w].join(" ");
    if (joined.length > maxChars && target === line1 && line1.length) target = line2;
    target.push(w);
  }
  const fit = (s: string) => s.length > maxChars * 2 ? `${s.slice(0, maxChars * 2 - 1)}…` : s;
  return [fit(line1.join(" ")), fit(line2.join(" "))];
}
/** Burned-in two-row screen-space captions driven by discrete text tracks. */
export function addBurnedCaptions(builder: ReturnType<typeof SceneBuilder.create>, sceneWidth: number, sceneHeight: number, lines: SceneDocument["dialogue"], fontSize = 38): Track[] {
  const y1 = sceneHeight - Math.round(sceneHeight * 0.055);
  const y2 = sceneHeight - Math.round(sceneHeight * 0.028);
  builder.text("caption1", "", { x: sceneWidth / 2, y: y1 }, { fontSize, fill: "#ffffff", align: "center" });
  builder.text("caption2", "", { x: sceneWidth / 2, y: y2 }, { fontSize, fill: "#ffffff", align: "center" });
  const c1: Array<{ t: number; v: string }> = [];
  const c2: Array<{ t: number; v: string }> = [];
  for (const line of lines) {
    const [a, b] = chunkCaption(line.text ?? "");
    const start = line.start ?? 0;
    const end = line.end ?? start;
    c1.push({ t: start, v: a ?? "" }, { t: end, v: "" });
    c2.push({ t: start, v: b ?? "" }, { t: end, v: "" });
  }
  return [discreteTrack("caption1.text", c1) as never, discreteTrack("caption2.text", c2) as never];
}
export function shiftTracks(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as never));
}
export function isBanglaText(text: string): boolean { return /[\u0980-\u09FF]/.test(text); }
