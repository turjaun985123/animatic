import { readFile } from "node:fs/promises";

export interface TraceSummary {
  entries: number;
  steps: Record<string, number>;
  toolCalls: number;
  llmCalls: number;
  patches: number;
  qaScores: Array<{ iteration: number; issues: number }>;
  wallMsByStep: Record<string, number>;
  totalWallMs: number;
  firstAt?: number;
  lastAt?: number;
}
/** Summarize a run.jsonl log (tool calls, LLM calls, patches, QA iterations, timings). */
export function summarizeRunLogText(text: string): TraceSummary {
  const steps: Record<string, number> = {};
  const wallMsByStep: Record<string, number> = {};
  let entries = 0, toolCalls = 0, llmCalls = 0, patches = 0;
  const qaScores: TraceSummary["qaScores"] = [];
  let firstAt: number | undefined, lastAt: number | undefined;
  let prevAt: number | undefined;
  let prevStep = "";
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try { entry = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
    entries++;
    const step = String(entry["step"] ?? "unknown");
    steps[step] = (steps[step] ?? 0) + 1;
    if (step === "tool") toolCalls++;
    if (step.startsWith("llm")) llmCalls++;
    if (step === "patch") patches++;
    if (step === "lint") {
      const issues = entry["issues"];
      qaScores.push({ iteration: Number(entry["iteration"] ?? 0), issues: Array.isArray(issues) ? issues.length : 0 });
    }
    const at = typeof entry["at"] === "number" ? (entry["at"] as number) : undefined;
    if (at !== undefined) {
      if (firstAt === undefined) firstAt = at;
      lastAt = at;
      if (prevAt !== undefined && prevStep) wallMsByStep[prevStep] = (wallMsByStep[prevStep] ?? 0) + Math.max(0, at - prevAt);
      prevAt = at; prevStep = step;
    }
  }
  return {
    entries, steps, toolCalls, llmCalls, patches, qaScores, wallMsByStep,
    totalWallMs: firstAt !== undefined && lastAt !== undefined ? lastAt - firstAt : 0,
    firstAt, lastAt,
  };
}
export async function summarizeRunLog(path: string): Promise<TraceSummary> {
  return summarizeRunLogText(await readFile(path, "utf8"));
}
export function formatTraceReport(summary: TraceSummary): string {
  const lines = [
    `entries=${summary.entries} toolCalls=${summary.toolCalls} llmCalls=${summary.llmCalls} patches=${summary.patches} totalWall=${(summary.totalWallMs / 1000).toFixed(1)}s`,
    `steps: ${Object.entries(summary.steps).map(([k, v]) => `${k}=${v}`).join(" ")}`,
  ];
  if (summary.qaScores.length) lines.push(`qa issues per iteration: ${summary.qaScores.map((q) => `#${q.iteration}:${q.issues}`).join(" ")}`);
  const wall = Object.entries(summary.wallMsByStep).sort((a, b) => b[1] - a[1]);
  if (wall.length) lines.push(`slowest steps: ${wall.slice(0, 5).map(([k, v]) => `${k}=${(v / 1000).toFixed(1)}s`).join(" ")}`);
  return lines.join("\n");
}
