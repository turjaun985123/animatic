import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBriefs } from "@animatic/eval";

describe("loadBriefs (v4 P11)", () => {
  it("skips frozen-suite manifest.json and loads only brief files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "animatic-briefs-"));
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ version: 4, count: 2, entries: [] }));
    await writeFile(join(dir, "hard-001.json"), JSON.stringify({ id: "hard-001", category: "dialogue-duel", brief: "A says hi." }));
    await writeFile(join(dir, "hard-002.json"), JSON.stringify({ id: "hard-002", category: "night-look", brief: "B waves.", aspect: "9:16" }));
    const briefs = await loadBriefs(dir);
    expect(briefs.map((b) => b.id)).toEqual(["hard-001", "hard-002"]);
  });
});
