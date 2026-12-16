#!/usr/bin/env tsx
/**
 * Eval harness runner: npx tsx tools/run-eval.ts [--write] [--limit N]
 * Writes eval/results/report.json; compares with previous report as regression check.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBriefs, runEval, compareEvalReports, type EvalReport } from "@animatic/eval";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 ? Number(args[limitIdx + 1] ?? 0) : 0;
  let briefs = await loadBriefs(join(root, "eval", "briefs"));
  if (limit > 0) briefs = briefs.slice(0, limit);
  const report = await runEval({ briefs, workDir: join(root, "eval", "results", "work") });
  console.log(`total=${report.total} passRate=${report.passRate.toFixed(2)} meanScore=${report.meanScore.toFixed(1)}`);
  console.log("failure categories:", JSON.stringify(report.failureCategories));
  const reportPath = join(root, "eval", "results", "report.json");
  let regressions: ReturnType<typeof compareEvalReports> | null = null;
  try {
    const prev = JSON.parse(await readFile(reportPath, "utf8")) as EvalReport;
    regressions = compareEvalReports(prev, report);
    if (regressions.regressions.length) {
      console.error(`REGRESSIONS: ${regressions.regressions.map((r) => `${r.id} ${r.before}->${r.after}`).join(", ")}`);
    } else {
      console.log(`no regressions (passRate Δ ${regressions.passRateDelta.toFixed(2)}, meanScore Δ ${regressions.meanScoreDelta.toFixed(1)})`);
    }
  } catch { /* first run: no baseline */ }
  if (args.includes("--write")) {
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
    console.log(`report written: ${reportPath}`);
  }
  if (regressions && regressions.regressions.length) process.exit(1);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
