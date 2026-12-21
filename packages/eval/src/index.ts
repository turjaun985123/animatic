import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExecutor, PlannerLoop, HeuristicLLMClient, MockLLMClient, scoreScene, type LLMClient } from "@animatic/agent";

export interface EvalBrief { id: string; category: string; brief: string; aspect?: string }
export interface EvalResult {
  id: string; category: string; score: number; passed: boolean;
  durationSec: number; toolCalls: number; topIssues: string[]; dialogueCount: number;
}
export interface EvalReport {
  total: number; passRate: number; meanScore: number;
  results: EvalResult[];
  failureCategories: Record<string, number>;
  generatedBy: string;
}
export async function loadBriefs(dir: string): Promise<EvalBrief[]> {
  // Frozen suites (eval/briefs-v3-frozen, eval/briefs-v4-hard) carry a
  // SHA-256 manifest.json that is not a brief.
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json") && f !== "manifest.json").sort();
  const briefs: EvalBrief[] = [];
  for (const f of files) {
    const data = JSON.parse(await readFile(join(dir, f), "utf8")) as EvalBrief;
    briefs.push(data);
  }
  return briefs;
}
export interface RunEvalOptions {
  briefs: EvalBrief[];
  llmFactory?: () => LLMClient;
  workDir?: string;
  passThreshold?: number;
}
export async function runEval(opts: RunEvalOptions): Promise<EvalReport> {
  const threshold = opts.passThreshold ?? 80;
  const results: EvalResult[] = [];
  const failureCategories: Record<string, number> = {};
  for (const brief of opts.briefs) {
    const work = opts.workDir ? join(opts.workDir, brief.id) : await mkdtemp(join(tmpdir(), `animatic-eval-${brief.id}-`));
    const executor = createExecutor(work);
    const llm = opts.llmFactory ? opts.llmFactory() : new HeuristicLLMClient();
    const t0 = Date.now();
    let score = 0;
    let topIssues: string[] = [];
    let dialogueCount = 0;
    let toolCalls = 0;
    try {
      const loop = new PlannerLoop(llm, executor);
      const result = await loop.run(brief.brief, { workDir: work, maxIterations: 1, aspect: brief.aspect, logPath: join(work, "run.jsonl") });
      dialogueCount = result.scene.dialogue.length;
      toolCalls = result.toolCalls ?? 0;
      const scored = scoreScene(result.scene);
      score = scored.score;
      topIssues = scored.issues.slice(0, 5).map((i) => i.code);
      for (const code of topIssues) failureCategories[code] = (failureCategories[code] ?? 0) + 1;
    } catch (e) {
      score = 0;
      topIssues = [`planner-error: ${e instanceof Error ? e.message.slice(0, 80) : String(e)}`];
      failureCategories["planner-error"] = (failureCategories["planner-error"] ?? 0) + 1;
    }
    results.push({
      id: brief.id, category: brief.category, score,
      passed: score >= threshold && dialogueCount >= 0,
      durationSec: (Date.now() - t0) / 1000, toolCalls, topIssues, dialogueCount,
    });
  }
  const passRate = results.length ? results.filter((r) => r.passed).length / results.length : 0;
  const meanScore = results.length ? results.reduce((a, r) => a + r.score, 0) / results.length : 0;
  return { total: results.length, passRate, meanScore, results, failureCategories, generatedBy: "animatic-eval" };
}
export interface EvalRegression { id: string; before: number; after: number; delta: number }
export function compareEvalReports(baseline: EvalReport, current: EvalReport): { regressions: EvalRegression[]; passRateDelta: number; meanScoreDelta: number } {
  const baseById = new Map(baseline.results.map((r) => [r.id, r.score]));
  const regressions: EvalRegression[] = [];
  for (const r of current.results) {
    const before = baseById.get(r.id);
    if (before === undefined) continue;
    const delta = r.score - before;
    if (delta < -5) regressions.push({ id: r.id, before, after: r.score, delta });
  }
  return {
    regressions,
    passRateDelta: current.passRate - baseline.passRate,
    meanScoreDelta: current.meanScore - baseline.meanScore,
  };
}
export { MockLLMClient };

export * from "./sgs.js";
