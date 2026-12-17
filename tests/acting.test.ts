import { describe, it, expect } from "vitest";
import { SceneBuilder } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { generateAction, emotionTracks, gazeTracks } from "@animatic/motion";
import {
  AU3, EMOTIONS16, blendEmotionAU, applySubtext, emotionTracks3, thoughtBeats,
  blinkIntervals, blinkTimesLognormal, blinkTracks3, ksLognormal, lognormalCdf,
  PROP_GRIPS3, gripPose3, classifySpeechAct, speechActPose, countingPose,
  scoreActing, repairActing,
} from "@animatic/acting";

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
  it("emotionTracks3 with subtext emits modified AU tracks", () => {
    const tracks = emotionTracks3("hero", "happy", { subtext: "lying", at: 0, duration: 2 });
    expect(tracks.length).toBeGreaterThan(0);
    const cheek = tracks.find((t) => t.target === "hero.cheekRaise");
    const maxCheek = cheek ? Math.max(...(cheek.keys as Array<{ v: number }>).map((k) => Math.abs(k.v))) : 0;
    expect(maxCheek).toBeLessThan(0.05);
  });
});
