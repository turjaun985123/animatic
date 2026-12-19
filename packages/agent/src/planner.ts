import { mkdir, readFile, appendFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import type { SceneDocument } from "@animatic/core";
import { ToolExecutor, createExecutor, type ToolResult, type ToolDef } from "./tools.js";
import { summarizeIssues } from "./qa.js";
import { registerV2Tools } from "./toolsV2.js";
import { registerAudioTools } from "./audioTools.js";
import { registerPipelineTools } from "./toolsPipeline.js";

export interface PlannerContext { brief: string; capabilities: unknown; iteration: number; previousIssues?: unknown }
export interface LLMClient {
  name: string;
  complete(prompt: string, context: PlannerContext): Promise<string>;
}
export const StoryboardBeatSchema = z.object({
  type: z.enum(["dialogue", "action", "camera", "narration", "transition"]),
  character: z.string().optional(),
  text: z.string().optional(),
  action: z.string().optional(),
  duration: z.number().positive().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  emotion: z.string().optional(),
  kind: z.enum(["stickman", "blob", "humanoid"]).optional(),
  to: z.object({ x: z.number(), y: z.number() }).optional(),
  camera: z.object({ x: z.number().optional(), y: z.number().optional(), zoom: z.number().optional() }).optional(),
  transition: z.string().optional(),
});
export const StoryboardSchema = z.object({
  title: z.string().default("scene"),
  aspect: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: z.number().positive().optional(),
  background: z.string().optional(),
  backgroundKind: z.string().optional(),
  characters: z.array(z.object({ id: z.string(), kind: z.string().optional(), x: z.number().optional(), y: z.number().optional(), height: z.number().optional(), colors: z.record(z.string(), z.string()).optional() })).default([]),
  beats: z.array(StoryboardBeatSchema).default([]),
});
export type Storyboard = z.infer<typeof StoryboardSchema>;
/** Deterministic local planner (no LLM): parses brief conventions into a storyboard. */
export class HeuristicLLMClient implements LLMClient {
  name = "heuristic";
  async complete(prompt: string, context: PlannerContext): Promise<string> {
    void prompt;
    return JSON.stringify(storyboardFromBrief(context.brief));
  }
}
export function storyboardFromBrief(brief: string): Storyboard {
  const characters = new Map<string, { id: string; kind: string }>();
  const beats: Storyboard["beats"] = [];
  const lines = brief.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const kinds = ["stickman", "humanoid", "blob"];
  let charIdx = 0;
  const ensureChar = (name: string) => {
    const id = name.toLowerCase().replace(/[^a-z0-9_]/g, "_") || `char${charIdx}`;
    if (!characters.has(id)) { characters.set(id, { id, kind: kinds[charIdx % kinds.length]! }); charIdx++; }
    return id;
  };
  const sayRe = /^([A-Z][A-Za-z ]{0,24}?)\s*(?:says|said|exclaims|whispers|shouts|asks|replies)\s*[:-]?\s*["“](.+?)["”]\s*$/;
  const colonRe = /^([A-Z][A-Za-z ]{0,24}?):\s*(.+)$/;
  const walkInRe = /([A-Z][a-z]+) walks? (?:in|into|on screen|across)/i;
  const waveRe = /([A-Z][a-z]+) waves?/i;
  for (const line of lines) {
    if (line.startsWith("#") || line.startsWith("Title:") || line.startsWith("Aspect:") || line.startsWith("Setting:")) continue;
    const say = line.match(sayRe);
    const colon = !say ? line.match(colonRe) : null;
    if (say) {
      const char = ensureChar(say[1]!.trim());
      beats.push({ type: "dialogue", character: char, text: say[2]!.trim() });
      continue;
    }
    if (colon && colon[2]!.length > 1 && colon[2]!.length < 220 && !/^(duration|note)/i.test(colon[1]!)) {
      const char = ensureChar(colon[1]!.trim());
      beats.push({ type: "dialogue", character: char, text: colon[2]!.trim() });
      continue;
    }
    const walkIn = line.match(walkInRe);
    if (walkIn) {
      const char = ensureChar(walkIn[1]!);
      beats.push({ type: "action", character: char, action: "walk", params: { distance: 200, direction: 1 } });
      continue;
    }
    const wave = line.match(waveRe);
    if (wave) {
      const char = ensureChar(wave[1]!);
      beats.push({ type: "action", character: char, action: "wave" });
      continue;
    }
    if (/^"(.+)"$/.test(line)) {
      const text = line.replace(/^"|"$/g, "");
      const char = ensureChar(charIdx === 0 ? "Narrator" : [...characters.keys()][0]!);
      beats.push({ type: "dialogue", character: char, text });
      continue;
    }
    // narration sentence -> first named/known character speaks briefly, or a walk beat
    const sentences = line.split(/(?<=[.!?])\s+/).filter(Boolean);
    for (const sentence of sentences) {
      // Narration is voiced by the first established character (never invent
      // character names from capitalized words in descriptive prose).
      const char = characters.size ? [...characters.keys()][0]! : ensureChar("Narrator");
      beats.push({ type: "dialogue", character: char, text: sentence.trim() });
    }
  }
  if (!characters.size) ensureChar("Hero");
  if (!beats.length) beats.push({ type: "action", character: [...characters.keys()][0]!, action: "wave" });
  const aspectMatch = brief.match(/(\d+:\d+)\s*(?:aspect|vertical|shorts)?/i);
  const isShort = /short|9:16|vertical/i.test(brief);
  return {
    title: "scene",
    aspect: isShort ? "9:16" : aspectMatch?.[1],
    characters: [...characters.values()].map((c, i) => ({ id: c.id, kind: c.kind, x: 220 + i * 340 })),
    beats,
  };
}
/** Mock LLM replaying recorded responses / a run.jsonl (deterministic tests + E2E). */
export class MockLLMClient implements LLMClient {
  name = "mock-replay";
  private queue: string[];
  constructor(responses: string[] | { runLog?: string }) {
    if (Array.isArray(responses)) this.queue = [...responses];
    else {
      this.queue = [];
      if (responses.runLog) {
        for (const line of responses.runLog.split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            const entry = JSON.parse(line) as { step?: string; result?: unknown; storyboard?: unknown };
            if (entry.step === "llm" && entry.result) this.queue.push(String(entry.result));
            else if (entry.step === "storyboard" && entry.storyboard) this.queue.push(JSON.stringify(entry.storyboard));
          } catch { /* skip */ }
        }
      }
    }
  }
  static fromStoryboard(storyboard: Storyboard): MockLLMClient { return new MockLLMClient([JSON.stringify(storyboard)]); }
  static async fromRunLogFile(path: string): Promise<MockLLMClient> {
    return new MockLLMClient({ runLog: await readFile(path, "utf8") });
  }
  async complete(_prompt: string, _ctx: PlannerContext): Promise<string> {
    const next = this.queue.shift();
    if (next === undefined) throw new Error("MockLLMClient exhausted: no recorded responses left. Record a run.jsonl first or supply more responses.");
    return next;
  }
}
export interface PlannerRunOptions {
  width?: number; height?: number; fps?: number; aspect?: string;
  workDir?: string; maxIterations?: number; renderFinal?: boolean; outputPath?: string;
  logPath?: string;
  budgets?: { maxToolCalls?: number; maxWallMs?: number; maxRenderSec?: number };
}
export class BudgetExceededError extends Error {
  constructor(message: string) { super(message); this.name = "BudgetExceededError"; }
}
export interface PlannerRunResult {
  scene: SceneDocument; storyboard: Storyboard; log: Array<Record<string, unknown>>;
  lint: { issues: unknown[]; summary: ReturnType<typeof summarizeIssues> };
  iterations: number; outputPath?: string; contactSheetPath?: string;
  budgetExceeded?: string; toolCalls?: number;
}
export class PlannerLoop {
  private toolCallCount = 0;
  private startedAt = 0;
  private budgets: PlannerRunOptions["budgets"];
  constructor(private readonly llm: LLMClient, private readonly executor: ToolExecutor) {}
  private async callTool(name: string, input: unknown): Promise<Awaited<ReturnType<ToolExecutor["execute"]>>> {
    this.toolCallCount++;
    if (this.budgets?.maxToolCalls !== undefined && this.toolCallCount > this.budgets.maxToolCalls) {
      throw new BudgetExceededError(`Tool-call budget exceeded (${this.budgets.maxToolCalls}) at tool "${name}"`);
    }
    if (this.budgets?.maxWallMs !== undefined && this.startedAt > 0 && Date.now() - this.startedAt > this.budgets.maxWallMs) {
      throw new BudgetExceededError(`Wall-time budget exceeded (${this.budgets.maxWallMs}ms) at tool "${name}"`);
    }
    return this.executor.execute(name, input);
  }
  static withHeuristic(workDir?: string): PlannerLoop { return new PlannerLoop(new HeuristicLLMClient(), registerPipelineTools(registerAudioTools(registerV2Tools(createExecutor(workDir))))); }
  async run(brief: string, opts: PlannerRunOptions = {}): Promise<PlannerRunResult> {
    const exec = this.executor;
    this.budgets = opts.budgets;
    this.toolCallCount = 0;
    this.startedAt = Date.now();
    const log: Array<Record<string, unknown>> = [];
    const logPath = opts.logPath ? resolve(opts.logPath) : opts.workDir ? join(resolve(opts.workDir), "run.jsonl") : undefined;
    const record = async (entry: Record<string, unknown>) => {
      const stamped = { at: Date.now(), ...entry };
      log.push(stamped);
      if (logPath) { await mkdir(dirname(logPath), { recursive: true }); await appendFile(logPath, JSON.stringify(stamped) + "\n"); }
    };
    await record({ step: "brief", brief });
    const capsRes = await this.callTool("list_capabilities", {});
    const capabilities = capsRes.ok ? capsRes.result : {};
    await record({ step: "capabilities", result: capsRes.ok ? { tools: (capabilities as { tools?: unknown[] }).tools?.length } : capsRes });
    const maxIter = Math.max(1, opts.maxIterations ?? 3);
    let storyboard: Storyboard | null = null;
    let lintIssues: unknown[] = [];
    let contactSheetPath: string | undefined;
    let budgetExceeded: string | undefined;
    try {
    for (let iter = 0; iter < maxIter; iter++) {
      const prompt = buildPlannerPrompt(brief, capabilities, iter, lintIssues);
      const response = await this.llm.complete(prompt, { brief, capabilities, iteration: iter, previousIssues: lintIssues });
      await record({ step: "llm", iteration: iter, result: response });
      let parsed: Storyboard;
      try { parsed = StoryboardSchema.parse(JSON.parse(extractJson(response))); }
      catch (e) {
        // one repair attempt with the same client (mock queues may contain a fixed second response)
        const repair = await this.llm.complete(`Your previous reply was not valid storyboard JSON (${e instanceof Error ? e.message : String(e)}). Reply with ONLY a JSON object matching the storyboard schema.`, { brief, capabilities, iteration: iter, previousIssues: lintIssues });
        await record({ step: "llm-repair", iteration: iter, result: repair });
        parsed = StoryboardSchema.parse(JSON.parse(extractJson(repair)));
      }
      storyboard = parsed;
      await record({ step: "storyboard", iteration: iter, storyboard: parsed });
      await this.buildFromStoryboard(parsed, opts, record);
      const lintRes = await this.callTool("lint_scene", {});
      lintIssues = lintRes.ok ? (lintRes.result as { issues: unknown[] }).issues : [];
      await record({ step: "lint", iteration: iter, issues: lintIssues });
      // self-critique via text perception
      const sceneNow = exec.project.scene;
      const dur = Math.max(0.1, sceneNow.duration);
      const sheetTimes = [0, dur * 0.33, dur * 0.66, Math.max(0, dur - 0.1)];
      const sheetRes = await this.callTool("contact_sheet", { times: sheetTimes, path: join("preview", "contact-sheet.png"), cellWidth: 320 });
      if (sheetRes.ok) {
        contactSheetPath = (sheetRes.result as { path: string }).path;
        await record({ step: "contact-sheet", iteration: iter, path: contactSheetPath });
      }
      for (const t of sheetTimes.slice(0, 2)) {
        const desc = await this.callTool("describe_frame", { t });
        if (desc.ok) await record({ step: "describe-frame", iteration: iter, t, text: (desc.result as { text?: string }).text });
      }
      const errors = (lintIssues as Array<{ severity: string; suggestedPatch?: unknown[]; code: string }>).filter((i) => i.severity === "error");
      if (!errors.length) break;
      // apply suggested patches for next iteration
      let appliedAny = false;
      for (const issue of errors) {
        const patch = issue.suggestedPatch as Array<Record<string, unknown>> | undefined;
        if (patch?.length) {
          const applied = await this.callTool("apply_patch", { ops: patch });
          await record({ step: "patch", iteration: iter, code: issue.code, ok: applied.ok });
          appliedAny = applied.ok || appliedAny;
        }
      }
      if (!appliedAny) break;
    }
    } catch (e) {
      if (e instanceof BudgetExceededError) {
        budgetExceeded = e.message;
        await record({ step: "budget-exceeded", message: e.message });
      } else throw e;
    }
    const finalLint = await this.callTool("lint_scene", {});
    const finalIssues = finalLint.ok ? (finalLint.result as { issues: unknown[]; summary: ReturnType<typeof summarizeIssues> }) : { issues: [], summary: summarizeIssues([]) };
    let outputPath: string | undefined;
    if (opts.renderFinal && !budgetExceeded && !(opts.budgets?.maxRenderSec !== undefined && Date.now() - this.startedAt > opts.budgets.maxRenderSec * 1000)) {
      const out = opts.outputPath ? resolve(opts.outputPath) : join(exec.project.workDir, "out.mp4");
      const ff = await this.callTool("render_final", { output: out });
      await record({ step: "render-final", ok: ff.ok, output: out });
      if (ff.ok) outputPath = out;
      else throw new Error(`Planner final render failed: ${JSON.stringify(ff)}`);
    }
    return { scene: exec.project.scene, storyboard: storyboard!, log, lint: { issues: finalIssues.issues, summary: finalIssues.summary }, iterations: maxIter, outputPath, contactSheetPath, budgetExceeded, toolCalls: this.toolCallCount };
  }
  private async buildFromStoryboard(storyboard: Storyboard, opts: PlannerRunOptions, record: (e: Record<string, unknown>) => Promise<void>): Promise<void> {
    const exec = this.executor;
    const width = opts.width ?? storyboard.width ?? (storyboard.aspect === "9:16" ? 1080 : 1280);
    const height = opts.height ?? storyboard.height ?? (storyboard.aspect === "9:16" ? 1920 : 720);
    const fps = opts.fps ?? storyboard.fps ?? 30;
    await this.callTool("create_project", { name: storyboard.title, width, height, fps, aspect: storyboard.aspect, background: storyboard.background, workDir: opts.workDir ?? exec.project.workDir });
    const groundY = storyboard.aspect === "9:16" ? height * 0.78 : height * 0.82;
    if (storyboard.backgroundKind) await this.callTool("set_background", { kind: storyboard.backgroundKind as never });
    for (const c of storyboard.characters) {
      await this.callTool("add_character", { id: c.id, kind: c.kind ?? "stickman", x: c.x ?? 240, y: c.y ? c.y : groundY, height: c.height, colors: c.colors });
    }
    if (!storyboard.characters.length) await this.callTool("add_character", { id: "hero", kind: "stickman", x: 240, y: groundY });
    await record({ step: "build-characters", characters: storyboard.characters.map((c) => c.id) });
    let cursor = 0;
    for (const beat of storyboard.beats) {
      if (beat.type === "dialogue" && beat.character && beat.text) {
        const begins = cursor;
        const beforeChars = exec.project.scene.tracks.length;
        void beforeChars;
        const res = (await this.callTool("add_dialogue", { character: beat.character, text: beat.text, emotion: beat.emotion })) as { ok: boolean; result?: { start: number; end: number } };
        await record({ step: "tool", tool: "add_dialogue", ok: res.ok, input: { character: beat.character, text: beat.text } });
        if (res.ok && res.result) { cursor = Math.max(cursor, res.result.end); }
        void begins;
      } else if (beat.type === "action" && beat.character && beat.action) {
        const res = await this.callTool("add_action", { character: beat.character, action: beat.action, at: cursor, params: (beat.params ?? {}) as never });
        await record({ step: "tool", tool: "add_action", ok: res.ok, input: { character: beat.character, action: beat.action, at: cursor } });
        if (res.ok) cursor += ((res.result as { duration: number }).duration);
      } else if (beat.type === "camera" && beat.camera) {
        await this.callTool("set_camera", { ...beat.camera, at: cursor, duration: beat.duration ?? 1 });
        cursor += beat.duration ?? 1;
      } else if (beat.type === "transition" && beat.transition) {
        await this.callTool("add_transition", { transition: beat.transition, at: cursor, duration: beat.duration });
      } else if (beat.type === "narration" && beat.text) {
        const res = (await this.callTool("add_dialogue", { character: storyboard.characters[0]?.id ?? "hero", text: beat.text })) as { ok: boolean; result?: { end: number } };
        if (res.ok && res.result) cursor = res.result.end;
      }
      if (beat.duration && beat.type !== "action" && beat.type !== "dialogue") cursor += 0;
    }
    await record({ step: "built", duration: exec.project.scene.duration });
  }
}
export function buildPlannerPrompt(brief: string, capabilities: unknown, iteration: number, previousIssues: unknown): string {
  const toolNames = ((capabilities as { tools?: Array<{ name: string }> })?.tools ?? []).map((t) => t.name).join(", ");
  return [
    "You are planning a 2D animated scene for the Animatic engine. Reply with ONLY a JSON storyboard object:",
    '{"title":string,"aspect"?:string,"characters":[{"id":string,"kind":"stickman|humanoid|blob","x":number,"y":number}],"beats":[{"type":"dialogue|action|camera|transition","character"?:string,"text"?:string,"action"?:string,"params"?:object,"emotion"?:string,"duration"?:number}]}',
    `Available tools: ${toolNames}`,
    `Iteration: ${iteration}`,
    previousIssues && (previousIssues as unknown[]).length ? `Previous QA issues to fix: ${JSON.stringify(previousIssues).slice(0, 1200)}` : "",
    `Brief:\n${brief}`,
  ].filter(Boolean).join("\n");
}
function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("LLM reply contains no JSON object");
  return text.slice(start, end + 1);
}
export async function replayRunLog(logPath: string, _executor: ToolExecutor): Promise<Array<Record<string, unknown>>> {
  const text = await readFile(logPath, "utf8");
  const out: Array<Record<string, unknown>> = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try { entry = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
    if (entry["step"] === "llm") {
      const mock = new MockLLMClient([String(entry["result"] ?? "")]);
      const resp = await mock.complete("", { brief: "", capabilities: {}, iteration: 0 });
      out.push({ replayed: "llm", length: resp.length });
    }
  }
  return out;
}
export type { ToolResult };

/** Register the one-call brief->scene tool on an executor (used by MCP server). */
export function registerPlannerTools(executor: ToolExecutor): ToolExecutor {
  const def: ToolDef<{ brief: string; output?: string; render?: boolean; aspect?: string; mockLog?: string }, unknown> = {
    name: "build_from_brief",
    description: "One-call: text brief -> storyboard -> scene built via tools -> lint/patch loop -> optional final render. Uses the heuristic planner locally, or replays a recorded run.jsonl when mockLog is given.",
    inputSchema: z.object({
      brief: z.string().min(1),
      output: z.string().optional(),
      render: z.boolean().optional(),
      aspect: z.string().optional(),
      mockLog: z.string().optional(),
    }),
    execute: async (_project, input) => {
      const llm = input.mockLog ? await MockLLMClient.fromRunLogFile(resolve(input.mockLog)) : new HeuristicLLMClient();
      const loop = new PlannerLoop(llm, executor);
      const result = await loop.run(input.brief, {
        workDir: executor.project.workDir,
        aspect: input.aspect,
        renderFinal: !!input.render,
        outputPath: input.output ? resolve(input.output) : undefined,
        logPath: join(executor.project.workDir, "run.jsonl"),
        maxIterations: 3,
      });
      return {
        title: result.storyboard.title,
        duration: result.scene.duration,
        dialogue: result.scene.dialogue.length,
        characters: result.storyboard.characters.map((c) => c.id),
        lint: result.lint.summary,
        output: result.outputPath,
        contactSheet: result.contactSheetPath,
        log: join(executor.project.workDir, "run.jsonl"),
      };
    },
  };
  executor.tools.set(def.name, def as ToolDef);
  return executor;
}
