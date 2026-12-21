#!/usr/bin/env tsx
/**
 * Benchmark harness runner.
 *   npx tsx tools/run-bench.ts [--write] [--compare] [--scale 0.2] [--tolerance 0.35]
 * --write     : store results to bench/results/baseline.json
 * --compare   : compare against baseline.json, exit 1 if any benchmark regressed
 *               beyond --tolerance (default 0.25; CI uses 0.35 for runner noise)
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runBench, compareBaseline, type BenchResult } from "@animatic/bench";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "bench", "results", "baseline.json");
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const scaleIdx = args.indexOf("--scale");
  const scale = scaleIdx >= 0 ? Number(args[scaleIdx + 1] ?? 1) : 1;
  const report = runBench({ scale });
  console.log(`machine: ${report.machine.platform}/${report.machine.arch} node=${report.machine.node} cores=${report.machine.cores} rss=${report.rssMB}MB`);
  for (const r of report.results) {
    console.log(`${r.kind.padEnd(5)} ${r.name.padEnd(18)} ${r.opsPerSec.toFixed(1).padStart(12)} ops/s  ${r.msPerOp.toFixed(3)} ms/op  ${r.detail ?? ""}`);
  }
  if (args.includes("--write")) {
    await mkdir(dirname(baselinePath), { recursive: true });
    await writeFile(baselinePath, JSON.stringify(report, null, 2) + "\n");
    console.log(`baseline written: ${baselinePath}`);
  }
  if (args.includes("--compare")) {
    const tolIdx = args.indexOf("--tolerance");
    const tolerance = tolIdx >= 0 ? Number(args[tolIdx + 1] ?? 0.25) : 0.25;
    const baseline = JSON.parse(await readFile(baselinePath, "utf8")) as { results: BenchResult[] };
    const regressions = compareBaseline(report.results, baseline.results, tolerance);
    if (regressions.length) {
      console.error(`REGRESSIONS (${regressions.length}, tolerance ${(tolerance * 100).toFixed(0)}%):`);
      for (const r of regressions) console.error(`  ${r.name}: ${r.baselineOps.toFixed(1)} -> ${r.currentOps.toFixed(1)} ops/s (-${r.dropPct.toFixed(1)}%)`);
      process.exit(1);
    }
    console.log(`no regressions >${(tolerance * 100).toFixed(0)}% vs baseline`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
