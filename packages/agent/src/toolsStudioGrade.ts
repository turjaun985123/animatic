import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { parseScene, type SceneDocument } from "@animatic/core";
import { ToolError } from "./actions.js";
import { scoreStudioGrade, SGS_DIMENSIONS } from "./sgs.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

const CriticScoreSchema = z.object({
  source: z.string().min(1),
  scores: z.record(z.string(), z.number().min(0).max(100)),
});

/** v4 Studio Grade Score tool — deterministic breakdown + actionable suggestions. */
export function registerStudioGradeTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);
  add({
    name: "score_studio_grade",
    description: "Score a scene with the deterministic Studio Grade Score (SGS 0–100): 9 weighted subscores (character, acting, motion craft, visual finish, lip-sync/voice, cinematography/editing, story/pacing, sound, technical), QA + determinism checks, certification flags and actionable tool suggestions. Reads the current scene unless scene/path is passed; optional critic panel scores blend 60/40 with code metrics.",
    inputSchema: z.object({
      scene: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
      path: z.string().min(1).optional(),
      times: z.array(z.number().min(0)).max(12).optional(),
      critic: CriticScoreSchema.optional(),
      lint: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      let scene: SceneDocument;
      let source: "current" | "inline" | "path" = "current";
      try {
        if (input.path !== undefined) {
          let text: string;
          try { text = await readFile(resolve(P.workDir, input.path), "utf8"); }
          catch { throw new ToolError("NOT_FOUND", `Scene file "${input.path}" could not be read`, "Check the path relative to the project workDir."); }
          scene = parseScene(JSON.parse(text));
          source = "path";
        } else if (input.scene !== undefined) {
          const raw = typeof input.scene === "string" ? JSON.parse(input.scene) : input.scene;
          scene = parseScene(raw);
          source = "inline";
        } else {
          scene = P.scene;
        }
      } catch (e) {
        if (e instanceof ToolError) throw e;
        throw new ToolError("SCENE_INVALID", `Scene is not a valid v2/v3 scene document: ${e instanceof Error ? e.message : String(e)}`, "Pass a scene created by save_scene/create_project, or omit scene to score the current project.");
      }
      if (input.critic) {
        const unknown = Object.keys(input.critic.scores).filter((k) => !(SGS_DIMENSIONS as string[]).includes(k));
        if (unknown.length) {
          throw new ToolError("CRITIC_UNKNOWN_DIMENSION", `Unknown critic dimension(s): ${unknown.join(", ")}`, `Valid dimensions: ${SGS_DIMENSIONS.join(", ")}.`);
        }
      }
      const report = scoreStudioGrade(scene, {
        ...(input.critic ? { critic: input.critic } : {}),
        ...(input.times ? { times: input.times } : {}),
        ...(input.lint !== undefined ? { lint: input.lint } : {}),
      });
      return { ...report, source, scene: { name: scene.name, version: scene.version, width: scene.settings.width, height: scene.settings.height, fps: scene.settings.fps, duration: scene.duration } };
    },
  });
  return executor;
}
