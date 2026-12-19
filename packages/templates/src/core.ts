/**
 * Template core: typed slots, slot validation, dialogue sequencing with
 * formant-synth voices + lip tracks, burned-in captions, and character
 * construction from slot specs. Builders in builders1/2 compose these.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SceneBuilder, hashSeed, discreteTrack, scalarTrack, type SceneDocument, type Track } from "@animatic/core";
import { buildHumanoid, buildStickman, buildBlob, createRig } from "@animatic/rig";
import { BANGLADESHI_CHARACTER_PRESETS, buildBangladeshiCharacter, type BangladeshiCharacterId } from "@animatic/assets";
import { formantSynthesize, TranscriptAligner, coarticulate, encodeWav } from "@animatic/lipsync";

export type SlotType = "text" | "character" | "asset" | "color" | "voice" | "duration" | "list";
export type ListItemKind = "string" | "dialogue" | "character";
export interface SlotDef { name: string; type: SlotType; required?: boolean; default?: unknown; description?: string; item?: ListItemKind }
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
  /** Optional cross-slot validation (runs after slot-level checks pass). */
  validate?(values: Record<string, unknown>): string[];
  build(data: Record<string, unknown>, ctx: TemplateContext): Promise<{ scene: SceneDocument; adjustments: string[] }>;
}
export type TemplateData = Record<string, unknown>;

const CHARACTER_PRESET_IDS = BANGLADESHI_CHARACTER_PRESETS.map((p) => p.id as string);
const PRESET_ID_SET = new Set(CHARACTER_PRESET_IDS);
const CHARACTER_KIND_SET = new Set(["humanoid", "stickman", "blob"]);
const CHARACTER_NUMBER_FIELDS = ["height", "pitch", "x", "y"] as const;

function validateCharacterSpec(v: unknown, label: string, errors: string[]): v is CharacterSlotValue {
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    errors.push(`${label} must be a character spec {id, ...}`);
    return false;
  }
  const spec = v as Record<string, unknown>;
  const id = spec["id"];
  if (typeof id !== "string" || !id.trim()) errors.push(`${label} needs a non-empty string "id"`);
  const preset = spec["preset"];
  if (preset !== undefined && (typeof preset !== "string" || !PRESET_ID_SET.has(preset))) {
    errors.push(`${label} has unknown preset "${String(preset)}" (available: ${CHARACTER_PRESET_IDS.join(", ")})`);
  }
  const kind = spec["kind"];
  if (kind !== undefined && (typeof kind !== "string" || !CHARACTER_KIND_SET.has(kind))) {
    errors.push(`${label} kind must be one of humanoid, stickman, blob`);
  }
  for (const key of CHARACTER_NUMBER_FIELDS) {
    const val = spec[key];
    if (val !== undefined && (typeof val !== "number" || !Number.isFinite(val))) errors.push(`${label} ${key} must be a finite number`);
  }
  const colors = spec["colors"];
  if (colors !== undefined) {
    if (!colors || typeof colors !== "object" || Array.isArray(colors) || Object.values(colors as Record<string, unknown>).some((c) => typeof c !== "string")) {
      errors.push(`${label} colors must map color names to CSS strings`);
    }
  }
  return true;
}

function validateListItem(kind: ListItemKind, raw: unknown, label: string, errors: string[]): void {
  if (kind === "string") {
    if (typeof raw !== "string") errors.push(`${label} must be a string`);
    else if (!raw.trim()) errors.push(`${label} must not be empty`);
    return;
  }
  if (kind === "dialogue") {
    if (typeof raw === "string") { if (!raw.trim()) errors.push(`${label} must not be empty`); return; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(`${label} must be a string or {who?, text}`); return; }
    const rec = raw as Record<string, unknown>;
    if (typeof rec["text"] !== "string" || !rec["text"].trim()) errors.push(`${label} needs a non-empty string "text"`);
    if (rec["who"] !== undefined && (typeof rec["who"] !== "string" || !rec["who"].trim())) errors.push(`${label} who must be a non-empty string`);
    return;
  }
  validateCharacterSpec(raw, label, errors);
}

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
    else if (slot.type === "character" && !validateCharacterSpec(v, `slot "${slot.name}"`, errors)) { /* error recorded above */ }
    else if (slot.type === "voice" && typeof v !== "string") errors.push(`slot "${slot.name}" must be a voice preset name`);
    else if (slot.type === "list") {
      if (!Array.isArray(v)) { errors.push(`slot "${slot.name}" must be a list`); continue; }
      if (!slot.item) continue;
      const seenIds = new Set<string>();
      v.forEach((raw, i) => {
        const label = `slot "${slot.name}"[${i}]`;
        validateListItem(slot.item!, raw, label, errors);
        if (slot.item === "character" && raw && typeof raw === "object" && typeof (raw as { id?: unknown }).id === "string") {
          const id = (raw as { id: string }).id;
          if (seenIds.has(id)) errors.push(`${label} repeats character id "${id}"`);
          seenIds.add(id);
        }
      });
    }
  }
  if (template.validate && errors.length === 0) errors.push(...template.validate(values));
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
