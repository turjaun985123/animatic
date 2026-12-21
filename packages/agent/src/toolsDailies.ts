/**
 * v4 Phase 9 — dailies tool: batch QC + review renders over scene files
 * (or the current project scene), producing mp4 previews, contact sheets,
 * dailies-report.json and an index.html review page.
 */
import { relative, resolve } from "node:path";
import { z } from "zod";
import { runDailies } from "./dailies.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

export function registerDailiesTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "run_dailies",
    description: "Run dailies over scene takes: for each scene file (or the current scene when scenes is omitted) run lint + Studio Grade, render a low-res preview MP4 and contact sheet, and write dailies-report.json + index.html into outDir. Verdicts: select (SGS>=85/certified), review (clean, at/above minScore), fix (lint/render/below-min), error (unloadable take). One bad take never sinks the batch.",
    inputSchema: z.object({
      scenes: z.array(z.string().min(1)).min(1).max(50).optional(),
      outDir: z.string().optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      fps: z.number().positive().optional(),
      minScore: z.number().min(0).max(100).optional(),
      renderPreviews: z.boolean().optional(),
    }),
    execute: async (_p, input) => {
      const outDir = resolve(P.workDir, input.outDir ?? "dailies");
      const report = await runDailies(input.scenes ?? [], {
        outDir,
        workDir: P.workDir,
        currentScene: P.scene,
        ...(input.width !== undefined ? { width: input.width } : {}),
        ...(input.height !== undefined ? { height: input.height } : {}),
        ...(input.fps !== undefined ? { fps: input.fps } : {}),
        ...(input.minScore !== undefined ? { minScore: input.minScore } : {}),
        ...(input.renderPreviews !== undefined ? { renderPreviews: input.renderPreviews } : {}),
      });
      return {
        ...report,
        outDir: relative(P.workDir, outDir) || ".",
        reportPath: resolve(outDir, "dailies-report.json"),
        indexPath: resolve(outDir, "index.html"),
      };
    },
  });

  return executor;
}
