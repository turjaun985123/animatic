/**
 * v3 Studio + v3.5 pipeline agent tools: exposes autorig, acting, studio,
 * brand, collab, publish, batch, localize and farm through the same
 * executor/CLI/API/MCP surface as the base tools. Every mutating tool uses
 * `snapshot` (undoable) and all failures are structured ToolErrors.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { applyPatch, parseScene, type PatchOp, type SceneDocument } from "@animatic/core";
import { AutoRigInputError, autoRigSvg, doctorRig } from "@animatic/autorig";
import {
  EMOTIONS16, dialoguePauses, gazeNormAt, microPerformanceTracks,
  repairActing, scoreActing, type ActingSpec, type Subtext,
} from "@animatic/acting";
import { listVoiceAdapters, VOICE_ADAPTER_NAMES } from "@animatic/lipsync";
import { BrandKitSchema, lintBrand } from "@animatic/brand";
import { approvalGate, commentPatches, parseComments, semanticMerge } from "@animatic/collab";
import { DryRunUploadAdapter, EXPORT_PROFILES, generateMetadata, generateVariants, getProfile, pickThumbnails } from "@animatic/publish";
import { runBatch, verifyManifest, bindDeep } from "@animatic/batch";
import { FarmError, runFarm } from "@animatic/farm";
import { getPack, LANG_PACKS } from "@animatic/lipsync";
import { TEMPLATES, fillTemplate, getTemplate } from "@animatic/templates";
import { cloneScene, characterNode, snapshot, ToolError } from "./actions.js";
import { lintScene } from "./qa.js";
import { scoreScene } from "./repair.js";
import type { ProjectState } from "./actions.js";
import type { ToolDef, ToolExecutor } from "./tools.js";

const COMMENT_SCHEMA = z.object({
  id: z.string().optional(),
  time: z.number().min(0),
  node: z.string().optional(),
  text: z.string(),
  status: z.enum(["open", "resolved"]).optional(),
  suggestedPatch: z.array(z.object({
    op: z.enum(["add", "remove", "replace", "move", "copy", "test"]),
    path: z.string(),
    value: z.unknown().optional(),
    from: z.string().optional(),
  })).optional(),
});

function hasNode(scene: SceneDocument, id: string): boolean {
  const walk = (nodes: SceneDocument["nodes"]): boolean => nodes.some((n) => n.id === id || (n.type === "group" && walk(n.children)));
  return walk(scene.nodes);
}

function resolveNamedScene(P: ProjectState, name: string): SceneDocument {
  if (!name || name === "current") return P.scene;
  const hit = P.checkpoints?.get(name) ?? P.branches?.get(name);
  if (!hit) throw new ToolError("NOT_FOUND", `No checkpoint/branch named "${name}"`, "Create one with checkpoint or branch_scene, or use \"current\".");
  return hit;
}

function actingSpec(input: { character: string; emotion?: string; gazeTarget?: { x: number; y: number }; actionBeats?: boolean; times?: number[]; microPerformance?: boolean; microIntensity?: number; seed?: number | string }): ActingSpec {
  return {
    characterId: input.character,
    ...(input.emotion !== undefined ? { emotion: input.emotion } : {}),
    ...(input.gazeTarget !== undefined ? { gazeTarget: input.gazeTarget } : {}),
    ...(input.actionBeats !== undefined ? { actionBeats: input.actionBeats } : {}),
    ...(input.times !== undefined ? { times: input.times } : {}),
    ...(input.microPerformance !== undefined ? { microPerformance: input.microPerformance } : {}),
    ...(input.microIntensity !== undefined ? { microIntensity: input.microIntensity } : {}),
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
  };
}

export function registerPipelineTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "doctor_rig",
    description: "Run the Rig Doctor (autorig RD001-RD013) on a scene character's rig: hierarchy, roles, limits and fix hints.",
    inputSchema: z.object({ character: z.string().min(1) }),
    execute: (_p, input) => {
      const node = characterNode(P.scene, input.character);
      const report = doctorRig(node.character);
      return { character: input.character, ...report, errorCount: report.issues.filter((i) => i.severity === "error").length };
    },
  });

  add({
    name: "auto_rig_svg",
    description: "Convert named-layer SVG bone groups (data-role / data-parent / data-length) into a deterministic character rig. Adds it to the scene by default (set add:false to preview).",
    inputSchema: z.object({
      svg: z.string().optional(),
      path: z.string().optional(),
      id: z.string().min(1).optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      add: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      if (input.svg === undefined && input.path === undefined) {
        throw new ToolError("VALIDATION", "auto_rig_svg needs svg markup or a path", "Pass inline SVG in svg or a workdir-relative .svg file in path.");
      }
      let svgText = input.svg;
      if (svgText === undefined && input.path !== undefined) {
        try { svgText = await readFile(resolve(P.workDir, input.path), "utf8"); }
        catch { throw new ToolError("NOT_FOUND", `SVG file "${input.path}" cannot be read`, "Check the path relative to the project workDir."); }
      }
      let rig;
      try { rig = autoRigSvg(svgText ?? ""); }
      catch (e) {
        if (e instanceof AutoRigInputError) throw new ToolError("AUTORIG_INPUT_INVALID", `${e.what}: ${e.why}`, e.fix);
        throw e;
      }
      const doctor = doctorRig(rig.character);
      const id = input.id ?? "svg-rig";
      let added = false;
      if (input.add !== false) {
        if (hasNode(P.scene, id)) throw new ToolError("DUPLICATE_ID", `Node id "${id}" already exists in the scene`, "Pass a different id, or add:false to inspect the rig without modifying the scene.");
        snapshot(P);
        P.scene.nodes.push({
          id, type: "character", character: rig.character,
          transform: { x: input.x ?? P.scene.settings.width / 2, y: input.y ?? P.scene.settings.height * 0.82 },
        } as never);
        added = true;
      }
      return { id, added, warnings: rig.warnings, doctor, bones: rig.character.rig.bones.length, roles: Object.keys(rig.character.roles ?? {}).length };
    },
  });

  add({
    name: "score_acting",
    description: "Score a character's acting performance (0-100, 16 metrics: silhouette, emotion clarity, staging, eyeline, spacing, arcs, overlap, repetition, blink naturalness, breath life, gaze life, AU coverage, gesture coverage, expression dynamics, head life, mouth activity) with fixable issues.",
    inputSchema: z.object({
      character: z.string().min(1),
      emotion: z.string().optional(),
      gazeTarget: z.object({ x: z.number(), y: z.number() }).optional(),
      actionBeats: z.boolean().optional(),
      times: z.array(z.number().min(0)).max(200).optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
    }),
    execute: (_p, input) => {
      characterNode(P.scene, input.character);
      return scoreActing(P.scene, actingSpec(input), { ...(input.width !== undefined ? { width: input.width } : {}), ...(input.height !== undefined ? { height: input.height } : {}) });
    },
  });

  add({
    name: "repair_acting",
    description: "Transactional acting repair: optionally adds a micro-performance layer, re-emits stronger emotion (all 16 emotions) and corrected gaze tracks, re-scores before/after. Applies to the scene only when apply:true.",
    inputSchema: z.object({
      character: z.string().min(1),
      emotion: z.string().optional(),
      gazeTarget: z.object({ x: z.number(), y: z.number() }).optional(),
      actionBeats: z.boolean().optional(),
      times: z.array(z.number().min(0)).max(200).optional(),
      microPerformance: z.boolean().optional(),
      microIntensity: z.number().min(0).max(2).optional(),
      seed: z.union([z.number(), z.string()]).optional(),
      apply: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      characterNode(P.scene, input.character);
      if (input.emotion && !EMOTIONS16[input.emotion.toLowerCase()]) {
        throw new ToolError("EMOTION_NOT_FOUND", `Unknown emotion "${input.emotion}"`, `Use one of the 16 emotions: ${Object.keys(EMOTIONS16).join(", ")}.`);
      }
      const repaired = repairActing(P.scene, actingSpec(input));
      let applied = false;
      if (input.apply) {
        snapshot(P);
        P.scene = repaired.scene;
        applied = true;
      }
      return {
        applied,
        fixes: repaired.fixes,
        before: { score: repaired.before.score, metrics: repaired.before.metrics },
        after: { score: repaired.after.score, metrics: repaired.after.metrics },
        gain: repaired.after.score - repaired.before.score,
        issues: repaired.after.issues,
      };
    },
  });

  add({
    name: "add_micro_performance",
    description: "Layer a seeded micro-performance onto a character: lognormal blinks, additive breath/torso/head sway, lagged arm/hand settle, gentle gaze drift (or a locked gazeTarget, or keep existing authored gaze), optional 16-emotion hold with subtext tell, and thought beats during dialogue pauses. Bone tracks resolve through the rig roles. Deterministic per seed; undoable.",
    inputSchema: z.object({
      character: z.string().min(1),
      at: z.number().min(0).optional(),
      duration: z.number().positive().optional(),
      seed: z.union([z.number(), z.string()]).optional(),
      intensity: z.number().min(0).max(2).optional(),
      emotion: z.string().optional(),
      subtext: z.enum(["lying", "nervous", "inLove", "holdingBack", "defiant", "exhausted", "none"]).optional(),
      gazeTarget: z.object({ x: z.number(), y: z.number() }).optional(),
    }),
    execute: (_p, input) => {
      const node = characterNode(P.scene, input.character);
      if (input.emotion && !EMOTIONS16[input.emotion.toLowerCase()]) {
        throw new ToolError("EMOTION_NOT_FOUND", `Unknown emotion "${input.emotion}"`, `Use one of the 16 emotions: ${Object.keys(EMOTIONS16).join(", ")}.`);
      }
      const at = input.at ?? 0;
      const duration = input.duration ?? (P.scene.duration > at ? P.scene.duration - at : 4);
      const end = at + duration;
      const hasGaze = P.scene.tracks.some((t) => t.target === `${input.character}.gazeX`);
      let gazeMode: "drift" | "none" = "drift";
      let gazeTargets: Array<{ t: number; x: number; y: number }> | undefined;
      if (input.gazeTarget) {
        const n = gazeNormAt(P.scene, input.character, at, input.gazeTarget);
        gazeTargets = [{ t: at, x: n.x, y: n.y }, { t: end, x: n.x, y: n.y }];
        gazeMode = "none";
      } else if (hasGaze) {
        gazeMode = "none";
      }
      const pauses = dialoguePauses(P.scene, input.character, { from: at, to: end });
      snapshot(P);
      const tracks = microPerformanceTracks(input.character, (node.character.roles ?? {}) as Record<string, string | undefined>, {
        at,
        duration,
        fps: P.scene.settings.fps || 30,
        seed: input.seed ?? P.scene.seed ?? 1,
        intensity: input.intensity ?? 1,
        ...(input.emotion !== undefined ? { emotion: input.emotion } : {}),
        ...(input.subtext ? { subtext: input.subtext as Subtext } : {}),
        gazeMode,
        ...(gazeTargets ? { gazeTargets } : {}),
        pauses,
      });
      P.scene.tracks.push(...tracks);
      P.scene.duration = Math.max(P.scene.duration, end);
      return {
        character: input.character,
        at,
        duration,
        seed: input.seed ?? P.scene.seed ?? 1,
        tracksAdded: tracks.length,
        targets: [...new Set(tracks.map((t) => t.target))],
        gaze: input.gazeTarget ? "target" : hasGaze ? "kept-existing" : "drift",
        pauses: pauses.length,
        emotion: input.emotion ?? null,
      };
    },
  });

  add({
    name: "list_voices",
    description: "List every voice/TTS adapter (formant, kokoro-onnx, local-command, http, elevenlabs) with availability, supported languages and voices, plus the recommended engine for add_dialogue. Secret env values are never returned.",
    inputSchema: z.object({
      engine: z.enum(VOICE_ADAPTER_NAMES).optional(),
    }),
    execute: (_p, input) => {
      const adapters = listVoiceAdapters();
      const kokoro = adapters.find((a) => a.name === "kokoro");
      return {
        adapters: input.engine ? adapters.filter((a) => a.name === input.engine) : adapters,
        recommended: kokoro?.available ? "kokoro" : "formant",
        envVoice: process.env["ANIMATIC_VOICE"] ?? null,
        hint: "add_dialogue auto-selects kokoro when installed for a supported language (never Bangla — formant), else formant. Force with engine/voice/lang/speed.",
      };
    },
  });

  add({
    name: "lint_brand",
    description: "Lint the current scene against a brand kit (BR001 palette, BR002 safe margin, BR003 logo, BR004 forbidden words, BR005 fonts, BR006 forbidden assets).",
    inputSchema: z.object({ kit: BrandKitSchema }),
    execute: (_p, input) => {
      const issues = lintBrand(P.scene, input.kit);
      const errors = issues.filter((i) => i.severity === "error").length;
      return { ok: errors === 0, issues, errorCount: errors, warningCount: issues.length - errors };
    },
  });

  add({
    name: "start_studio",
    description: "Start the local Animatic Studio JSON-Patch UI server for the current project (offline page + versioned patch log); returns its local URL.",
    inputSchema: z.object({ port: z.number().int().min(1).max(65535).optional() }),
    execute: async (_p, input) => {
      const { createStudioServer } = await import("@animatic/studio");
      const handle = await createStudioServer({ executor, ...(input.port !== undefined ? { port: input.port } : {}) });
      (P.servers ??= []).push({ close: () => handle.close() });
      return { url: handle.url, port: handle.port, version: handle.version() };
    },
  });

  add({
    name: "localize_scene",
    description: "Localize the current scene into target language packs unattended: translate (optional dictionary), re-voice, re-align lips, reflow captions, loudness-match and run QA. Writes per-language scene.json + .srt + .wav under audioDir (default <workDir>/localized).",
    inputSchema: z.object({
      to: z.array(z.string().min(1)).min(1).max(12),
      from: z.string().min(1).optional(),
      translations: z.record(z.string(), z.record(z.string(), z.string())).optional(),
      audioDir: z.string().optional(),
      targetLufs: z.number().optional(),
    }),
    execute: async (_p, input) => {
      const unknownLangs = input.to.filter((lang) => !getPack(lang));
      if (unknownLangs.length) {
        throw new ToolError(
          "LOCALIZE_FAILED",
          `Unknown language pack${unknownLangs.length > 1 ? "s" : ""}: ${unknownLangs.join(", ")}`,
          `Use supported pack ids: ${LANG_PACKS.map((p) => p.id).join(", ")}.`,
        );
      }
      const audioDir = resolve(P.workDir, input.audioDir ?? "localized");
      const translations = input.translations;
      const translator = translations
        ? { translate: (text: string, _from: string, to: string) => translations[to]?.[text] ?? text }
        : undefined;
      try {
        const { localizeScene } = await import("@animatic/localize");
        const { locales } = await localizeScene(P.scene, {
          from: input.from ?? "bn",
          to: input.to,
          ...(translator ? { translator } : {}),
          audioDir,
          ...(input.targetLufs !== undefined ? { targetLufs: input.targetLufs } : {}),
        });
        return {
          from: input.from ?? "bn",
          audioDir,
          locales: locales.map((l) => ({
            lang: l.lang,
            duration: l.duration,
            qaErrors: l.qaErrors,
            lipMedianMs: l.lipMedianMs,
            loudnessDeltaLu: l.loudnessDeltaLu,
            captions: l.captions.length,
            advisories: l.advisories,
            scenePath: join(audioDir, `${l.lang}.scene.json`),
            srtPath: join(audioDir, `${l.lang}.srt`),
          })),
        };
      } catch (e) {
        if (e instanceof ToolError) throw e;
        throw new ToolError("LOCALIZE_FAILED", e instanceof Error ? e.message : String(e), "Use supported language pack ids (en, bn, hi, ur, ar, es, fr, pt, id, tr, ja, zh) and a writable audioDir.");
      }
    },
  });

  add({
    name: "batch_run",
    description: "Template batch runner (journaled, resumable, multi-worker): fill a template for each row (baseData supports {{field}} placeholders), render small row MP4s, write batch_manifest.json, and verify frame hashes.",
    inputSchema: z.object({
      template: z.string().min(1),
      rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
      baseData: z.record(z.string(), z.unknown()).optional(),
      outDir: z.string().optional(),
      workers: z.number().int().min(1).max(16).optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      fps: z.number().positive().optional(),
      seed: z.union([z.number(), z.string()]).optional(),
    }),
    execute: async (_p, input) => {
      const template = getTemplate(input.template);
      if (!template) throw new ToolError("TEMPLATE_NOT_FOUND", `Unknown template "${input.template}"`, `Available templates: ${TEMPLATES.map((t) => t.id).join(", ")}`);
      const outDir = resolve(P.workDir, input.outDir ?? "batch-out");
      const baseData = input.baseData ?? (structuredClone(template.sampleData) as Record<string, unknown>);
      // Each row binds {{field}} placeholders in baseData; row keys that match
      // template slots override the base value directly.
      const buildRow = async (row: Record<string, unknown>) => {
        const merged = bindDeep(baseData, row) as Record<string, unknown>;
        for (const slot of template.slots) if (row[slot.name] !== undefined) merged[slot.name] = row[slot.name];
        const { scene } = await fillTemplate(template.id, merged, {
          seed: input.seed ?? 7,
          fps: input.fps ?? template.fps,
          audioDir: join(outDir, "audio"),
        });
        return scene;
      };
      let manifest;
      try {
        manifest = await runBatch({
          templateId: template.id,
          rows: input.rows,
          outDir,
          buildRow,
          baseData,
          workers: input.workers ?? 1,
          seed: input.seed ?? 7,
          ...(input.width !== undefined ? { width: input.width } : {}),
          ...(input.height !== undefined ? { height: input.height } : {}),
          ...(input.fps !== undefined ? { fps: input.fps } : {}),
        });
      } catch (e) {
        throw new ToolError("BATCH_FAILED", e instanceof Error ? e.message : String(e), "Fix baseData/rows placeholders per the template slots, check outDir, then retry (resume keeps finished rows).");
      }
      const verify = verifyManifest(manifest, outDir);
      return {
        templateId: template.id,
        outDir,
        manifestPath: join(outDir, "batch_manifest.json"),
        total: manifest.total,
        done: manifest.done,
        failed: manifest.failed,
        verify,
        rows: manifest.rows.map((r) => ({
          rowId: r.rowId,
          status: r.status,
          output: resolve(outDir, r.output),
          scene: resolve(outDir, r.scenePath),
          hash: r.hash,
          qaErrors: r.qaErrors,
          ms: r.ms,
          ...(r.error ? { error: r.error } : {}),
        })),
      };
    },
  });

  add({
    name: "render_farm",
    description: "Render the current scene with the parallel render farm (GOP-aligned ranges, retries, optional shared segment cache, hash-identical stream-copy stitch) to <outDir>/farm-output.mp4.",
    inputSchema: z.object({
      outDir: z.string().optional(),
      cacheDir: z.string().optional(),
      workers: z.number().int().min(1).max(16).optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      fps: z.number().positive().optional(),
      crf: z.number().int().min(0).max(51).optional(),
    }),
    execute: async (_p, input) => {
      if (!(P.scene.duration > 0)) throw new ToolError("VALIDATION", "Scene duration is 0 — nothing to render", "Add content/actions or set duration first.");
      const outDir = resolve(P.workDir, input.outDir ?? "farm-out");
      const cacheDir = input.cacheDir !== undefined ? resolve(P.workDir, input.cacheDir) : undefined;
      try {
        const farm = await runFarm(P.scene, {
          outDir,
          baseDir: P.workDir,
          workers: input.workers ?? 2,
          ...(cacheDir !== undefined ? { cacheDir } : {}),
          ...(input.width !== undefined ? { width: input.width } : {}),
          ...(input.height !== undefined ? { height: input.height } : {}),
          ...(input.fps !== undefined ? { fps: input.fps } : {}),
          ...(input.crf !== undefined ? { crf: input.crf } : {}),
        });
        return {
          outputPath: farm.outputPath,
          totalFrames: farm.totalFrames,
          encoder: farm.encoder,
          ranges: farm.ranges.map((r) => ({ index: r.index, startFrame: r.startFrame, endFrame: r.endFrame, attempts: r.attempts, fromCache: r.fromCache })),
        };
      } catch (e) {
        if (e instanceof FarmError) throw new ToolError("FARM_RANGE_POISONED", e.message, "Fix the scene/inputs for the quarantined ranges or reduce workers, then retry.");
        throw new ToolError("FARM_FAILED", e instanceof Error ? e.message : String(e), "Ensure ffmpeg is installed and outDir is writable; run doctor.");
      }
    },
  });

  add({
    name: "publish_plan",
    description: "Prepare a publish package for the current scene (never uploads): profile check, metadata/chapters/hashtags, ranked thumbnail PNGs written to disk, A/B variants, and a dry-run upload manifest when filePath is given.",
    inputSchema: z.object({
      profile: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      hashtags: z.array(z.string()).optional(),
      lang: z.string().optional(),
      times: z.array(z.number().min(0)).max(16).optional(),
      hooks: z.array(z.string()).max(8).optional(),
      filePath: z.string().optional(),
      thumbnailWidth: z.number().int().min(64).max(1920).optional(),
      outDir: z.string().optional(),
    }),
    execute: async (_p, input) => {
      const profileId = input.profile ?? "shorts";
      let profile;
      try { profile = getProfile(profileId); }
      catch (e) {
        throw new ToolError("UNKNOWN_PROFILE", e instanceof Error ? e.message : String(e), `Available profiles: ${Object.keys(EXPORT_PROFILES).join(", ")}`);
      }
      const metadata = generateMetadata(P.scene, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.hashtags !== undefined ? { hashtags: input.hashtags } : {}),
        ...(input.lang !== undefined ? { lang: input.lang } : {}),
      });
      const duration = Math.max(0.1, P.scene.duration);
      const markerTimes = [...new Set(P.scene.markers.map((m) => m.t))].filter((t) => Number.isFinite(t) && t >= 0).slice(0, 16);
      const times = input.times && input.times.length ? input.times : markerTimes.length ? markerTimes : [0.2, 0.5, 0.8].map((f) => Math.round(duration * f * 100) / 100);
      const outDir = resolve(P.workDir, input.outDir ?? "publish");
      await mkdir(outDir, { recursive: true });
      const thumbWidth = input.thumbnailWidth ?? 360;
      const thumbHeight = Math.max(1, Math.round((thumbWidth * profile.height) / Math.max(1, profile.width)));
      const ranked = pickThumbnails(P.scene, times.map((t) => Math.min(Math.max(0, t), Math.max(0, duration - 0.001))), { width: thumbWidth, height: thumbHeight, count: 3 });
      const thumbnails: Array<{ t: number; score: number; breakdown: { edge: number; subject: number; contrast: number }; path: string }> = [];
      for (let i = 0; i < ranked.length; i++) {
        const cand = ranked[i]!;
        const path = join(outDir, `thumbnail-${i}.png`);
        await writeFile(path, cand.png);
        thumbnails.push({ t: cand.t, score: cand.score, breakdown: cand.breakdown, path });
      }
      const variants = input.hooks?.length ? generateVariants(P.scene, input.hooks, times) : [];
      let uploadDryRun: Awaited<ReturnType<typeof DryRunUploadAdapter.dryRun>> | null = null;
      if (input.filePath !== undefined) {
        uploadDryRun = await DryRunUploadAdapter.dryRun({
          profileId: profile.id, filePath: input.filePath,
          title: metadata.title, description: metadata.description, tags: metadata.hashtags,
        });
      }
      return {
        profile: { id: profile.id, name: profile.name, width: profile.width, height: profile.height, fps: profile.fps, container: profile.container },
        metadata,
        thumbnails,
        variants,
        uploadDryRun,
        note: "Dry-run only: no network upload was performed; pass runtime credentials to your own uploader.",
      };
    },
  });

  add({
    name: "review_gate",
    description: "Approval gate + review comments (collab): scores the current scene QA, applies minScore/maxErrors thresholds, lists open comments, and optionally applies their suggested patches transactionally.",
    inputSchema: z.object({
      comments: z.array(COMMENT_SCHEMA).optional(),
      score: z.number().min(0).max(100).optional(),
      minScore: z.number().min(0).max(100).optional(),
      maxErrors: z.number().int().min(0).optional(),
      applyCommentPatches: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      const comments = parseComments(JSON.stringify(input.comments ?? []));
      const open = comments.filter((c) => c.status === "open");
      const issues = lintScene(P.scene);
      const score = input.score ?? scoreScene(P.scene).score;
      const gate = approvalGate(issues, score, { minScore: input.minScore ?? 80, maxErrors: input.maxErrors ?? 0 });
      const ops = commentPatches(comments);
      let appliedCommentPatches = false;
      if (input.applyCommentPatches && ops.length) {
        try {
          // Apply patch ops to a clone first; only touch the project if valid.
          const patched = parseScene(applyPatch(cloneScene(P.scene) as unknown as Record<string, unknown>, ops as PatchOp[]));
          snapshot(P);
          P.scene = patched;
          appliedCommentPatches = true;
        } catch (e) {
          throw new ToolError("PATCH_FAILED", e instanceof Error ? e.message : String(e), "Fix comment suggestedPatch ops against the current scene, or apply them with apply_patch.");
        }
      }
      return {
        approved: gate.approved,
        reasons: gate.reasons,
        score,
        errorCount: issues.filter((i) => i.severity === "error").length,
        openComments: open.map((c) => c.id),
        patchCount: ops.length,
        appliedCommentPatches,
      };
    },
  });

  add({
    name: "semantic_merge",
    description: "Three-way semantic merge (collab) of named scene states (current/checkpoint/branch) by node/array id + track time overlap, returning typed conflicts; optionally applies the merged scene.",
    inputSchema: z.object({
      base: z.string().min(1),
      ours: z.string().min(1).optional(),
      theirs: z.string().min(1),
      apply: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      const base = resolveNamedScene(P, input.base);
      const ours = resolveNamedScene(P, input.ours ?? "current");
      const theirs = resolveNamedScene(P, input.theirs);
      const { merged, conflicts } = semanticMerge(cloneScene(base), cloneScene(ours), cloneScene(theirs));
      let mergedScene: SceneDocument;
      try { mergedScene = parseScene(merged); }
      catch (e) { throw new ToolError("MERGE_INVALID", e instanceof Error ? e.message : String(e), "Check the merged branches' scene versions and retry with valid scenes."); }
      let applied = false;
      if (input.apply) {
        snapshot(P);
        P.scene = mergedScene;
        applied = true;
      }
      return {
        applied,
        conflictCount: conflicts.length,
        conflicts: conflicts.map((c) => ({ code: c.code, path: c.path, detail: c.detail })),
        summary: { duration: mergedScene.duration, nodes: mergedScene.nodes.length, tracks: mergedScene.tracks.length, dialogue: mergedScene.dialogue.length },
      };
    },
  });

  return executor;
}
