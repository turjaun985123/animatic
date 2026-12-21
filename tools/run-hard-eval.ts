#!/usr/bin/env tsx
/**
 * Hard-eval runner over the frozen 300-brief suite (eval/briefs-v4-hard).
 *   npx tsx tools/run-hard-eval.ts [--per-category N] [--all] [--out path]
 *
 * Default: stratified sample (first N briefs per category, N=3 -> 30 briefs).
 * Voice is pinned to the formant synth (ANIMATIC_VOICE=formant) so the run is
 * deterministic and offline; the Kokoro path is covered by tests/kokoro.test.ts.
 * Writes the EvalReport JSON (+ per-category summary on stdout).
 */
process.env["ANIMATIC_VOICE"] = "formant";

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBriefs, runEval, type EvalBrief } from "@animatic/eval";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const pcIdx = args.indexOf("--per-category");
  const perCategory = all ? Infinity : pcIdx >= 0 ? Number(args[pcIdx + 1] ?? 3) : 3;
  const outIdx = args.indexOf("--out");
  const outPath = outIdx >= 0
    ? join(root, args[outIdx + 1] ?? "")
    : join(root, "eval", "briefs-v4-hard", "results", all ? "eval-report.json" : "sample-report.json");

  const allBriefs = await loadBriefs(join(root, "eval", "briefs-v4-hard"));
  const kept: EvalBrief[] = [];
  const taken = new Map<string, number>();
  for (const b of allBriefs) {
    const n = taken.get(b.category) ?? 0;
    if (n < perCategory) { kept.push(b); taken.set(b.category, n + 1); }
  }
  console.log(`hard-eval: ${kept.length}/${allBriefs.length} briefs (per-category=${all ? "all" : perCategory}, voice=formant)`);
  const report = await runEval({ briefs: kept, workDir: "/tmp/opencode/hard-eval-work" });
  const byCategory = new Map<string, { total: number; passed: number; scoreSum: number }>();
  for (const r of report.results) {
    const c = byCategory.get(r.category) ?? { total: 0, passed: 0, scoreSum: 0 };
    c.total++; if (r.passed) c.passed++; c.scoreSum += r.score;
    byCategory.set(r.category, c);
  }
  for (const [cat, c] of [...byCategory.entries()].sort()) {
    console.log(`  ${cat.padEnd(18)} pass ${c.passed}/${c.total} meanScore=${(c.scoreSum / c.total).toFixed(1)}`);
  }
  console.log(`total=${report.total} passRate=${report.passRate.toFixed(2)} meanScore=${report.meanScore.toFixed(1)}`);
  console.log("failureCategories:", JSON.stringify(report.failureCategories));
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`report written: ${outPath}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
