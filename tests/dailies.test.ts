import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFullExecutor, type ToolExecutor } from "@animatic/agent";

async function setupScene(): Promise<{ exec: ToolExecutor; workDir: string }> {
  const workDir = await mkdtemp(join(tmpdir(), "animatic-dailies-"));
  const exec = createFullExecutor(workDir);
  expect((await exec.execute("create_project", { name: "daily-take", width: 320, height: 180, fps: 8, background: "#22304a" })).ok).toBe(true);
  expect((await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 160, y: 165, height: 120 })).ok).toBe(true);
  expect((await exec.execute("add_dialogue", { character: "hero", text: "Hello there, welcome in.", emotion: "happy", engine: "formant" })).ok).toBe(true);
  return { exec, workDir };
}

describe("run_dailies (v4 P9)", () => {
  it("QCs a batch: preview+sheet for the good take, fix verdict for lint-bad, error for missing file", async () => {
    const { exec, workDir } = await setupScene();
    await writeFile(join(workDir, "take-good.json"), JSON.stringify(exec.project.scene, null, 2));
    const bad = JSON.parse(JSON.stringify(exec.project.scene)) as Record<string, unknown>;
    // Truncated duration vs dialogue/tracks end -> av-length-mismatch lint error.
    bad["duration"] = 0.1;
    await writeFile(join(workDir, "take-bad.json"), JSON.stringify(bad, null, 2));

    const res = await exec.execute("run_dailies", {
      scenes: ["take-good.json", "take-bad.json", "take-missing.json"],
      outDir: "dailies-out",
      width: 160,
      height: 90,
      fps: 8,
      minScore: 0,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const r = res.result as {
      outDir: string;
      counts: Record<string, number>;
      takes: Array<{ id: string; verdict: string; sgs: number | null; mp4?: string; sheet?: string; lintErrors: number }>;
      reportPath: string;
      indexPath: string;
    };
    expect(r.takes).toHaveLength(3);
    expect(r.counts["error"]).toBe(1);
    const good = r.takes.find((t) => t.id === "take-good")!;
    expect(good.verdict === "select" || good.verdict === "review").toBe(true);
    expect(good.sgs).not.toBeNull();
    expect(good.mp4 && existsSync(join(workDir, r.outDir, good.mp4))).toBe(true);
    expect(good.sheet && existsSync(join(workDir, r.outDir, good.sheet))).toBe(true);
    const badTake = r.takes.find((t) => t.id === "take-bad")!;
    expect(badTake.verdict).toBe("fix");
    expect(badTake.lintErrors).toBeGreaterThan(0);
    const missing = r.takes.find((t) => t.id === "take-missing")!;
    expect(missing.verdict).toBe("error");
    expect(existsSync(r.reportPath)).toBe(true);
    expect(existsSync(r.indexPath)).toBe(true);
    const html = await readFile(r.indexPath, "utf8");
    expect(html).toContain("take-good");
    expect(html).toContain("Animatic Dailies");
    const report = JSON.parse(await readFile(r.reportPath, "utf8")) as { takes: unknown[] };
    expect(report.takes).toHaveLength(3);
  }, 300000);

  it("defaults to the current scene and can skip renders", async () => {
    const { exec, workDir } = await setupScene();
    const res = await exec.execute("run_dailies", { outDir: "dailies-current", renderPreviews: false, minScore: 0 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const r = res.result as { takes: Array<{ id: string; mp4?: string }>; counts: Record<string, number> };
    expect(r.takes).toHaveLength(1);
    expect(r.takes[0]!.mp4).toBeUndefined();
    expect(existsSync(join(workDir, "dailies-current", "index.html"))).toBe(true);
  }, 300000);

  it("rejects an empty scenes list", async () => {
    const { exec } = await setupScene();
    const res = await exec.execute("run_dailies", { scenes: [] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("VALIDATION");
  });
});
