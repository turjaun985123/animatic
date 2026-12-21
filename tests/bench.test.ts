import { describe, it, expect } from "vitest";
import { runBench, compareBaseline, microBenchmarks, type BenchResult } from "@animatic/bench";

describe("benchmark harness", () => {
  it("micro benchmarks produce finite positive throughput (scale=0.05)", () => {
    const results = microBenchmarks(0.05);
    expect(results.length).toBeGreaterThanOrEqual(5);
    for (const r of results) {
      expect(Number.isFinite(r.opsPerSec)).toBe(true);
      expect(r.opsPerSec).toBeGreaterThan(0);
      expect(r.msPerOp).toBeGreaterThan(0);
    }
    expect(results.map((r) => r.name)).toContain("fft1024");
    expect(results.map((r) => r.name)).toContain("ikTwoBone");
    expect(results.map((r) => r.name)).toContain("skiaDrawStudioChar");
    expect(results.map((r) => r.name)).toContain("skiaDrawLookV3");
    expect(results.map((r) => r.name)).toContain("postfxStackV3");
    expect(results.map((r) => r.name)).toContain("skiaDrawCraft");
    expect(results.map((r) => r.name)).toContain("craftTextureComposite");
    expect(results.map((r) => r.name)).toContain("overlapPolish");
    expect(results.map((r) => r.name)).toContain("projectMatrix25D");
    expect(results.map((r) => r.name)).toContain("scene25dEval");
    expect(results.map((r) => r.name)).toContain("skiaDrawPartKit");
    expect(results.map((r) => r.name)).toContain("microPerformanceGen");
    expect(results.map((r) => r.name)).toContain("actingScore16");
    expect(results.map((r) => r.name)).toContain("cinematicPlan");
    expect(results.map((r) => r.name)).toContain("craftTextureDelivery");
  });
  it("compareBaseline detects regressions and ignores improvements", () => {
    const baseline: BenchResult[] = [{ name: "x", kind: "micro", opsPerSec: 1000, msPerOp: 1 }];
    const regressed: BenchResult[] = [{ name: "x", kind: "micro", opsPerSec: 600, msPerOp: 1.6 }];
    const improved: BenchResult[] = [{ name: "x", kind: "micro", opsPerSec: 1200, msPerOp: 0.8 }];
    expect(compareBaseline(regressed, baseline, 0.25).length).toBe(1);
    expect(compareBaseline(improved, baseline, 0.25)).toEqual([]);
    expect(compareBaseline(regressed, baseline, 0.5)).toEqual([]);
  });
  it("runBench report shape (macro off for speed)", () => {
    const report = runBench({ scale: 0.05, macro: false });
    expect(report.machine.cores).toBeGreaterThan(0);
    expect(report.rssMB).toBeGreaterThan(0);
    expect(report.results.length).toBeGreaterThanOrEqual(5);
  });
});
