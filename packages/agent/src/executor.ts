/**
 * Complete agent tool surface (single source of truth): every executor used
 * by the CLI, API, MCP server, planner and generated schema docs goes through
 * `createFullExecutor`, so all tools stay in sync everywhere.
 */
import { createExecutor, type ToolExecutor } from "./tools.js";
import { registerPlannerTools } from "./planner.js";
import { registerV2Tools } from "./toolsV2.js";
import { registerAudioTools } from "./audioTools.js";
import { registerPipelineTools } from "./toolsPipeline.js";
import { registerStudioGradeTools } from "./toolsStudioGrade.js";
import { registerCharacterTools } from "./toolsCharacter.js";
import { registerLookTools } from "./toolsLook.js";
import { registerCraftTools } from "./toolsCraft.js";
import { registerPartStudioTools } from "./toolsPartStudio.js";
import { registerCinematicTools } from "./toolsCinematic.js";
import { registerDailiesTools } from "./toolsDailies.js";

/** Register every tool family (v1 base + planner + v2 + audio + v3 pipeline + v4 studio grade/character/look/craft/part studio/cinematic) onto an executor. */
export function registerAllTools<T extends ToolExecutor>(executor: T): T {
  registerPlannerTools(executor);
  registerV2Tools(executor);
  registerAudioTools(executor);
  registerPipelineTools(executor);
  registerStudioGradeTools(executor);
  registerCharacterTools(executor);
  registerLookTools(executor);
  registerCraftTools(executor);
  registerPartStudioTools(executor);
  registerCinematicTools(executor);
  registerDailiesTools(executor);
  return executor;
}

/** Create an executor with the complete tool surface. */
export function createFullExecutor(workDir?: string): ToolExecutor {
  return registerAllTools(createExecutor(workDir));
}
