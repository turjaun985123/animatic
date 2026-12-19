import { describe, it, expect } from "vitest";
import { SceneBuilder, type SceneDocument } from "@animatic/core";
import { buildHumanoid } from "@animatic/rig";
import {
  createFullExecutor, scoreStudioGrade, withCriticPanel, applySgsCalibration, summarizeSgs,
  SGS_WEIGHTS, SGS_DIMENSIONS,
} from "@animatic/agent";
import { scoreStudioGrade as evalScoreStudioGrade } from "@animatic/eval";

function bareScene(): SceneDocument {
  return SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#223", duration: 2 })
    .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#334" })
    .build();
}
function richScene(): SceneDocument {
  const scene = SceneBuilder.create({ width: 1280, height: 720, fps: 30, background: "#0f172a", backgroundTo: "#334155", duration: 8, seed: 9 })
    .shape("ground", { kind: "rect", points: [[0, 600], [1280, 600], [1280, 720], [0, 720]], fill: "#1e293b" })
    .shape("sun", { kind: "ellipse", points: [], rx: 40, ry: 40, fill: "#fde047" }, { x: 1000, y: 140 })
    .character("hero", buildHumanoid({ height: 170, colors: { shirt: "#e11d48" }, hairStyle: "tuft" }), { x: 300, y: 600 })
    .text("title", "STUDIO", { x: 640, y: 80 }, { fontSize: 48, fill: "#fff", align: "center" })
    .build();
  scene.style = { grade: "cinema", grain: 0.05, postfx: [{ effect: "bloom", threshold: 0.6, strength: 0.4, radius: 4 }] };
  scene.dialogue = [{ id: "d1", character: "hero", text: "Hello there!", start: 1, end: 2.5, emotion: "happy" }];
  scene.audioTracks = [{ id: "m1", src: "music.wav", start: 0, gain: -14 }, { id: "s1", src: "sfx.wav", start: 1 }];
  scene.markers = [{ name: "beat", t: 1 }];
  scene.clips = [{ id: "c1", start: 0, duration: 4 }, { id: "c2", start: 4, duration: 4 }];
  const scalar = (target: string, vals: number[]) => ({ target, kind: "scalar", keys: vals.map((v, i) => ({ t: i * 0.25, v })) });
  scene.tracks = [
    scalar("hero.torso.rot", [0, 0.1, 0.2, 0.05, -0.1, 0, 0.15, 0, -0.1, 0]),
    scalar("hero.head.rot", [0, 0, 0.05, 0.15, 0.25, 0.1, 0, -0.1, 0, 0.05]),
    scalar("hero.upperArm_R.rot", [0, -0.4, -0.8, -0.5, 0, -0.3, -0.6, -0.2, 0, 0]),
    scalar("hero.forearm_R.rot", [0, -0.2, -0.4, -0.1, 0.1, 0, -0.2, 0, 0.1, 0]),
    scalar("hero.root.x", [0, 5, 10, 15, 20, 25, 30, 35, 40, 45]),
    scalar("hero.browInner", [0, 0.2, 0.5, 0.3, 0.1, 0.4, 0.6, 0.2, 0, 0.1]),
    scalar("hero.jaw", [0, 0.3, 0.5, 0.2, 0.4, 0.1, 0.5, 0.3, 0.1, 0]),
    scalar("hero.gazeX", [0, 0.2, 0.4, 0.1, 0, 0.3, 0.5, 0.2, 0, 0.1]),
    scalar("hero.blink", [0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    { target: "hero.mouth", kind: "discrete", keys: [{ t: 1, v: "AI" }, { t: 1.4, v: "O" }, { t: 1.8, v: "MBP" }, { t: 2.2, v: "E" }] },
    scalar("camera.x", [640, 620, 600, 620, 640, 660, 680, 660, 640, 620]),
    scalar("camera.y", [360, 350, 340, 350, 360, 350, 340, 350, 360, 350]),
    scalar("camera.zoom", [1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.25, 1.2, 1.15]),
    scalar("overlay.opacity", [0, 0, 0.4, 0.8, 1, 1, 0.6, 0.2, 0, 0]),
  ] as never;
  return scene;
}

describe("SGS — Studio Grade Score (v4)", () => {
  it("weights sum to 100 and dimensions are stable", () => {
    expect(SGS_DIMENSIONS).toHaveLength(9);
    expect(Object.values(SGS_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("empty/bare scene: n/a dimensions excluded, low overall, not certified", () => {
    const r = scoreStudioGrade(bareScene());
    expect(r.subscores.find((s) => s.id === "characterAppealConsistency")?.score).toBeNull();
    expect(r.subscores.find((s) => s.id === "lipsyncVoice")?.score).toBeNull();
    expect(r.subscores.find((s) => s.id === "sound")?.score).toBeNull();
    expect(r.subscores.find((s) => s.id === "lipsyncVoice")?.source).toBe("n/a");
    expect(r.overall).toBeLessThan(50);
    expect(r.certification.filmEligible).toBe(false);
    expect(r.certification.reasons.length).toBeGreaterThan(0);
  });
  it("rich scene outscores bare scene across every applicable dimension", () => {
    const bare = scoreStudioGrade(bareScene());
    const rich = scoreStudioGrade(richScene());
    expect(rich.overall).toBeGreaterThan(bare.overall + 25);
    for (const id of SGS_DIMENSIONS) {
      const b = bare.breakdown[id], rr = rich.breakdown[id];
      if (b !== null && rr !== null && id !== "technical") expect(rr).toBeGreaterThan(b);
    }
    expect(rich.breakdown.characterAppealConsistency).toBeGreaterThan(70);
    expect(rich.breakdown.lipsyncVoice).toBeGreaterThan(60);
    expect(rich.breakdown.cinematographyEditing).toBeGreaterThan(60);
    expect(rich.breakdown.sound).toBeGreaterThan(50);
  });
  it("deterministic: same scene yields identical report & frame hash", () => {
    const a = scoreStudioGrade(richScene());
    const b = scoreStudioGrade(richScene());
    expect(a).toEqual(b);
    expect(a.determinism.stable).toBe(true);
    expect(a.determinism.frameHash).toMatch(/^[0-9a-f]{8}$/);
    expect(evalScoreStudioGrade(richScene()).overall).toBe(a.overall);
  });
  it("critic panel blends 60/40 and records its source; calibration & summary are pure", () => {
    const base = scoreStudioGrade(richScene());
    const crit = { source: "rubric-panel", scores: { visualFinish: 95, actingPerformance: 88, sound: 20 } };
    const blended = withCriticPanel(base, crit);
    expect(blended.critic?.source).toBe("rubric-panel");
    expect(blended.subscores.find((s) => s.id === "visualFinish")?.source).toBe("blend");
    const r = scoreStudioGrade(richScene(), { critic: crit });
    expect(blended.overall).toBe(r.overall);
    const vis = r.subscores.find((s) => s.id === "visualFinish")!;
    expect(vis.source).toBe("blend");
    expect(vis.score).toBeCloseTo(Math.round((vis.codeScore! * 0.6 + 95 * 0.4) * 10) / 10, 5);
    expect(r.critic?.applied).toEqual(["actingPerformance", "visualFinish", "sound"]);
    const cal = applySgsCalibration(base, { slope: 1, intercept: 0 });
    expect(cal.overall).toBe(base.overall);
    const s = summarizeSgs([base, r]);
    expect(s.count).toBe(2);
    expect(s.meanOverall).toBeGreaterThan(0);
  });
  it("tool score_studio_grade: scores current scene, inline scene, and rejects bad input", async () => {
    const ex = createFullExecutor("/tmp/opencode/sgs-test-work");
    expect(ex.tools.has("score_studio_grade")).toBe(true);
    const ok = await ex.execute("score_studio_grade", {});
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const r = ok.result as { overall: number; source: string; subscores: Array<{ id: string }>; suggestions: Array<{ tool: string }> };
      expect(r.source).toBe("current");
      expect(r.subscores).toHaveLength(9);
      expect(r.suggestions.length).toBeGreaterThan(0);
    }
    const inline = await ex.execute("score_studio_grade", { scene: richScene() });
    expect(inline.ok).toBe(true);
    if (inline.ok) expect((inline.result as { source: string }).source).toBe("inline");
    const bad = await ex.execute("score_studio_grade", { scene: { version: 9, nodes: "nope" } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("SCENE_INVALID");
    const missing = await ex.execute("score_studio_grade", { path: "does-not-exist.json" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("NOT_FOUND");
    const badCritic = await ex.execute("score_studio_grade", { critic: { source: "panel", scores: { nonsense: 80 } } });
    expect(badCritic.ok).toBe(false);
    if (!badCritic.ok) expect(badCritic.error.code).toBe("CRITIC_UNKNOWN_DIMENSION");
  });
});
