import { z } from "zod";
import { storyboardFromBrief, type Storyboard } from "./planner.js";
import type { ToolExecutor } from "./tools.js";

export const CreativeBibleSchema = z.object({
  title: z.string(),
  tone: z.enum(["funny", "serious", "amazing", "calm"]),
  platform: z.enum(["shorts", "youtube", "generic"]),
  aspect: z.string().optional(),
  runtimeSec: z.number().positive(),
  stylePack: z.string().default("flat"),
  characters: z.array(z.object({
    id: z.string(), name: z.string(), kind: z.enum(["stickman", "blob", "humanoid"]),
    personality: z.string().optional(), voicePitch: z.number().optional(), colors: z.record(z.string(), z.string()).optional(),
  })),
  world: z.object({ locations: z.array(z.string()).default([]), props: z.array(z.string()).default([]) }),
});
export type CreativeBible = z.infer<typeof CreativeBibleSchema>;
export const ScriptLineSchema = z.object({
  speaker: z.string(), text: z.string(), emotion: z.string().optional(),
  estDurationSec: z.number().positive(), isAction: z.boolean().default(false),
});
export const ScriptSchema = z.object({ title: z.string(), lines: z.array(ScriptLineSchema) });
export type ScriptDoc = z.infer<typeof ScriptSchema>;
export const BeatSheetSchema = z.object({
  beats: z.array(z.object({
    index: z.number(), intent: z.string(), startEst: z.number(), endEst: z.number(), summary: z.string(),
  })),
});
export type BeatSheet = z.infer<typeof BeatSheetSchema>;
export const ShotListSchema = z.object({
  shots: z.array(z.object({
    index: z.number(), start: z.number(), end: z.number(),
    kind: z.enum(["wide", "closeup", "action"]),
    framing: z.string(), cameraMove: z.string(),
    characters: z.array(z.string()), dialogueRefs: z.array(z.number()), intent: z.string(),
  })),
});
export type ShotList = z.infer<typeof ShotListSchema>;

export function bibleFromStoryboard(brief: string, sb: Storyboard): CreativeBible {
  const lower = brief.toLowerCase();
  const tone = /mystery|dark|serious|horror/.test(lower) ? "serious" : /calm|gentle|sleep/.test(lower) ? "calm" : /amazing|wow|incredible/.test(lower) ? "amazing" : "funny";
  const platform = /short|9:16|vertical/.test(lower) ? "shorts" : /youtube|16:9/.test(lower) ? "youtube" : "generic";
  const runtimeMatch = brief.match(/(\d+)\s*(?:seconds|secs|s\b)/i);
  const runtimeSec = runtimeMatch ? Math.max(5, Number(runtimeMatch[1])) : platform === "shorts" ? 60 : 30;
  const locations: string[] = [];
  if (/room|office|home|house/.test(lower)) locations.push("room");
  if (/forest|woods/.test(lower)) locations.push("outdoors");
  if (/stage|theatre|theater/.test(lower)) locations.push("stage");
  if (!locations.length) locations.push("studio");
  const props: string[] = [];
  for (const p of ["pointer", "microphone", "ball", "box", "table", "chair", "lamp", "coin", "tree", "star", "heart", "arrow"]) {
    if (lower.includes(p)) props.push(p);
  }
  const kindCycle = ["stickman", "humanoid", "blob"] as const;
  return CreativeBibleSchema.parse({
    title: sb.title || "scene",
    tone, platform, aspect: sb.aspect, runtimeSec,
    stylePack: "flat",
    characters: sb.characters.map((c, i) => ({
      id: c.id, name: c.id,
      kind: (c.kind as CreativeBible["characters"][number]["kind"]) ?? kindCycle[i % 3]!,
      personality: i === 0 ? "energetic" : "confident",
      voicePitch: i % 2 === 0 ? 120 : 95,
      colors: c.colors,
    })),
    world: { locations, props },
  });
}
export function scriptFromStoryboard(sb: Storyboard, bible: CreativeBible): ScriptDoc {
  const lines: ScriptDoc["lines"] = [];
  for (const beat of sb.beats) {
    if (beat.type === "dialogue" && beat.character && beat.text) {
      const words = beat.text.split(/\s+/).filter(Boolean).length;
      const isBn = /[\u0980-\u09FF]/.test(beat.text);
      const wps = isBn ? 2.2 : 2.7;
      lines.push({ speaker: beat.character, text: beat.text, emotion: beat.emotion, estDurationSec: Math.max(0.6, words / wps), isAction: false });
    } else if (beat.type === "action" && beat.character && beat.action) {
      lines.push({ speaker: beat.character, text: `[${beat.action}]`, estDurationSec: beat.duration ?? 1.2, isAction: true });
    }
  }
  void bible;
  return ScriptSchema.parse({ title: sb.title, lines });
}
export function beatSheetFromScript(script: ScriptDoc): BeatSheet {
  const beats: BeatSheet["beats"] = [];
  let t = 0;
  script.lines.forEach((line, i) => {
    const end = t + line.estDurationSec;
    let intent = "scene";
    if (i === 0) intent = "hook";
    else if (i === script.lines.length - 1) intent = "button";
    else if (/[!?]/.test(line.text) && line.emotion === undefined) intent = "emphasis";
    else if (t < 3) intent = "setup";
    beats.push({ index: i, intent, startEst: t, endEst: end, summary: line.text.slice(0, 60) });
    t = end;
  });
  return BeatSheetSchema.parse({ beats });
}
export function shotListFromBeats(beats: BeatSheet, script: ScriptDoc, bible: CreativeBible): ShotList {
  const shots: ShotList["shots"] = [];
  beats.beats.forEach((beat, i) => {
    const line = script.lines[beat.index];
    const isAction = line?.isAction ?? false;
    const kind = isAction ? "action" : beat.intent === "hook" ? "wide" : "closeup";
    shots.push({
      index: i, start: beat.startEst, end: beat.endEst, kind,
      framing: kind === "closeup" ? "closeup" : kind === "action" ? "wide" : "wide two-shot",
      cameraMove: beat.intent === "hook" ? "push-in" : isAction ? "pan-follow" : "static",
      characters: line ? [line.speaker] : bible.characters.map((c) => c.id),
      dialogueRefs: isAction ? [] : [beat.index],
      intent: beat.intent,
    });
  });
  return ShotListSchema.parse({ shots });
}
export interface DirectorRunResult {
  bible: CreativeBible; script: ScriptDoc; beats: BeatSheet; shots: ShotList;
  duration: number; dialogueCount: number;
}
/**
 * Hierarchical director: brief -> bible -> script -> beat sheet -> shot list
 * -> scene build (via tool calls). Each stage is a pure validated transform
 * (heuristic), so runs are deterministic and stages can be re-run/diffed.
 */
export class DirectorPipeline {
  constructor(private readonly executor: ToolExecutor) {}
  async run(brief: string, opts: { log?: (entry: Record<string, unknown>) => Promise<void> | void; renderFinal?: boolean; output?: string } = {}): Promise<DirectorRunResult> {
    const exec = this.executor;
    const log = opts.log ?? (async () => undefined);
    const sb = storyboardFromBrief(brief);
    const bible = bibleFromStoryboard(brief, sb);
    await log({ step: "bible", bible });
    const script = scriptFromStoryboard(sb, bible);
    await log({ step: "script", lines: script.lines.length });
    const beats = beatSheetFromScript(script);
    await log({ step: "beats", beats: beats.beats.length });
    const shots = shotListFromBeats(beats, script, bible);
    await log({ step: "shots", shots: shots.shots.length });
    // build
    const isVertical = bible.platform === "shorts";
    const width = isVertical ? 1080 : 1280;
    const height = isVertical ? 1920 : 720;
    const groundY = Math.round(height * 0.82);
    await exec.execute("create_project", { name: bible.title, width, height, fps: 30, aspect: bible.aspect, workDir: exec.project.workDir });
    if (bible.world.locations[0]) await exec.execute("set_background", { kind: bible.world.locations[0] as never });
    if (bible.stylePack !== "flat") await exec.execute("set_style", { background: undefined });
    for (const [i, c] of bible.characters.entries()) {
      await exec.execute("add_character", { id: c.id, kind: c.kind, x: 220 + i * 340, y: groundY, colors: c.colors });
    }
    for (const p of bible.world.props) {
      await exec.execute("add_prop", { id: `prop-${p}`, kind: p, x: width / 2, y: groundY - 60 });
    }
    let cursor = 0;
    for (const shot of shots.shots) {
      for (const ref of shot.dialogueRefs) {
        const line = script.lines[ref]!;
        const res = (await exec.execute("add_dialogue", { character: line.speaker, text: line.text, emotion: line.emotion })) as { ok: boolean; result?: { end: number } };
        await log({ step: "tool", tool: "add_dialogue", ok: res.ok, input: { character: line.speaker } });
        if (res.ok && res.result) cursor = Math.max(cursor, res.result.end);
      }
      if (shot.kind === "action") {
        const line = script.lines[shot.dialogueRefs[0] ?? shot.index];
        if (line) {
          const action = line.text.replace(/^\[|\]$/g, "");
          await exec.execute("add_action", { character: line.speaker, action, at: cursor });
          cursor += 1.2;
        }
      }
      if (shot.cameraMove === "push-in") {
        await exec.execute("set_camera", { zoom: 1.25, at: shot.start, duration: 0.8 });
      }
    }
    await log({ step: "built", duration: exec.project.scene.duration });
    if (opts.renderFinal) {
      const r = await exec.execute("render_final", { output: opts.output });
      await log({ step: "render-final", ok: r.ok });
    }
    return { bible, script, beats, shots, duration: exec.project.scene.duration, dialogueCount: exec.project.scene.dialogue.length };
  }
}
export function diffStageDocs(a: unknown, b: unknown): string[] {
  const diffs: string[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) {
      const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)]);
      for (const k of keys) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
      return;
    }
    diffs.push(`${path}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
  };
  walk(a, b, "");
  return diffs;
}
