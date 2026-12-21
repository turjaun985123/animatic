import { registerRenderTools } from "./toolsRender.js";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import {
  parseScene, applyPatch, resolveTime, sceneEnd, normalizeTransform,
  type SceneDocument, type PatchOp,
} from "@animatic/core";
import { createRig } from "@animatic/rig";
import { cameraPan, aspectFor, ASPECT_PRESETS, generateTransition, TRANSITION_NAMES } from "@animatic/motion";
import { decodeAudioFile, getVisemeSet } from "@animatic/lipsync";
import { detectGpuEncoder, renderFramePng } from "@animatic/render";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { renderFrame as coreRenderFrame } from "@animatic/core";
import { makeBackground, BACKGROUND_KINDS, CHARACTER_PRESETS, BANGLADESHI_CHARACTER_PRESETS, buildBangladeshiCharacter } from "@animatic/assets";
import {
  ToolError, cloneScene, snapshot, findNode, characterNode,
  addActionInternal, addDialogueInternal, buildCharacterDef, makePropNode,
  BUILTIN_ACTIONS, LOCOMOTION_KINDS, type ProjectState,
} from "./actions.js";
import { describeFrame, describeTimeline, allNodeIds, type ActionMeta } from "./perceive.js";
import { lintScene, summarizeIssues, type QAIssue } from "./qa.js";
import { listSkills, listSkillNames } from "./skills.js";
import {
  buildStudioLook, customizeCharacter, getStudioLook, STUDIO_LOOKS,
  OUTFITS, HAIR_STYLES, ACCESSORIES, HANDS, FACE_SHAPES, summarizeCharacterStyle,
} from "@animatic/character";

export interface ToolDef<I = unknown, O = unknown> {
  name: string; description: string;
  inputSchema: z.ZodType<I>;
  execute: (project: ProjectState, input: I) => Promise<O> | O;
}
export interface ToolResultOk<T = unknown> { ok: true; tool: string; result: T }
export interface ToolErrorOut {
  ok: false; tool: string;
  error: {
    code: string; message: string; hint: string; details?: unknown;
    what: string; why: string; fix: string;
    fixCall?: { tool: string; input: unknown };
  };
}
export type ToolResult<T = unknown> = ToolResultOk<T> | ToolErrorOut;
const Vec2In = z.object({ x: z.number(), y: z.number() });
function freshProject(workDir = process.cwd()): ProjectState {
  const scene = parseScene({
    version: 3, name: "scene", seed: 1,
    settings: { width: 1280, height: 720, fps: 30, aspect: "16:9", background: { color: "#dbeafe", gradientTo: "#fef3c7" } },
    duration: 0, nodes: [], tracks: [], clips: [], markers: [], dialogue: [], audioTracks: [], style: {},
  });
  return { scene, undoStack: [], redoStack: [], actionsMeta: [], workDir };
}
export function ensureCamera(scene: SceneDocument): void {
  const exists = (nodes: SceneDocument["nodes"]): boolean => nodes.some((n) => n.type === "camera" || (n.type === "group" && exists(n.children)));
  if (!exists(scene.nodes)) {
    scene.nodes.push({ id: "camera", type: "camera", zoom: 1, transform: { x: scene.settings.width / 2, y: scene.settings.height / 2, rot: 0 } } as never);
  }
  if (!scene.nodes.some((n) => n.type === "overlay")) {
    scene.nodes.push({ id: "overlay", type: "overlay" } as never);
  }
}
function findCameraNode(scene: SceneDocument): { id: string } {
  ensureCamera(scene);
  const walk = (nodes: SceneDocument["nodes"]): string | null => { for (const n of nodes) { if (n.type === "camera") return n.id; if (n.type === "group") { const f = walk(n.children); if (f) return f; } } return null; };
  return { id: walk(scene.nodes) ?? "camera" };
}
function collectCharacterIds(nodes: SceneDocument["nodes"]): string[] {
  const out: string[] = [];
  for (const n of nodes) { if (n.type === "character") out.push(n.id); else if (n.type === "group") out.push(...collectCharacterIds(n.children)); }
  return out;
}
function sceneSummary(project: ProjectState): Record<string, unknown> {
  const s = project.scene;
  return {
    name: s.name, duration: sceneEnd(s), settings: s.settings,
    nodes: allNodeIds(s), characters: collectCharacterIds(s.nodes),
    tracks: s.tracks.length, dialogue: s.dialogue.length, markers: s.markers.map((m) => m.name),
    workDir: project.workDir,
  };
}
export class ToolExecutor {
  tools = new Map<string, ToolDef>();
  constructor(public project: ProjectState) { this.registerAll(); }
  private add<I, O>(def: ToolDef<I, O>): void { this.addTool(def); }
  addTool<I, O>(def: ToolDef<I, O>): void { this.tools.set(def.name, def as ToolDef); }
  listTools(): Array<{ name: string; description: string; inputs: string[] }> {
    return [...this.tools.values()].map((t) => {
      const schema = t.inputSchema as z.ZodObject<Record<string, z.ZodTypeAny>>;
      const shape = (schema as unknown as { shape?: Record<string, unknown> }).shape;
      return { name: t.name, description: t.description, inputs: shape ? Object.keys(shape) : [] };
    });
  }
  async execute(name: string, input: unknown): Promise<ToolResult> {
    const def = this.tools.get(name);
    if (!def) return { ok: false, tool: name, error: { code: "UNKNOWN_TOOL", message: `Unknown tool "${name}"`, hint: `Available tools: ${[...this.tools.keys()].join(", ")}`, what: `Tool "${name}" does not exist`, why: `No tool named "${name}" is registered`, fix: "Call list_capabilities to see valid tool names, then retry with a listed tool.", fixCall: { tool: "list_capabilities", input: {} } } };
    try {
      const parsed = def.inputSchema.parse(input ?? {});
      const result = await def.execute(this.project, parsed);
      return { ok: true, tool: name, result };
    } catch (e) {
      if (e instanceof ToolError) return { ok: false, tool: name, error: { code: e.code, message: e.message, hint: e.hint, what: `Tool "${name}" failed: ${e.code}`, why: e.message, fix: e.hint, ...(e.fixCall ? { fixCall: e.fixCall } : {}) } };
      if (e instanceof z.ZodError) return { ok: false, tool: name, error: { code: "VALIDATION", message: `Invalid input for ${name}`, hint: "Fix fields per the tool schema (see list_capabilities).", what: `Input validation failed for "${name}"`, why: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), fix: `Retry ${name} with fields matching its schema from list_capabilities (details listed).`, fixCall: { tool: "list_capabilities", input: {} }, details: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`) } };
      return { ok: false, tool: name, error: { code: "EXECUTION", message: e instanceof Error ? e.message : String(e), hint: "Check scene state with describe_scene, then retry with corrected inputs.", what: `Tool "${name}" threw unexpectedly`, why: e instanceof Error ? e.message : String(e), fix: "Run describe_scene to inspect state, fix the cause, then retry the same call." } };
    }
  }
  private registerAll(): void {
    const P = this.project;
    this.add({
      name: "create_project", description: "Create a new empty project/scene (with camera + overlay). Replaces current scene.",
      inputSchema: z.object({ name: z.string().optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), fps: z.number().positive().optional(), aspect: z.string().optional(), background: z.string().optional(), backgroundTo: z.string().optional(), workDir: z.string().optional(), seed: z.union([z.number(), z.string()]).optional() }),
      execute: (_p, input) => {
        const aspect = input.aspect ? aspectFor(input.aspect) : null;
        const width = input.width ?? aspect?.w ?? 1280;
        const height = input.height ?? aspect?.h ?? 720;
        const fresh = freshProject(input.workDir ? resolve(input.workDir) : P.workDir);
        fresh.scene.name = input.name ?? "scene";
        fresh.scene.seed = input.seed ?? 1;
        fresh.scene.settings = { width, height, fps: input.fps ?? 30, aspect: input.aspect, background: { color: input.background ?? "#dbeafe", ...(input.backgroundTo ? { gradientTo: input.backgroundTo } : { gradientTo: "#fef3c7" }) } } as never;
        ensureCamera(fresh.scene);
        P.scene = fresh.scene; P.undoStack = []; P.redoStack = []; P.actionsMeta = [];
        if (input.workDir) P.workDir = resolve(input.workDir);
        return sceneSummary(P);
      },
    });
    this.add({
      name: "add_character", description: "Add a rigged character. Choose kind stickman/blob/humanoid, a Bangladeshi preset (haripada-babu, ayesha, rafi, nusrat), or a studio look id (see list_character_looks). Optional studio styling: outfit, hairStyle, accessories, hands (mitten/five), gloves and face shape/ageLines.",
      inputSchema: z.object({
        id: z.string(), kind: z.enum(["stickman", "blob", "humanoid"]).or(z.string()).default("stickman"),
        preset: z.enum(["haripada-babu", "ayesha", "rafi", "nusrat"]).optional(),
        look: z.string().optional(),
        x: z.number().default(200), y: z.number().default(0), height: z.number().positive().optional(),
        colors: z.record(z.string(), z.string()).optional(), seed: z.union([z.number(), z.string()]).optional(),
        hair: z.boolean().optional(), mouthSet: z.string().optional(), lineWeight: z.number().positive().optional(),
        outfit: z.enum(OUTFITS).optional(), hairStyle: z.enum(HAIR_STYLES).optional(),
        accessories: z.array(z.enum(ACCESSORIES)).max(12).optional(),
        hands: z.enum(HANDS).optional(), gloves: z.boolean().optional(),
        face: z.object({ shape: z.enum(FACE_SHAPES).optional(), ageLines: z.boolean().optional(), eyeStyle: z.enum(["dot", "oval"]).optional() }).optional(),
      }),
      execute: (_p, input) => {
        const s = P.scene;
        if (findNode(s, input.id)) throw new ToolError("DUPLICATE_ID", `Node "${input.id}" already exists`, "Choose a different id or remove the existing node.");
        if (input.mouthSet) {
          try { getVisemeSet(input.mouthSet); } catch { const skill = listSkills().find((k) => k.kind === "visemeSet" && k.name === input.mouthSet); if (!skill) throw new ToolError("UNKNOWN_VISEME_SET", `Unknown mouthSet "${input.mouthSet}"`, "Built-ins: vis9, vis15. Or register a visemeSet skill."); }
        }
        const stylePatch = {
          ...(input.outfit ? { outfit: input.outfit } : {}),
          ...(input.hairStyle ? { hairStyle: input.hairStyle } : {}),
          ...(input.accessories ? { accessories: input.accessories } : {}),
          ...(input.hands ? { hands: input.hands } : {}),
          ...(input.gloves !== undefined ? { gloves: input.gloves } : {}),
          ...(input.face ? { face: input.face } : {}),
        };
        let def;
        if (input.look !== undefined) {
          if (!getStudioLook(input.look)) throw new ToolError("LOOK_NOT_FOUND", `Unknown studio look "${input.look}"`, `Available looks: ${STUDIO_LOOKS.map((l) => l.id).join(", ")}.`);
          def = buildStudioLook(input.look, {
            ...stylePatch,
            ...(input.height !== undefined ? { height: input.height } : {}),
            ...(input.colors ? { colors: input.colors } : {}),
            ...(input.seed !== undefined ? { seed: input.seed } : {}),
          });
        } else {
          const characterOptions = { height: input.height, colors: input.colors, seed: input.seed ?? 1, hair: input.hair, mouthSet: input.mouthSet ?? "vis9", lineWeight: input.lineWeight };
          const base = input.preset
            ? buildBangladeshiCharacter(input.preset, characterOptions)
            : buildCharacterDef(input.kind ?? "stickman", { ...characterOptions, height: input.height ?? 180, colors: input.colors ?? {} });
          def = Object.keys(stylePatch).length ? customizeCharacter(base, stylePatch) : base;
        }
        if (input.mouthSet) def.mouthSet = input.mouthSet;
        if (input.lineWeight && input.look !== undefined) def.lineWeight = input.lineWeight;
        ensureCamera(s);
        s.nodes.push({ id: input.id, type: "character", character: def, transform: { x: input.x, y: input.y } } as never);
        return { id: input.id, kind: def.kind, preset: input.preset, look: input.look ?? null, height: def.height, groundY: input.y, roles: Object.keys(def.roles), ...(input.look || Object.keys(stylePatch).length ? { style: summarizeCharacterStyle(def) } : {}) };
      },
    });
    this.add({
      name: "add_prop", description: "Add a built-in prop (ball, box, pointer, microphone, chair, table, lamp, heart, star, arrow, coin, tree).",
      inputSchema: z.object({ id: z.string(), kind: z.string(), x: z.number().optional(), y: z.number().optional(), scale: z.number().positive().optional(), color: z.string().optional() }),
      execute: (_p, input) => {
        if (findNode(P.scene, input.id)) throw new ToolError("DUPLICATE_ID", `Node "${input.id}" already exists`, "Choose a different id.");
        const node = makePropNode(input);
        P.scene.nodes.push(node as never);
        return { id: input.id, kind: input.kind };
      },
    });
    this.add({
      name: "set_background", description: "Set scene background: a color (+optional gradient) or a built-in kind (studio|outdoors|room|stage).",
      inputSchema: z.object({ kind: z.enum(["studio", "outdoors", "room", "stage"]).optional(), color: z.string().optional(), gradientTo: z.string().optional() }),
      execute: (_p, input) => {
        const s = P.scene;
        if (input.kind) {
          if (input.kind && !BACKGROUND_KINDS.includes(input.kind)) throw new ToolError("VALIDATION", `Unknown background kind "${input.kind}"`, `Kinds: ${BACKGROUND_KINDS.join(", ")}`);
          s.nodes = s.nodes.filter((n) => !n.id.startsWith("bg-"));
          const nodes = makeBackground(input.kind, "bg", s.settings.width, s.settings.height);
          s.nodes.unshift(...(nodes as unknown as SceneDocument["nodes"]));
          return { kind: input.kind, nodes: nodes.map((n) => n.id) };
        }
        if (input.color) s.settings.background = { color: input.color, ...(input.gradientTo ? { gradientTo: input.gradientTo } : {}) } as never;
        else if (input.gradientTo) s.settings.background = { ...(s.settings.background as object), gradientTo: input.gradientTo } as never;
        return { background: s.settings.background };
      },
    });
    this.add({
      name: "set_camera", description: "Set camera position/zoom/rotation, optionally animating from current over duration seconds starting at `at`.",
      inputSchema: z.object({ x: z.number().optional(), y: z.number().optional(), zoom: z.number().positive().optional(), rot: z.number().optional(), at: z.union([z.number(), z.string()]).optional(), duration: z.number().positive().optional(), easeTo: Vec2In.optional() }),
      execute: (_p, input) => {
        const s = P.scene;
        const camId = findCameraNode(s).id;
        const frame = coreRenderFrame(s, 0);
        const cur = { x: frame.camera.x, y: frame.camera.y, zoom: frame.camera.zoom, rot: frame.camera.rot };
        const to = { x: input.x ?? input.easeTo?.x ?? cur.x, y: input.y ?? input.easeTo?.y ?? cur.y, zoom: input.zoom ?? cur.zoom, rot: input.rot ?? cur.rot };
        if (input.duration) {
          const at = input.at !== undefined ? resolveTime(s, input.at) : 0;
          const out = cameraPan(camId, to, { duration: input.duration, fps: s.settings.fps, from: cur });
          const shifted = out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + at })) } as never));
          snapshot(P);
          s.tracks.push(...(shifted as unknown as SceneDocument["tracks"]));
          s.duration = Math.max(s.duration, at + input.duration);
          return { camera: camId, animated: true, at, duration: input.duration, to };
        }
        const found = findNode(s, camId);
        if (found) {
          const node = found.node as unknown as { transform?: Record<string, number>; zoom?: number };
          node.transform = { ...node.transform, x: to.x, y: to.y, rot: to.rot };
          node.zoom = to.zoom;
        }
        return { camera: camId, ...to };
      },
    });
    this.add({
      name: "add_dialogue", description: "Add speech for a character from text or an audio file; creates lip-sync + performance tracks. Text voice engine: Kokoro (local kokoro-onnx) when installed for supported languages (en-us/en-gb/hi/es/fr/it/ja/pt/zh), else local formant synth (incl. Bangla — Kokoro has no bn voice). engine:\"kokoro\" forces Kokoro (structured errors when unavailable/unsupported), \"formant\" forces formant, \"local-command\"/\"http\"/\"elevenlabs\" select those registered adapters (see list_voices), default auto. voice/lang/speed select the voice. Synced to marker via `at`.",
      inputSchema: z.object({ character: z.string(), text: z.string().optional(), audio: z.string().optional(), emotion: z.string().optional(), at: z.union([z.number(), z.string()]).optional(), offset: z.number().optional(), voice: z.string().optional(), engine: z.enum(["auto", "kokoro", "formant", "local-command", "http", "elevenlabs"]).optional(), lang: z.string().optional(), speed: z.number().min(0.5).max(2).optional() }),
      execute: async (_p, input) => addDialogueInternal(P, input),
    });
    this.add({
      name: "add_action", description: "Add a motion-generator action for a character at a time or marker. Actions: walk/run/sneak/hop (distance), wave, point, shrug, nod, headShake, jump, fall, sit, stand, pickUp, throw, clap, dance, surprisePop, fearShake, turnInPlace, idle, moveTo — plus registered skills.",
      inputSchema: z.object({
        character: z.string(), action: z.string(), at: z.union([z.number(), z.string()]).optional(),
        params: z.object({
          intensity: z.number().min(0).max(2).optional(), speed: z.number().positive().optional(), style: z.enum(["snappy", "floaty", "heavy", "bouncy"]).optional(),
          seed: z.union([z.number(), z.string()]).optional(), duration: z.number().positive().optional(), distance: z.number().optional(),
          direction: z.union([z.literal(1), z.literal(-1)]).optional(), strideLength: z.number().positive().optional(),
          height: z.number().positive().optional(), loop: z.boolean().optional(), exaggeration: z.number().min(0).max(2).optional(),
          to: Vec2In.optional(), targetDirection: z.union([z.literal(1), z.literal(-1)]).optional(),
        }).optional(),
      }),
      execute: (_p, input) => addActionInternal(P, input),
    });
    this.add({
      name: "move_character", description: "Walk a character to a target position (locomotion with arrive), optionally starting at a time/marker.",
      inputSchema: z.object({ character: z.string(), to: Vec2In, at: z.union([z.number(), z.string()]).optional(), speed: z.number().positive().optional(), kind: z.string().optional() }),
      execute: (_p, input) => addActionInternal(P, { character: input.character, action: "moveTo", at: input.at, params: { to: input.to, speed: input.speed } }),
    });
    this.add({
      name: "sync_to_marker", description: "Resolve a marker time and run an action (or camera move) exactly there.",
      inputSchema: z.object({ marker: z.string(), character: z.string().optional(), action: z.string().optional(), params: z.object({}).passthrough().optional() }),
      execute: (_p, input) => {
        const t = resolveTime(P.scene, { at: input.marker });
        if (input.character && input.action) return addActionInternal(P, { character: input.character, action: input.action, at: t, params: (input.params ?? {}) as never });
        return { marker: input.marker, t };
      },
    });
    this.add({
      name: "set_style", description: "Apply a visual style: background colors and/or per-character color overrides.",
      inputSchema: z.object({ background: z.string().optional(), backgroundTo: z.string().optional(), characterColors: z.record(z.string(), z.record(z.string(), z.string())).optional(), lineWeight: z.number().positive().optional() }),
      execute: (_p, input) => {
        const s = P.scene;
        if (input.background) s.settings.background = { color: input.background, ...(input.backgroundTo ? { gradientTo: input.backgroundTo } : (s.settings.background as { gradientTo?: string }).gradientTo ? { gradientTo: (s.settings.background as { gradientTo?: string }).gradientTo } : {}) } as never;
        else if (input.backgroundTo) s.settings.background = { ...(s.settings.background as object), gradientTo: input.backgroundTo } as never;
        if (input.characterColors) {
          for (const [charId, colors] of Object.entries(input.characterColors)) {
            const node = characterNode(s, charId);
            node.character.colors = { ...node.character.colors, ...colors };
            if (input.lineWeight) node.character.lineWeight = input.lineWeight;
          }
        }
        s.style = { ...(s.style as Record<string, unknown>), ...(input.background ? { background: input.background } : {}) };
        return { style: s.style, background: s.settings.background };
      },
    });
    this.add({
      name: "apply_patch", description: "Apply an RFC 6902 JSON Patch to the scene (validated, undoable).",
      inputSchema: z.object({ ops: z.array(z.object({ op: z.enum(["add", "remove", "replace", "move", "copy", "test"]), path: z.string(), value: z.unknown().optional(), from: z.string().optional() })) }),
      execute: (_p, input) => {
        const before = cloneScene(P.scene);
        try {
          const patched = applyPatch(cloneScene(P.scene) as unknown as Record<string, unknown>, input.ops as PatchOp[]) as unknown;
          P.scene = parseScene(patched);
          P.undoStack.push(before); P.redoStack = [];
          return { applied: input.ops.length, summary: sceneSummary(P) };
        } catch (e) {
          P.scene = before;
          throw new ToolError("PATCH_FAILED", e instanceof Error ? e.message : String(e), "Check the JSON pointer paths against describe_scene output; ops are applied atomically.");
        }
      },
    });
    this.add({
      name: "undo", description: "Undo the last scene mutation.",
      inputSchema: z.object({}),
      execute: () => {
        const prev = P.undoStack.pop();
        if (!prev) throw new ToolError("NOTHING_TO_UNDO", "Nothing to undo", "Undo stack is empty; mutations via apply_patch/add_* are undoable.");
        P.redoStack.push(cloneScene(P.scene));
        P.scene = prev;
        return { undone: true, summary: sceneSummary(P) };
      },
    });
    this.add({
      name: "redo", description: "Redo an undone mutation.",
      inputSchema: z.object({}),
      execute: () => {
        const next = P.redoStack.pop();
        if (!next) throw new ToolError("NOTHING_TO_REDO", "Nothing to redo", "Redo stack is empty.");
        P.undoStack.push(cloneScene(P.scene));
        P.scene = next;
        return { redone: true, summary: sceneSummary(P) };
      },
    });
    this.add({
      name: "lint_scene", description: "Run the QA critic: foot sliding, off-screen, overlap, jitter, dialogue overlap, AV mismatch, mouth QA, safe areas. Returns issues with suggested patches.",
      inputSchema: z.object({ fps: z.number().positive().optional() }),
      execute: async (_p, input) => {
        const audioDurations: Record<string, number> = {};
        for (const d of P.scene.dialogue) if (d.audio) { try { audioDurations[d.audio] = (await decodeAudioFile(resolve(P.workDir, d.audio))).duration; } catch { /* ignore */ } }
        const issues = lintScene(P.scene, { fps: input.fps, audioDurations });
        return { issues: issues as QAIssue[], summary: summarizeIssues(issues), duration: sceneEnd(P.scene) };
      },
    });
    this.add({
      name: "describe_scene", description: "Text-native scene summary (settings, nodes, characters, dialogue, markers).",
      inputSchema: z.object({}),
      execute: () => sceneSummary(P),
    });
    this.add({
      name: "describe_frame", description: "Text description of a frame: node screen/world positions, visibility, pose, mouth viseme, gaze, off-screen/overlap flags.",
      inputSchema: z.object({ t: z.number().min(0) }),
      execute: (_p, input) => describeFrame(P.scene, input.t, P.actionsMeta),
    });
    this.add({
      name: "describe_timeline", description: "ASCII timeline of clips, dialogue, markers and character tracks.",
      inputSchema: z.object({ width: z.number().int().positive().optional() }),
      execute: (_p, input) => describeTimeline(P.scene, input.width ?? 110),
    });
    this.add({
      name: "list_capabilities", description: "List all tools, actions, characters, viseme sets, transitions, aspects and registered skills available to the agent.",
      inputSchema: z.object({}),
      execute: () => {
        return {
          tools: this.listTools(),
          actions: [...BUILTIN_ACTIONS],
          locomotion: LOCOMOTION_KINDS,
          characters: [...CHARACTER_PRESETS.map((c) => c.kind), ...BANGLADESHI_CHARACTER_PRESETS.map((c) => c.id)],
          visemeSets: ["vis9", "vis15"],
          transitions: [...TRANSITION_NAMES],
          aspects: Object.keys(ASPECT_PRESETS),
          skills: listSkills(),
          skillNames: listSkillNames(),
          poses: ["stand", "tpose", "wave", "point", "shrug", "sit", "walkMid"],
        };
      },
    });
    this.add({
      name: "save_scene", description: "Save the scene JSON to a file.",
      inputSchema: z.object({ path: z.string() }),
      execute: async (_p, input) => {
        const out = resolve(P.workDir, input.path);
        await mkdir(dirname(out), { recursive: true });
        await writeFile(out, JSON.stringify(P.scene, null, 2));
        return { path: out };
      },
    });
    this.add({
      name: "load_scene", description: "Load a scene JSON file (migrates older versions).",
      inputSchema: z.object({ path: z.string() }),
      execute: async (_p, input) => {
        const p = resolve(P.workDir, input.path);
        const doc = JSON.parse(await readFile(p, "utf8")) as unknown;
        snapshot(P);
        P.scene = parseScene(doc);
        P.actionsMeta = [];
        return sceneSummary(P);
      },
    });

    this.add({
      name: "doctor", description: "Environment health check: node, ffmpeg, GPU encoder probe, skia raster test. Run this first when a render fails.",
      inputSchema: z.object({}),
      execute: async () => {
        const execFileAsync = promisify(execFile);
        const checks: Record<string, unknown> = { node: process.version, platform: process.platform };
        let ffmpegOk = false;
        try { const { stdout } = await execFileAsync("ffmpeg", ["-hide_banner", "-version"], { timeout: 10000 }); checks["ffmpeg"] = stdout.split("\n")[0]; ffmpegOk = true; }
        catch (e) { checks["ffmpeg"] = `ERROR: ${e instanceof Error ? e.message : String(e)}`; }
        const gpu = await detectGpuEncoder();
        checks["gpu"] = gpu;
        let skiaOk = false; let skiaInfo = "";
        try {
          const tiny = parseScene({ version: 3, name: "doctor", seed: 1, settings: { width: 32, height: 32, fps: 30, background: { color: "#336699" } }, duration: 0.1, nodes: [], tracks: [], clips: [], markers: [], dialogue: [], audioTracks: [], style: {} });
          const png = await renderFramePng(tiny, 0, { width: 32, height: 32 });
          skiaOk = png.length > 50; skiaInfo = `${png.length} byte PNG`;
        } catch (e) { skiaInfo = `ERROR: ${e instanceof Error ? e.message : String(e)}`; }
        checks["skia"] = skiaOk ? skiaInfo : skiaInfo;
        checks["cpu"] = { cores: (await import("node:os")).cpus().length };
        try {
          const { rmdir } = await import("node:fs/promises");
          void rmdir;
          const { stdout } = await execFileAsync("fc-list", [], { timeout: 8000 }).catch(() => ({ stdout: "" }));
          const hasBengali = /bengali/i.test(stdout);
          checks["fonts"] = { fcList: stdout ? true : false, bengali: hasBengali, hint: hasBengali ? undefined : "Install Noto Sans Bengali for Bangla captions (apt install fonts-noto-core)" };
        } catch { checks["fonts"] = { fcList: false, hint: "fc-list unavailable (non-Linux): ensure a Bengali-capable font is installed for Bangla text" }; }
        try {
          const cacheDir = join(P.workDir, ".animatic-cache");
          await mkdir(cacheDir, { recursive: true });
          const probe = join(cacheDir, ".doctor-probe");
          await writeFile(probe, "ok");
          await rm(probe, { force: true });
          checks["cache"] = { dir: ".animatic-cache", writable: true };
        } catch (e) { checks["cache"] = { writable: false, error: e instanceof Error ? e.message : String(e) }; }
        try {
          const { readdir, readFile: rf } = await import("node:fs/promises");
          const pluginRoot = join(P.workDir, ".animatic-plugins");
          const dirs = await readdir(pluginRoot).catch(() => [] as string[]);
          let valid = 0;
          for (const d of dirs) {
            try { JSON.parse(await rf(join(pluginRoot, d, "plugin.json"), "utf8")); valid++; } catch { /* invalid plugin dir */ }
          }
          checks["plugins"] = { installed: valid, dir: ".animatic-plugins" };
        } catch { checks["plugins"] = { installed: 0 }; }
        const hints: string[] = [];
        if (!ffmpegOk) hints.push("Install ffmpeg (the only external binary): apt install ffmpeg / brew install ffmpeg / winget install Gyan.FFmpeg");
        if (!gpu.encoder) hints.push(`No GPU encoder: ${gpu.reason}. Software libx264 will be used (same quality, slower encode).`);
        if (!skiaOk) hints.push("skia-canvas failed to rasterize: run pnpm install (native binary) and check fonts.");
        return { ok: ffmpegOk && skiaOk, checks, hints };
      },
    });
    this.add({
      name: "add_transition", description: "Add a scene transition (fade/wipe/iris/slide/cut) on the overlay node at a time.",
      inputSchema: z.object({ transition: z.string(), at: z.union([z.number(), z.string()]).optional(), duration: z.number().positive().optional() }),
      execute: (_p, input) => {
        ensureCamera(P.scene);
        const at = input.at !== undefined ? resolveTime(P.scene, input.at) : sceneEnd(P.scene);
        const out = generateTransition(input.transition, "overlay", { duration: input.duration ?? 0.6, fps: P.scene.settings.fps });
        const shifted = out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + at })) } as never));
        snapshot(P);
        P.scene.tracks.push(...(shifted as unknown as SceneDocument["tracks"]));
        P.scene.duration = Math.max(P.scene.duration, at + out.duration);
        return { transition: input.transition, at, duration: out.duration };
      },
    });
    this.add({
      name: "add_marker", description: "Add or move a timeline marker label (addressable via sync_to_marker / at).",
      inputSchema: z.object({ name: z.string(), t: z.number().min(0) }),
      execute: (_p, input) => {
        const s = P.scene;
        const existing = s.markers.find((m) => m.name === input.name);
        if (existing) existing.t = input.t; else s.markers.push({ name: input.name, t: input.t });
        s.markers.sort((a, b) => a.t - b.t);
        return { markers: s.markers };
      },
    });
    registerRenderTools(this);
    void createRig;
    void normalizeTransform;
  }
}
export function createExecutor(workDir?: string): ToolExecutor {
  const project = freshProject(workDir);
  ensureCamera(project.scene);
  return new ToolExecutor(project);
}
export function executorFromScene(scene: SceneDocument, workDir?: string): ToolExecutor {
  const project = freshProject(workDir);
  project.scene = scene;
  ensureCamera(project.scene);
  return new ToolExecutor(project);
}
export { ToolError };
export type { ProjectState, ActionMeta };
