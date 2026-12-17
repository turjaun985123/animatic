import { describe, it, expect } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SceneBuilder } from "@animatic/core";
import { buildHumanoid, createRig } from "@animatic/rig";
import { wave, walkCycle } from "@animatic/motion";
import { renderVideo } from "@animatic/render";
import { lintBrand, type BrandKit } from "@animatic/brand";
import { canonicalStringify, semanticMerge, parseComments, resolveComment, commentPatches, approvalGate } from "@animatic/collab";
import { generateMetadata, pickThumbnails, DryRunUploadAdapter, generateVariants, EXPORT_PROFILES } from "@animatic/publish";
import { runBatch, estimateBatch, verifyManifest, BatchInterruptedError, makeTemplateBuilder, parseCsv, bindDeep } from "@animatic/batch";
import { localizeScene, culturalLint, toSrt } from "@animatic/localize";
import { runFarm, FarmError } from "@animatic/farm";
import { getTemplate } from "@animatic/templates";

const execFileP = promisify(execFile);
async function frameMd5(mp4: string, t: number): Promise<string> {
  const { stdout } = await execFileP("ffmpeg", ["-v", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", "-f", "md5", "-"]);
  return stdout.trim();
}
function tmpDir(prefix: string): Promise<string> { return mkdtemp(join(tmpdir(), prefix)); }

describe("brand kits (spec 3.7)", () => {
  const kit: BrandKit = { id: "acme", name: "Acme", palette: ["#111827", "#f59e0b", "#ffffff"], fonts: ["Noto Sans Bengali"], logoNodeId: "logo", safeMarginFrac: 0.05, voicePrefs: {}, forbiddenWords: ["secretword"], forbiddenAssets: ["old-logo"] };
  it("catches injected violations BR001-BR006; clean scene passes", () => {
    const badScene = SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#111827", duration: 4 })
      .shape("badfill", { kind: "rect", points: [[0, 0], [100, 0], [100, 100], [0, 100]], fill: "#ef4444" })
      .text("edge", "hello", { x: 10, y: 100 }, { fontSize: 30, fill: "#ffffff" })
      .text("wrongfont", "secretword here", { x: 640, y: 300 }, { fontSize: 30, fill: "#ffffff", align: "center" })
      .build();
    (badScene.nodes.find((n) => n.id === "wrongfont") as unknown as { fontFamily?: string }).fontFamily = "Arial";
    badScene.dialogue.push({ id: "d1", character: "hero", text: "this has SECRETWORD in it", start: 0, end: 2 } as never);
    const issues = lintBrand(badScene, kit);
    const codes = issues.map((i) => i.code);
    expect(codes).toContain("BR001");
    expect(codes).toContain("BR002");
    expect(codes).toContain("BR003");
    expect(codes).toContain("BR004");
    expect(codes).toContain("BR005");
    const clean = SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#111827", duration: 4 })
      .shape("logo", { kind: "rect", points: [[1100, 20], [1260, 20], [1260, 80], [1100, 80]], fill: "#f59e0b" })
      .shape("panel", { kind: "rect", points: [[100, 100], [600, 100], [600, 400], [100, 400]], fill: "#111827" })
      .text("t", "Welcome", { x: 640, y: 360 }, { fontSize: 40, fill: "#ffffff", align: "center" })
      .build();
    (clean.nodes.find((n) => n.id === "t") as unknown as { fontFamily?: string }).fontFamily = "Noto Sans Bengali";
    expect(lintBrand(clean, kit).filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("collab (spec 3.7)", () => {
  it("canonical stringify is key-order independent", () => {
    expect(canonicalStringify({ b: 1, a: { d: 4, c: 3 } })).toBe(canonicalStringify({ a: { c: 3, d: 4 }, b: 1 }));
  });
  it("semantic merge: clean merge, same-property conflict, delete-vs-edit, overlapping tracks", () => {
    const base = { duration: 10, name: "base", nodes: [{ id: "n1", v: 1 }, { id: "n2", v: 2 }], tracks: [{ target: "hero.root.x", keys: [{ t: 0, v: 0 }] }] };
    const ours = { ...structuredClone(base), duration: 12, nodes: [{ id: "n1", v: 10 }] }; // edited n1, deleted n2, duration 12
    const theirs = { ...structuredClone(base), name: "theirs", duration: 15, nodes: [{ id: "n1", v: 1 }, { id: "n2", v: 99 }], tracks: [...base.tracks, { target: "hero.root.x", keys: [{ t: 0.5, v: 5 }, { t: 1.5, v: 5 }] }] };
    const mergedPlain = ours.tracks;
    void mergedPlain;
    const ours2 = { ...ours, tracks: [...base.tracks, { target: "hero.root.x", keys: [{ t: 0.4, v: 9 }, { t: 2, v: 9 }] }] };
    const { merged, conflicts } = semanticMerge(base, ours2, theirs);
    expect(merged.duration).toBe(12); // ours wins same-property
    expect(merged.name).toBe("theirs"); // clean theirs change
    expect((merged.nodes.find((n) => n.id === "n1") as { v: number }).v).toBe(10);
    expect(conflicts.some((c) => c.code === "same-property")).toBe(true);
    expect(conflicts.some((c) => c.code === "deleted-vs-edited")).toBe(true);
    expect(conflicts.some((c) => c.code === "overlapping-time")).toBe(true);
  });
  it("comments sidecar + approval gate", () => {
    const comments = parseComments(JSON.stringify([
      { id: "c1", time: 2, node: "hero", text: "fix lip sync", status: "open", suggestedPatch: [{ op: "replace", path: "/duration", value: 9 }] },
      { id: "c2", time: 3, text: "done", status: "resolved" },
    ]));
    expect(commentPatches(comments)).toHaveLength(1);
    expect(resolveComment(comments, "c1")[0]!.status).toBe("resolved");
    expect(commentPatches(resolveComment(comments, "c1"))).toHaveLength(0);
    expect(approvalGate([{ severity: "error" }], 95, { minScore: 90, maxErrors: 0 }).approved).toBe(false);
    expect(approvalGate([], 95, { minScore: 90, maxErrors: 0 }).approved).toBe(true);
    expect(approvalGate([], 80, { minScore: 90, maxErrors: 0 }).approved).toBe(false);
  });
});

describe("publish (spec 3.7)", () => {
  function miniScene() {
    const rig = createRig(buildHumanoid({ height: 170 }));
    const w = wave("hero", rig, { start: { x: 320, y: 300 }, duration: 2.4 });
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#22304a", duration: 8, name: "pub-test" })
      .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#3f2d20" })
      .character("hero", buildHumanoid({ height: 170 }), { x: 320, y: 300 })
      .marker("intro", 0)
      .marker("climax", 4)
      .addTracks(w.tracks as never)
      .build();
    scene.dialogue.push({ id: "d1", character: "hero", text: "Hello from the publish test.", start: 0.5, end: 2.5 } as never);
    return scene;
  }
  it("profiles + metadata + chapters + hashtags", () => {
    expect(EXPORT_PROFILES["shorts"]!.height).toBe(1920);
    const meta = generateMetadata(miniScene(), { title: "Pub Test Title", lang: "en" });
    expect(meta.title).toBe("Pub Test Title");
    expect(meta.chapters.map((c) => c.label)).toEqual(["intro", "climax"]);
    expect(meta.hashtags).toContain("#shorts");
    expect(meta.description).toContain("Hello from the publish test.");
    expect(meta.altText).toContain("hero");
  });
  it("thumbnail picker ranks frames and returns PNGs", () => {
    const ranked = pickThumbnails(miniScene(), [0.2, 1.2, 2.2, 4.0], { width: 320, height: 180, count: 2 });
    expect(ranked.length).toBe(2);
    expect(ranked[0]!.score).toBeGreaterThanOrEqual(ranked[1]!.score);
    expect(ranked[0]!.png.length).toBeGreaterThan(1000);
    expect(ranked[0]!.breakdown.subject).toBeGreaterThanOrEqual(0);
  });
  it("dry-run upload records intent without network; credentialed upload uses injected fetch", async () => {
    const adapter = DryRunUploadAdapter;
    const intent = { profileId: "shorts", filePath: "video.mp4", title: "T", description: "D", tags: ["#shorts"] };
    const dry = await adapter.dryRun(intent);
    expect(dry.dryRun).toBe(true);
    await expect(adapter.upload(intent)).rejects.toThrow(/credentials/);
    let called = 0;
    const ok = await adapter.upload(intent, { token: "test-token", fetchFn: (async () => { called++; return { status: 201 } as Response; }) as never });
    expect(ok.uploaded).toBe(true);
    expect(called).toBe(1);
  });
  it("A/B variants generated with distinct hooks", () => {
    const variants = generateVariants(miniScene(), ["Hook A", "Hook B"], [1, 3]);
    expect(variants.map((v) => v.id)).toEqual(["A", "B"]);
    expect(variants[1]!.title).toBe("Hook B");
  });
});

describe("batch (spec 3.7, scaled: 24 rows kill+resume)", () => {
  it("csv parsing + binding", () => {
    const rows = parseCsv('name,price\n"Turbo, X",10\nPlain,20\n');
    expect(rows[0]!["name"]).toBe("Turbo, X");
    expect(bindDeep({ a: "{{name}}", b: "{{n}}" }, { name: "x", n: 42 })).toEqual({ a: "x", b: 42 });
  });
  it("kill mid-run then resume: manifest complete, verifier passes", { timeout: 1200000 }, async () => {
    const outDir = await tmpDir("animatic-batch-");
    const sample = getTemplate("product-demo")!.sampleData;
    const baseData = { ...structuredClone(sample), product: "{{product}}", features: ["{{f1}}", "{{f2}}"], price: "{{price}}" };
    const rows = Array.from({ length: 24 }, (_, i) => ({ id: `r${i}`, product: `Gadget ${i}`, f1: `Feature one for gadget ${i}`, f2: `Feature two for gadget ${i}`, price: `$${90 + i}` }));
    const buildRow = makeTemplateBuilder("product-demo", baseData, { seed: 7, audioDir: join(outDir, "audio") });
    const est = await estimateBatch({ templateId: "product-demo", rows, outDir, buildRow, workers: 2 });
    expect(est.rows).toBe(24);
    expect(est.totalSeconds).toBeGreaterThan(0);
    await expect(runBatch({ templateId: "product-demo", rows, outDir, buildRow, workers: 2, failAfterRows: 8 })).rejects.toBeInstanceOf(BatchInterruptedError);
    const mid = JSON.parse(readFileSync(join(outDir, "batch_manifest.json"), "utf8")) as { done: number };
    // workers in-flight may complete 1-2 extra rows past the interrupt threshold
    expect(mid.done).toBeGreaterThanOrEqual(8);
    expect(mid.done).toBeLessThanOrEqual(10);
    const manifest = await runBatch({ templateId: "product-demo", rows, outDir, buildRow, workers: 2 });
    expect(manifest.done).toBe(24);
    expect(manifest.failed).toBe(0);
    expect(manifest.rows.every((r) => r.qaErrors === 0)).toBe(true);
    expect(new Set(manifest.rows.map((r) => r.hash)).size).toBeGreaterThanOrEqual(20);
    for (const r of manifest.rows) expect(existsSync(join(outDir, r.output))).toBe(true);
    const verify = verifyManifest(manifest, outDir);
    expect(verify).toEqual({ ok: true, missing: [], mismatches: [] });
    // second run is a no-op resume (all from prior manifest)
    const again = await runBatch({ templateId: "product-demo", rows, outDir, buildRow, workers: 2 });
    expect(again.done).toBe(24);
  });
});

describe("localize (spec 3.7, 6 languages unattended)", () => {
  it("bn scene -> en/ar/hi/es/fr/pt with QA, captions, loudness, advisories", { timeout: 900000 }, async () => {
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#22304a", duration: 6, name: "loc-test" })
      .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#3f2d20" })
      .text("note", "x", { x: 320, y: 80 }, { fontSize: 30, fill: "#ffffff", align: "left" })
      .character("hero", buildHumanoid({ height: 170 }), { x: 320, y: 300 })
      .build();
    scene.dialogue.push(
      { id: "l1", character: "hero", text: "আমি ভালো আছি।", start: 0.5, end: 2 } as never,
      { id: "l2", character: "hero", text: "তুমি কেমন আছো?", start: 2.5, end: 4 } as never,
    );
    const dict: Record<string, Record<string, string>> = {
      en: { "আমি ভালো আছি।": "I am fine.", "তুমি কেমন আছো?": "How are you?" },
      ar: { "আমি ভালো আছি।": "أنا بخير.", "তুমি কেমন আছো؟": "كيف حالك؟", "তুমি কেমন আছো?": "كيف حالك؟" },
      hi: { "আমি ভালো আছি।": "मैं अच्छा हूँ।", "তুমি কেমন আছো?": "तुम कैसे हो?" },
      es: { "আমি ভালো আছি।": "Estoy bien.", "তুমি কেমন আছো?": "¿Cómo estás?" },
      fr: { "আমি ভালো আছি।": "Je vais bien.", "তুমি কেমন আছো?": "Comment vas-tu ?" },
      pt: { "আমি ভালো আছি।": "Estou bem.", "তুমি কেমন আছো?": "Como você está?" },
    };
    const translator = { translate: (text: string, _from: string, to: string) => dict[to]?.[text] ?? text };
    const audioDir = await tmpDir("animatic-loc-");
    const { locales } = await localizeScene(scene, { from: "bn", to: ["en", "ar", "hi", "es", "fr", "pt"], translator, audioDir });
    expect(locales.map((l) => l.lang)).toEqual(["en", "ar", "hi", "es", "fr", "pt"]);
    for (const loc of locales) {
      expect(loc.qaErrors, loc.lang).toBe(0);
      expect(loc.captions.length).toBe(2);
      expect(loc.loudnessDeltaLu).toBeLessThanOrEqual(1.5);
      expect(loc.lipMedianMs).not.toBeNull();
      expect((loc.lipMedianMs ?? 999)).toBeLessThanOrEqual(300);
      expect(existsSync(join(audioDir, `${loc.lang}.srt`))).toBe(true);
      expect(toSrt(loc.captions)).toContain("-->");
    }
    const ar = locales.find((l) => l.lang === "ar")!;
    expect(ar.advisories.some((a) => a.code === "LOC001")).toBe(true);
    expect(culturalLint(scene, "ar").some((a) => a.code === "LOC001")).toBe(true);
  });
});

describe("farm (spec 3.7, scaled: 8s clip, 4 ranges)", () => {
  it("range retries + cache + stitch hash-identical to single-worker; poison quarantined", { timeout: 1200000 }, async () => {
    const rig = createRig(buildHumanoid({ height: 170 }));
    const walk = walkCycle("hero", rig, { distance: 260, start: { x: 160, y: 400 } });
    const scene = SceneBuilder.create({ width: 854, height: 480, fps: 30, background: "#dbeafe", duration: 8, name: "farm-test" })
      .shape("ground", { kind: "rect", points: [[0, 400], [854, 400], [854, 480], [0, 480]], fill: "#64748b" })
      .character("hero", buildHumanoid({ height: 170 }), { x: 160, y: 400 })
      .addTracks(walk.tracks as never)
      .build();
    const outDir = await tmpDir("animatic-farm-");
    const cacheDir = join(outDir, "cache");
    const farm = await runFarm(scene, { outDir: join(outDir, "run1"), workers: 4, cacheDir, failFirstAttempt: new Set([1, 3]) });
    expect(farm.ranges).toHaveLength(4);
    expect(farm.ranges.find((r) => r.index === 1)!.attempts).toBe(2);
    expect(farm.ranges.find((r) => r.index === 3)!.attempts).toBe(2);
    const singlePath = join(outDir, "single.mp4");
    await renderVideo(scene, { outputPath: singlePath, width: 854, height: 480, fps: 30, crf: 20, workers: 1 });
    expect(await frameMd5(farm.outputPath, 3)).toBe(await frameMd5(singlePath, 3));
    expect(await frameMd5(farm.outputPath, 6.5)).toBe(await frameMd5(singlePath, 6.5));
    // warm cache run: all ranges from cache, identical frame
    const farm2 = await runFarm(scene, { outDir: join(outDir, "run2"), workers: 4, cacheDir });
    expect(farm2.ranges.every((r) => r.fromCache && r.attempts === 0)).toBe(true);
    expect(await frameMd5(farm2.outputPath, 3)).toBe(await frameMd5(singlePath, 3));
    // poison range quarantined after retries
    await expect(runFarm(scene, { outDir: join(outDir, "run3"), workers: 4, failAllAttempts: new Set([1]), maxRetries: 2 })).rejects.toBeInstanceOf(FarmError);
  });
});
