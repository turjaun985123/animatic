import type { PatchOp, SceneDocument } from "@animatic/core";
import { lintScene, type QAIssue } from "./qa.js";
import { findNodePath } from "./perceive.js";
import type { ToolExecutor } from "./tools.js";

export interface QualityScore { score: number; errors: number; warnings: number; infos: number }
export function scoreIssues(issues: QAIssue[]): QualityScore {
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const infos = issues.filter((i) => i.severity === "info").length;
  const score = Math.max(0, Math.min(100, Math.round(100 - errors * 15 - warnings * 3 - infos * 0.5)));
  return { score, errors, warnings, infos };
}
export function scoreScene(scene: SceneDocument): QualityScore & { issues: QAIssue[] } {
  const issues = lintScene(scene);
  return { ...scoreIssues(issues), issues };
}
export interface RepairCandidate { rationale: string; ops: PatchOp[]; rank: number }
/** Ranked candidate patches for an issue (deterministic, machine-actionable). */
export function candidatePatches(issue: QAIssue, scene: SceneDocument): RepairCandidate[] {
  const out: RepairCandidate[] = [];
  if (issue.suggestedPatch?.length) out.push({ rationale: "Apply lint-suggested patch", ops: issue.suggestedPatch, rank: 1 });
  const W = scene.settings.width, H = scene.settings.height;
  if (issue.code === "offscreen-character" && issue.node) {
    const p = findNodePath(scene, issue.node);
    if (p) {
      out.push({
        rationale: "Move character node to frame center-left",
        ops: [
          { op: "replace", path: `${p}/transform/x`, value: Math.round(W * 0.35) },
          { op: "replace", path: `${p}/transform/y`, value: Math.round(H * 0.82) },
        ],
        rank: 2,
      });
    }
  }
  if (issue.code === "dialogue-overlap" && issue.node) {
    const sorted = [...scene.dialogue].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!, cur = sorted[i]!;
      const prevEnd = prev.end ?? prev.start + 2;
      if (cur.start < prevEnd && cur.character === issue.node) {
        const idx = scene.dialogue.findIndex((d) => d.id === cur.id);
        if (idx >= 0) {
          out.push({
            rationale: `Shift overlapping ${cur.character} line to ${prevEnd.toFixed(2)}s`,
            ops: [{ op: "replace", path: `/dialogue/${idx}/start`, value: Math.round((prevEnd + 0.2) * 100) / 100 }],
            rank: 2,
          });
        }
        break;
      }
    }
  }
  if (issue.code === "text-too-small" && issue.node) {
    const p = findNodePath(scene, issue.node);
    if (p) out.push({ rationale: "Raise font size to readable 18", ops: [{ op: "replace", path: `${p}/fontSize`, value: 18 }], rank: 2 });
  }
  if (issue.code === "text-safe-area" && issue.node) {
    const p = findNodePath(scene, issue.node);
    if (p) {
      out.push({
        rationale: "Move text inside the 5% safe area",
        ops: [
          { op: "replace", path: `${p}/transform/x`, value: Math.round(W * 0.5) },
          { op: "replace", path: `${p}/transform/y`, value: Math.round(H * 0.88) },
        ],
        rank: 2,
      });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}
export interface RepairLogEntry { iteration: number; code: string; candidate: number; kept: boolean; scoreBefore: number; scoreAfter: number; rationale: string }
export interface SelfRepairResult { finalScore: QualityScore; iterations: number; log: RepairLogEntry[]; fixedCodes: string[] }
/**
 * Transactional self-repair: for each error issue (ranked), try candidate
 * patches in order — keep only if the composite score improves and the
 * error does not regress; otherwise roll back via executor undo.
 */
export async function selfRepair(executor: ToolExecutor, opts: { maxIterations?: number; maxToolCalls?: number } = {}): Promise<SelfRepairResult> {
  const maxIter = opts.maxIterations ?? 12;
  const log: RepairLogEntry[] = [];
  const fixedCodes: string[] = [];
  let iterations = 0;
  let toolCalls = 0;
  const maxCalls = opts.maxToolCalls ?? 200;
  while (iterations < maxIter && toolCalls < maxCalls) {
    const scene = executor.project.scene;
    const issues = lintScene(scene);
    const current = scoreIssues(issues);
    const errors = issues.filter((i) => i.severity === "error");
    if (!errors.length) break;
    let progressed = false;
    for (const issue of errors) {
      if (iterations >= maxIter || toolCalls >= maxCalls) break;
      const candidates = candidatePatches(issue, scene);
      let keptAny = false;
      for (let ci = 0; ci < candidates.length; ci++) {
        const cand = candidates[ci]!;
        iterations++; toolCalls++;
        const before = scoreIssues(lintScene(executor.project.scene));
        const applied = await executor.execute("apply_patch", { ops: cand.ops });
        toolCalls++;
        if (!applied.ok) {
          log.push({ iteration: iterations, code: issue.code, candidate: ci, kept: false, scoreBefore: before.score, scoreAfter: before.score, rationale: `${cand.rationale} (patch rejected)` });
          continue;
        }
        const afterIssues = lintScene(executor.project.scene);
        const after = scoreIssues(afterIssues);
        const regressed = after.errors > before.errors;
        const improved = after.score > before.score && !regressed;
        log.push({ iteration: iterations, code: issue.code, candidate: ci, kept: improved, scoreBefore: before.score, scoreAfter: after.score, rationale: cand.rationale });
        if (improved) {
          keptAny = true;
          progressed = true;
          if (!fixedCodes.includes(issue.code)) fixedCodes.push(issue.code);
          break;
        }
        await executor.execute("undo", {});
        toolCalls++;
      }
      if (keptAny) break; // re-lint from top after a kept fix
    }
    if (!progressed) break;
  }
  const finalScore = scoreIssues(lintScene(executor.project.scene));
  return { finalScore, iterations, log, fixedCodes };
}
