import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExecutor, createFullExecutor, registerAllTools, registerV2Tools, type ToolExecutor } from "@animatic/agent";

const completeSvg = `<svg xmlns="http://www.w3.org/2000/svg">
  <g id="root" data-role="root" data-length="0" transform="translate(100 200)"/>
  <g id="hips" data-role="hips" data-parent="root" data-length="18" transform="translate(100 150)"/>
  <g id="torso" data-role="torso" data-parent="hips" data-length="40" transform="translate(100 110)"/>
  <g id="head" data-role="head" data-parent="torso" data-length="24" transform="translate(100 70)"/>
  <g id="upperArm_L" data-role="upperArm_L" data-parent="torso" data-length="18" transform="translate(90 115)"/>
  <g id="forearm_L" data-role="forearm_L" data-parent="upperArm_L" data-length="16" transform="translate(75 115)"/>
  <g id="hand_L" data-role="hand_L" data-parent="forearm_L" data-length="8" transform="translate(60 115)"/>
  <g id="upperArm_R" data-role="upperArm_R" data-parent="torso" data-length="18" transform="translate(110 115)"/>
  <g id="forearm_R" data-role="forearm_R" data-parent="upperArm_R" data-length="16" transform="translate(125 115)"/>
  <g id="hand_R" data-role="hand_R" data-parent="forearm_R" data-length="8" transform="translate(140 115)"/>
  <g id="thigh_L" data-role="thigh_L" data-parent="hips" data-length="35" transform="translate(95 155)"/>
  <g id="shin_L" data-role="shin_L" data-parent="thigh_L" data-length="32" transform="translate(95 185)"/>
  <g id="foot_L" data-role="foot_L" data-parent="shin_L" data-length="8" transform="translate(95 210)"/>
  <g id="thigh_R" data-role="thigh_R" data-parent="hips" data-length="35" transform="translate(105 155)"/>
  <g id="shin_R" data-role="shin_R" data-parent="thigh_R" data-length="32" transform="translate(105 185)"/>
  <g id="foot_R" data-role="foot_R" data-parent="shin_R" data-length="8" transform="translate(105 210)"/>
</svg>`;

const PIPELINE_TOOLS = [
  "doctor_rig", "auto_rig_svg", "score_acting", "repair_acting", "add_micro_performance", "list_voices", "plan_shots", "run_dailies", "lint_brand",
  "start_studio", "localize_scene", "batch_run", "render_farm", "publish_plan",
  "review_gate", "semantic_merge",
];

describe("full executor + v3 pipeline agent tools", () => {
  it("createFullExecutor exposes the complete 94-tool surface and matches registerAllTools", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-full-exec-"));
    const full = createFullExecutor(workDir);
    const assembled = registerAllTools(createExecutor(workDir));
    expect(full.tools.size).toBe(94);
    expect(assembled.tools.size).toBe(94);
    const names = [...full.tools.keys()].sort();
    expect(names).toEqual([...assembled.tools.keys()].sort());
    for (const name of PIPELINE_TOOLS) expect(names).toContain(name);
    for (const name of ["add_character", "apply_patch", "fill_template", "checkpoint", "add_music", "render_final"]) expect(names, name).toContain(name);
    // v2-only executor stays backward compatible for tests/callers that opt in explicitly.
    expect(registerV2Tools(createExecutor(workDir)).tools.size).toBe(56);
  });

  it("registers pipeline tools through the schema generator path", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-full-exec2-"));
    const exec = createFullExecutor(workDir);
    const caps = await exec.execute("list_capabilities", {});
    expect(caps.ok).toBe(true);
    if (!caps.ok) return;
    const tools = (caps.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    for (const name of PIPELINE_TOOLS) expect(tools).toContain(name);
  });
});

describe("v3 pipeline tool behavior", () => {
  let workDir: string;
  let exec: ToolExecutor;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "animatic-pipeline-tools-"));
    exec = createFullExecutor(workDir);
    const p = await exec.execute("create_project", { name: "pipeline-tools", width: 320, height: 180, fps: 10, background: "#dbeafe" });
    expect(p.ok).toBe(true);
    expect((await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 160, y: 165, height: 120 })).ok).toBe(true);
    expect((await exec.execute("add_action", { character: "hero", action: "wave", at: 0.2, params: { duration: 1.2 } })).ok).toBe(true);
    expect((await exec.execute("add_dialogue", { character: "hero", text: "Hello from the pipeline tools.", at: 1.5 })).ok).toBe(true);
  });

  afterAll(async () => {
    for (const s of exec?.project.servers ?? []) {
      try { await s.close(); } catch { /* already closed */ }
    }
  });

  it("rig, acting, brand and merge tools return structured results", async () => {
    const doctor = await exec.execute("doctor_rig", { character: "hero" });
    expect(doctor.ok).toBe(true);
    if (doctor.ok) {
      expect(typeof (doctor.result as { ok: boolean }).ok).toBe("boolean");
      expect(Array.isArray((doctor.result as { issues: unknown[] }).issues)).toBe(true);
    }
    const missing = await exec.execute("doctor_rig", { character: "ghost" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("NOT_FOUND");

    const badSvg = await exec.execute("auto_rig_svg", { svg: "<svg><rect/></svg>" });
    expect(badSvg.ok).toBe(false);
    if (!badSvg.ok) expect(badSvg.error.code).toBe("AUTORIG_INPUT_INVALID");

    const added = await exec.execute("auto_rig_svg", { svg: completeSvg, id: "rig-from-svg", x: 250, y: 170 });
    expect(added.ok).toBe(true);
    if (added.ok) {
      const res = added.result as { added: boolean; bones: number; doctor: { issues: unknown[] } };
      expect(res.added).toBe(true);
      expect(res.bones).toBeGreaterThan(5);
      expect(Array.isArray(res.doctor.issues)).toBe(true);
    }
    const dup = await exec.execute("auto_rig_svg", { svg: completeSvg, id: "rig-from-svg" });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("DUPLICATE_ID");
    const preview = await exec.execute("auto_rig_svg", { svg: completeSvg, add: false });
    expect(preview.ok).toBe(true);
    if (preview.ok) expect((preview.result as { added: boolean }).added).toBe(false);

    const score = await exec.execute("score_acting", { character: "hero", emotion: "happy", actionBeats: true });
    expect(score.ok).toBe(true);
    if (score.ok) {
      const r = score.result as { score: number; metrics: Record<string, number>; issues: unknown[] };
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(Object.keys(r.metrics).length).toBeGreaterThan(0);
      expect(Array.isArray(r.issues)).toBe(true);
    }
    const repairDry = await exec.execute("repair_acting", { character: "hero", emotion: "happy" });
    expect(repairDry.ok).toBe(true);
    if (repairDry.ok) expect((repairDry.result as { applied: boolean }).applied).toBe(false);
    const repair = await exec.execute("repair_acting", { character: "hero", emotion: "happy", apply: true });
    expect(repair.ok).toBe(true);
    if (repair.ok) expect((repair.result as { applied: boolean }).applied).toBe(true);

    const kit = {
      id: "test-kit", name: "Test Kit", palette: ["#dbeafe", "#111827", "#ffffff"],
      fonts: ["Noto Sans Bengali"], logoNodeId: "logo", safeMarginFrac: 0.02,
      voicePrefs: {}, forbiddenWords: ["secretword"], forbiddenAssets: ["old-logo"],
    };
    const brand = await exec.execute("lint_brand", { kit });
    expect(brand.ok).toBe(true);
    if (brand.ok) {
      const r = brand.result as { ok: boolean; issues: Array<{ code: string; severity: string }>; errorCount: number };
      expect(Array.isArray(r.issues)).toBe(true);
      expect(r.errorCount).toBe(r.issues.filter((i) => i.severity === "error").length);
      expect(r.ok).toBe(r.errorCount === 0);
    }

    // semantic merge of an unchanged branch keeps current edits with zero conflicts
    expect((await exec.execute("checkpoint", { name: "base" })).ok).toBe(true);
    expect((await exec.execute("branch_scene", { name: "take" })).ok).toBe(true);
    expect((await exec.execute("add_marker", { name: "branch-marker", t: 0.4 })).ok).toBe(true);
    const merge = await exec.execute("semantic_merge", { base: "base", theirs: "take", apply: true });
    expect(merge.ok).toBe(true);
    if (merge.ok) {
      const r = merge.result as { applied: boolean; conflictCount: number; conflicts: unknown[] };
      expect(r.applied).toBe(true);
      expect(r.conflictCount).toBe(r.conflicts.length);
    }
    expect(exec.project.scene.markers.some((m) => m.name === "branch-marker")).toBe(true);
    const missingNamed = await exec.execute("semantic_merge", { base: "nope", theirs: "take" });
    expect(missingNamed.ok).toBe(false);
    if (!missingNamed.ok) expect(missingNamed.error.code).toBe("NOT_FOUND");
  });

  it("review_gate reports counts and applies comment patches transactionally", async () => {
    const comments = [
      { id: "c1", time: 0.5, text: "warm bg", status: "open", suggestedPatch: [{ op: "replace", path: "/settings/background/color", value: "#fef3c7" }] },
      { id: "c2", time: 1, text: "done", status: "resolved" },
    ];
    const gate = await exec.execute("review_gate", { comments, minScore: 1, maxErrors: 999, applyCommentPatches: true });
    expect(gate.ok).toBe(true);
    if (gate.ok) {
      const r = gate.result as { approved: boolean; openComments: string[]; patchCount: number; appliedCommentPatches: boolean; reasons: string[] };
      expect(r.approved).toBe(true);
      expect(r.openComments).toEqual(["c1"]);
      expect(r.patchCount).toBe(1);
      expect(r.appliedCommentPatches).toBe(true);
      expect(r.reasons).toEqual([]);
    }
    expect((exec.project.scene.settings.background as { color?: string }).color).toBe("#fef3c7");
    const badPatch = await exec.execute("review_gate", {
      comments: [{ id: "bad", time: 0, text: "bad", suggestedPatch: [{ op: "replace", path: "/does/not/exist", value: 1 }] }],
      applyCommentPatches: true,
    });
    expect(badPatch.ok).toBe(false);
    if (!badPatch.ok) expect(badPatch.error.code).toBe("PATCH_FAILED");
  });

  it("publish_plan prepares metadata/thumbnails/dry-run without network", { timeout: 120000 }, async () => {
    const res = await exec.execute("publish_plan", {
      profile: "shorts", title: "Pipeline Test", hashtags: ["#animatic"], hooks: ["Hook A", "Hook B"],
      filePath: "out/final.mp4", thumbnailWidth: 160, outDir: "publish-out",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const r = res.result as {
      profile: { id: string; height: number };
      metadata: { title: string; hashtags: string[]; description: string };
      thumbnails: Array<{ path: string; score: number }>;
      variants: Array<{ id: string; title: string }>;
      uploadDryRun: { dryRun: boolean; manifest: { uploadUrl: string } } | null;
    };
    expect(r.profile.id).toBe("shorts");
    expect(r.profile.height).toBe(1920);
    expect(r.metadata.title).toBe("Pipeline Test");
    expect(r.metadata.hashtags).toContain("#animatic");
    expect(r.thumbnails.length).toBeGreaterThan(0);
    for (const thumb of r.thumbnails) {
      expect(existsSync(thumb.path)).toBe(true);
      expect(thumb.score).toBeGreaterThanOrEqual(0);
    }
    expect(r.variants.map((v) => v.id)).toEqual(["A", "B"]);
    expect(r.uploadDryRun?.dryRun).toBe(true);
    expect(r.uploadDryRun?.manifest.uploadUrl).toContain("shorts");
    const badProfile = await exec.execute("publish_plan", { profile: "nope" });
    expect(badProfile.ok).toBe(false);
    if (!badProfile.ok) expect(badProfile.error.code).toBe("UNKNOWN_PROFILE");
  });

  it("studio, localize, batch and render farm tools run locally end-to-end", { timeout: 300000 }, async () => {
    const studio = await exec.execute("start_studio", {});
    expect(studio.ok).toBe(true);
    if (studio.ok) {
      const r = studio.result as { url: string; port: number };
      expect(r.url).toContain("127.0.0.1");
      const page = await (await fetch(`${r.url}/`)).text();
      expect(page).toContain("Animatic Studio");
      const nodes = await (await fetch(`${r.url}/api/nodes`)).json() as Array<{ id: string }>;
      expect(nodes.some((n) => n.id === "hero")).toBe(true);
      for (const s of exec.project.servers ?? []) await s.close();
      exec.project.servers = [];
    }

    const loc = await exec.execute("localize_scene", { to: ["en"], from: "bn" });
    expect(loc.ok).toBe(true);
    if (loc.ok) {
      const r = loc.result as { locales: Array<{ lang: string; qaErrors: number; captions: number; scenePath: string; srtPath: string }> };
      expect(r.locales).toHaveLength(1);
      const l = r.locales[0]!;
      expect(l.lang).toBe("en");
      expect(l.qaErrors).toBe(0);
      expect(l.captions).toBeGreaterThan(0);
      expect(existsSync(l.scenePath)).toBe(true);
      expect(existsSync(l.srtPath)).toBe(true);
      expect(readFileSync(l.srtPath, "utf8")).toContain("-->");
    }
    const badLang = await exec.execute("localize_scene", { to: ["xx"] });
    expect(badLang.ok).toBe(false);
    if (!badLang.ok) expect(badLang.error.code).toBe("LOCALIZE_FAILED");

    const batch = await exec.execute("batch_run", {
      template: "news-bite", rows: [{ id: "row-a", headline: "Batch headline A" }],
      outDir: "batch-out", width: 160, height: 90, fps: 8, seed: 3,
    });
    expect(batch.ok).toBe(true);
    if (batch.ok) {
      const r = batch.result as { done: number; failed: number; verify: { ok: boolean }; rows: Array<{ status: string; output: string }> };
      expect(r.failed).toBe(0);
      expect(r.done).toBe(1);
      expect(r.verify.ok).toBe(true);
      expect(r.rows[0]!.status).toBe("done");
      expect(existsSync(r.rows[0]!.output)).toBe(true);
      expect(existsSync(join(workDir, "batch-out", "batch_manifest.json"))).toBe(true);
    }
    const badTemplate = await exec.execute("batch_run", { template: "nope", rows: [{}] });
    expect(badTemplate.ok).toBe(false);
    if (!badTemplate.ok) expect(badTemplate.error.code).toBe("TEMPLATE_NOT_FOUND");

    const farm = await exec.execute("render_farm", {
      outDir: "farm-out", workers: 2, width: 320, height: 180, fps: 10, crf: 30,
    });
    expect(farm.ok).toBe(true);
    if (farm.ok) {
      const r = farm.result as { outputPath: string; totalFrames: number; ranges: Array<{ startFrame: number; endFrame: number }> };
      expect(r.totalFrames).toBeGreaterThan(0);
      expect(r.ranges.length).toBeGreaterThan(0);
      expect(existsSync(r.outputPath)).toBe(true);
    }
  });
});
