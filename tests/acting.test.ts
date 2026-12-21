import { describe, it, expect } from "vitest";
import { SceneBuilder } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { generateAction, emotionTracks, gazeTracks } from "@animatic/motion";
import {
  AU3, EMOTIONS16, blendEmotionAU, applySubtext, emotionTracks3, thoughtBeats,
  blinkIntervals, blinkTimesLognormal, blinkTracks3, ksLognormal, lognormalCdf,
  PROP_GRIPS3, gripPose3, classifySpeechAct, speechActPose, countingPose,
  scoreActing, repairActing,
  microPerformanceTracks, resolveMicroBones, dialoguePauses,
} from "@animatic/acting";
import { createFullExecutor } from "@animatic/agent";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function sceneWith(tracks: never[], duration = 6) {
  return SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#22304a", duration })
    .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#3f2d20" })
    .character("hero", buildHumanoid({ height: 170 }), { x: 320, y: 300 })
    .addTracks(tracks)
    .build();
}

describe("acting engine (spec 3.3)", () => {
  it("Face v3: >=24 AUs, >=16 emotions, blends interpolate", () => {
    expect(AU3.length).toBeGreaterThanOrEqual(24);
    expect(Object.keys(EMOTIONS16).length).toBeGreaterThanOrEqual(16);
    const blend = blendEmotionAU([{ emotion: "happy", weight: 0.5 }, { emotion: "sad", weight: 0.5 }]);
    expect(blend["mouthCornerUp"] ?? 0).toBeGreaterThan(0);
    expect(blend["mouthCornerDown"] ?? 0).toBeGreaterThan(0);
    const vad = blendEmotionAU([{ emotion: "proud", weight: 1 }]);
    expect(vad["chinRaise"] ?? 0).toBeGreaterThan(0.3);
  });
  it("subtext tells: lying smile lacks cheek raise; nervous raises blink rate", () => {
    const smile = blendEmotionAU([{ emotion: "happy", weight: 1 }]);
    const lied = applySubtext(smile, "lying");
    expect(lied.au["cheekRaise"]).toBe(0);
    expect(lied.au["mouthCornerUp"]!).toBeGreaterThanOrEqual(0.55);
    expect(lied.blinkRateMul).toBeGreaterThan(1);
    expect(applySubtext({}, "nervous").blinkRateMul).toBeGreaterThan(1.4);
    expect(applySubtext({}, "exhausted").au["lidOpen"]).toBeLessThan(0);
  });
  it("blink model: lognormal KS goodness-of-fit p>0.05; tracks emitted", () => {
    const samples = blinkIntervals(42, 400, { median: 3.2, sigma: 0.45 });
    const ks = ksLognormal(samples, 3.2, 0.45);
    console.log(`blink KS D=${ks.D.toFixed(3)} p=${ks.p.toFixed(3)}`);
    expect(ks.p).toBeGreaterThan(0.05);
    expect(lognormalCdf(3.2, 3.2, 0.45)).toBeCloseTo(0.5, 6);
    const times = blinkTimesLognormal(20, 7, {});
    expect(times.length).toBeGreaterThan(3);
    expect(times.every((t, i) => i === 0 || t > times[i - 1]!)).toBe(true);
    const tracks = blinkTracks3("hero", 6, 11, {});
    expect(tracks.some((t) => t.target === "hero.blink")).toBe(true);
  });
  it("thought beats: gaze drifts during pauses", () => {
    const tracks = thoughtBeats("hero", [{ t: 1, duration: 1.2 }, { t: 3, duration: 1.0 }]);
    expect(tracks.some((t) => t.target === "hero.gazeX")).toBe(true);
    expect(tracks.some((t) => t.target === "hero.browInner")).toBe(true);
  });
  it("hands v3: grips for all prop classes; speech-act classification", () => {
    for (const prop of Object.keys(PROP_GRIPS3) as Array<keyof typeof PROP_GRIPS3>) {
      const pose = gripPose3("hand_R", prop);
      expect(Object.keys(pose).length).toBeGreaterThan(0);
    }
    expect(classifySpeechAct("How many fingers am I holding up? One, two, three!")).toBe("counting");
    expect(classifySpeechAct("Look at that huge round ball over there")).toBe("deictic");
    expect(classifySpeechAct("It was a big round shape")).toBe("iconic");
    expect(classifySpeechAct("Thank you so much")).toBe("emblem");
    const pose = speechActPose("Look over there!", "hand_R");
    expect(Object.keys(pose).length).toBeGreaterThan(0);
    expect(Object.keys(countingPose("hand_R", 3)).length).toBeGreaterThan(0);
  });
  it("critic: flawed scene scores low; repairActing improves >=10 points", () => {
    const flawedTracks = [
      ...emotionTracks("hero", "sad", { at: 0, duration: 6, intensity: 1 }),
      ...gazeTracks("hero", [{ t: 0, x: -0.9, y: 0.4 }, { t: 6, x: -0.9, y: 0.4 }], { duration: 6 }),
    ];
    const scene = sceneWith(flawedTracks as never);
    const spec = { characterId: "hero", emotion: "angry", gazeTarget: { x: 560, y: 180 } };
    const before = scoreActing(scene, spec);
    console.log(`acting flawed score=${before.score} metrics=${JSON.stringify(before.metrics)}`);
    expect(before.metrics.emotionClarity).toBeLessThan(70);
    expect(before.metrics.eyeline).toBeLessThan(60);
    const repaired = repairActing(scene, spec);
    console.log(`acting repaired score=${repaired.after.score} fixes=${repaired.fixes.join(" | ")}`);
    expect(repaired.after.score).toBeGreaterThanOrEqual(repaired.before.score + 10);
    expect(repaired.fixes.length).toBeGreaterThanOrEqual(2);
  });
  it("silhouette: waving beats distinct poses vs static scene", () => {
    const rig = createRig(buildStickman({ height: 170 }));
    const wave = generateAction("wave", "hero", rig, { start: { x: 320, y: 300 }, duration: 2.4 });
    const waveScene = sceneWith(wave.tracks as never, 3);
    const staticScene = sceneWith([], 3);
    const spec = { characterId: "hero", actionBeats: true, times: [0.2, 0.9, 1.6, 2.3] };
    const w = scoreActing(waveScene, spec);
    const s = scoreActing(staticScene, spec);
    console.log(`silhouette wave=${w.metrics.silhouette} static=${s.metrics.silhouette}`);
    expect(w.metrics.silhouette).toBeGreaterThan(s.metrics.silhouette);
  });
  it("P4 critic: 16 metrics reported, life metrics flag a frozen scene", () => {
    const report = scoreActing(sceneWith([]), { characterId: "hero", emotion: "happy" });
    const keys = Object.keys(report.metrics);
    expect(keys).toHaveLength(16);
    for (const k of ["blinkNaturalness", "breathLife", "gazeLife", "auCoverage", "gestureCoverage", "expressionDynamics", "headLife", "mouthLife"]) {
      expect(keys).toContain(k);
    }
    expect(report.metrics.blinkNaturalness).toBeLessThan(60);
    expect(report.metrics.breathLife).toBeLessThan(60);
    expect(report.metrics.gestureCoverage).toBeLessThan(60);
    const codes = report.issues.map((i) => i.code);
    expect(codes).toContain("AC009");
    expect(codes).toContain("AC010");
  });
  it("P4 micro-performance: role-resolved bone names, additive zero-ended tracks, deterministic", () => {
    const roles = {
      torso: "chestBone", hips: "pelvis", head: "skull",
      upperArm_L: "armL", upperArm_R: "armR", forearm_L: "foL", forearm_R: "foR", hand_L: "handL", hand_R: "handR",
    };
    expect(resolveMicroBones(roles).upperArm_L).toBe("armL");
    expect(resolveMicroBones({}).upperArm_R).toBe("upperArm_R");
    expect(resolveMicroBones(roles).torso).toBe("chestBone");
    const tracks = microPerformanceTracks("hero", roles, { at: 1, duration: 4, fps: 30, seed: 7 });
    const targets = tracks.map((t) => t.target);
    expect(targets).toContain("hero.armL.rot");
    expect(targets).toContain("hero.chestBone.rot");
    expect(targets).toContain("hero.skull.rot");
    expect(targets).toContain("hero.blink");
    const torso = tracks.find((t) => t.target === "hero.chestBone.rot")!;
    expect(torso.blend).toBe("additive");
    const keys = torso.keys as Array<{ t: number; v: number }>;
    expect(keys[0]!.v).toBe(0);
    expect(Math.abs(keys[keys.length - 1]!.v)).toBeLessThan(1e-9);
    expect(keys.every((k) => k.t >= 1 && k.t <= 5)).toBe(true);
    const again = microPerformanceTracks("hero", roles, { at: 1, duration: 4, fps: 30, seed: 7 });
    expect(JSON.stringify(again)).toBe(JSON.stringify(tracks));
    const other = microPerformanceTracks("hero", roles, { at: 1, duration: 4, fps: 30, seed: 99 });
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(tracks));
  });
  it("P4 micro-performance improves life metrics on a frozen scene", () => {
    const roles = buildHumanoid({ height: 170 }).roles;
    const frozen = sceneWith([]);
    const alive = sceneWith(microPerformanceTracks("hero", roles, { duration: 6, seed: 7, emotion: "proud" }) as never);
    const spec = { characterId: "hero", emotion: "proud" };
    const before = scoreActing(frozen, spec);
    const after = scoreActing(alive, spec);
    console.log(`micro before=${JSON.stringify(before.metrics)} after=${JSON.stringify(after.metrics)}`);
    for (const k of ["blinkNaturalness", "breathLife", "gazeLife", "auCoverage", "gestureCoverage", "headLife"] as const) {
      expect(after.metrics[k], k).toBeGreaterThan(before.metrics[k]);
    }
    expect(after.metrics.blinkNaturalness).toBeGreaterThanOrEqual(60);
  });
  it("P4 repair: 16-only emotion (proud) works and microPerformance layer is added", () => {
    const flawed = [
      ...emotionTracks("hero", "sad", { at: 0, duration: 6, intensity: 1 }),
    ];
    const scene = sceneWith(flawed as never);
    const repaired = repairActing(scene, { characterId: "hero", emotion: "proud", microPerformance: true, seed: 3 });
    expect(repaired.fixes.some((f) => f.includes("micro-performance"))).toBe(true);
    expect(repaired.fixes.some((f) => f.includes('"proud"'))).toBe(true);
    console.log(`repair proud+micro ${repaired.before.score} -> ${repaired.after.score}`);
    expect(repaired.after.score).toBeGreaterThan(repaired.before.score);
    expect(repaired.after.metrics.blinkNaturalness).toBeGreaterThan(repaired.before.metrics.blinkNaturalness);
  });
  it("P4 dialoguePauses finds gaps inside the window", () => {
    const scene = {
      dialogue: [
        { character: "hero", start: 0, end: 1.5 },
        { character: "hero", start: 3, end: 4 },
        { character: "other", start: 5, end: 6 },
      ],
    } as never;
    const pauses = dialoguePauses(scene, "hero", { from: 0, to: 6 });
    expect(pauses).toEqual([{ t: 1.5, duration: 1.5 }, { t: 4, duration: 2 }]);
  });
  it("emotionTracks3 with subtext emits modified AU tracks", () => {
    const tracks = emotionTracks3("hero", "happy", { subtext: "lying", at: 0, duration: 2 });
    expect(tracks.length).toBeGreaterThan(0);
    const cheek = tracks.find((t) => t.target === "hero.cheekRaise");
    const maxCheek = cheek ? Math.max(...(cheek.keys as Array<{ v: number }>).map((k) => Math.abs(k.v))) : 0;
    expect(maxCheek).toBeLessThan(0.05);
  });
});

describe("add_micro_performance tool (v4 P4, 91st tool)", () => {
  it("happy path applies seeded tracks; score_acting then reports 16 metrics", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-micro-"));
    const exec = createFullExecutor(workDir);
    expect(exec.tools.has("add_micro_performance")).toBe(true);
    expect((await exec.execute("create_project", { name: "micro", width: 640, height: 360, fps: 30, background: "#22304a" })).ok).toBe(true);
    expect((await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 320, y: 320, height: 170 })).ok).toBe(true);
    const before = exec.project.scene.tracks.length;
    const res = await exec.execute("add_micro_performance", { character: "hero", duration: 4, seed: 7, emotion: "proud" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const r = res.result as { tracksAdded: number; targets: string[]; gaze: string; pauses: number };
      expect(r.tracksAdded).toBeGreaterThan(5);
      expect(r.targets).toContain("hero.blink");
      expect(r.gaze).toBe("drift");
    }
    expect(exec.project.scene.tracks.length).toBeGreaterThan(before);
    const score = await exec.execute("score_acting", { character: "hero", emotion: "proud" });
    expect(score.ok).toBe(true);
    if (score.ok) expect(Object.keys((score.result as { metrics: object }).metrics)).toHaveLength(16);
  });
  it("failures: unknown character, unknown emotion, out-of-range intensity", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-micro-fail-"));
    const exec = createFullExecutor(workDir);
    expect((await exec.execute("create_project", { name: "micro-fail", width: 320, height: 180, fps: 30 })).ok).toBe(true);
    expect((await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 160, y: 170, height: 120 })).ok).toBe(true);
    const ghost = await exec.execute("add_micro_performance", { character: "ghost" });
    expect(ghost.ok).toBe(false);
    if (!ghost.ok) expect(ghost.error.code).toBe("NOT_FOUND");
    const badEmotion = await exec.execute("add_micro_performance", { character: "hero", emotion: "ecstatic" });
    expect(badEmotion.ok).toBe(false);
    if (!badEmotion.ok) expect(badEmotion.error.code).toBe("EMOTION_NOT_FOUND");
    const badIntensity = await exec.execute("add_micro_performance", { character: "hero", intensity: 3 });
    expect(badIntensity.ok).toBe(false);
    if (!badIntensity.ok) expect(badIntensity.error.code).toBe("VALIDATION");
  });
});
