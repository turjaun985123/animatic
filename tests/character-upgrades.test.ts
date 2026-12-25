import { describe, it, expect } from "vitest";
import {
  buildHumanoid, buildStickman, createRig, solveFK, getPose, listPoses, blendPoses, clampAngleLimits, solveTwoBoneIK, solveFABRIK, solveCCD,
  slotTrackKeys, SpringBoneChain, mirrorPose, blendManyPoses, samplePoseSequence, emotion, listEmotions, breathingPose, weightShiftPose,
  blinkAt, saccadeAt, blendHandPoses, reachHand, lookAtPose, centerOfMass, balanceOf, groundPose, retargetPose, validateCharacterDef,
  buildBodyType, BODY_TYPES, attachHands,
} from "@animatic/rig";
const rig = () => createRig(buildStickman({ height: 180 }));
const deg = (d: number) => (d * Math.PI) / 180;

describe("character bug fixes", () => {
  it("blend keeps scale at 1", () => { expect(blendPoses({ torso: { rot: 1 } }, {}, 0.5)["torso"]!.scaleX).toBe(1); });
  it("arm poses open outward", () => {
    for (const name of ["tpose", "shrug"]) {
      const b = solveFK(rig(), getPose(name));
      expect(b["hand_L"]!.origin.x, name).toBeLessThan(b["upperArm_L"]!.origin.x);
      expect(b["hand_R"]!.origin.x, name).toBeGreaterThan(b["upperArm_R"]!.origin.x);
    }
    const w = solveFK(rig(), getPose("wave"));
    expect(w["hand_R"]!.origin.x).toBeGreaterThan(w["upperArm_R"]!.origin.x);
  });
  it("keeps hairStyle and rejects bad options", () => {
    expect(buildHumanoid({ hairStyle: "ponytail" }).params["hairStyle"]).toBe("ponytail");
    expect(() => buildHumanoid({ height: -1 })).toThrow();
  });
  it("solvers", () => {
    expect(clampAngleLimits(deg(-200), [0, deg(90)])).toBeCloseTo(deg(90), 6);
    const r = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 60, y: 30 }, Math.PI / 2, { a: [0, 0] });
    expect(r.reachable).toBe(false);
    expect(r.elbow.x).toBeCloseTo(50, 6);
    expect(() => solveFABRIK([{ x: 0, y: 0 }, { x: 1, y: 0 }], [], { x: 1, y: 1 })).toThrow();
    const target = { x: 40, y: -100 };
    const root: [number, number, number, number, number, number] = [1, 0, 0, 1, 100, 0];
    const p = solveCCD(rig(), {}, [{ bone: "forearm_R", point: "tip", pos: { x: target.x + 100, y: target.y } }], { rootMat: root, iterations: 40 });
    expect(solveFK(rig(), p, root)["forearm_R"]!.tip.x).toBeCloseTo(140, 0);
    expect(() => new SpringBoneChain([10], { stiffness: 0.2, damping: 2 }, () => [])).toThrow();
  });
  it("part assignments end at `to`", () => {
    expect(slotTrackKeys("mouth", [{ slot: "mouth", part: "A", from: 1, to: 2 }])).toEqual([{ t: 1, v: "A" }, { t: 2, v: "rest" }]);
  });
});
describe("character features", () => {
  it("all poses solve to finite numbers", () => {
    for (const n of listPoses()) for (const b of Object.values(solveFK(rig(), getPose(n)))) expect(Number.isFinite(b.tip.x + b.tip.y), n).toBe(true);
  });
  it("mirror is its own inverse", () => { const p = getPose("wave"); expect(mirrorPose(mirrorPose(p))).toEqual(p); });
  it("blending and sequences", () => {
    expect(blendManyPoses([{ pose: { head: { rot: 1 } }, weight: 1 }, { pose: {}, weight: 3 }])["head"]!.rot).toBeCloseTo(0.25, 6);
    const keys = [{ t: 0, pose: "stand" }, { t: 2, pose: { head: { rot: 1 } } }];
    expect(samplePoseSequence(keys, 1)["head"]!.rot).toBeCloseTo(0.5, 6);
  });
  it("emotions and idle layers are deterministic", () => {
    for (const n of listEmotions()) expect(emotion(n, 0).channels.brow).toBeCloseTo(0.3, 6);
    expect(breathingPose(1)).toEqual(breathingPose(1));
    expect(weightShiftPose(0, 180)["hips"]!.y).toBeCloseTo(0, 6);
    const blinks = Array.from({ length: 600 }, (_, i) => blinkAt(i / 60, 4));
    expect(Math.max(...blinks)).toBeGreaterThan(0.8);
    expect(saccadeAt(5, 2)).toEqual(saccadeAt(5, 2));
    const d = attachHands(buildStickman());
    expect(Object.keys(blendHandPoses("hand_L", "open", "fist", 0.5)).every((n) => d.rig.bones.some((b) => b.name === n))).toBe(true);
  });
  it("reach and look", () => {
    const r = rig(), shoulder = solveFK(r)["upperArm_R"]!.origin, target = { x: shoulder.x + 30, y: shoulder.y + 10 };
    const out = reachHand(r, "R", target);
    expect(out.reachable).toBe(true);
    expect(solveFK(r, out.pose)["forearm_R"]!.tip.x).toBeCloseTo(target.x, 3);
    expect(lookAtPose(r, { x: 200, y: -180 })["head"]!.rot).toBeGreaterThan(0);
  });
  it("balance, grounding, retargeting", () => {
    const r = rig();
    expect(balanceOf(r).balanced).toBe(true);
    expect(centerOfMass(r).y).toBeLessThan(0);
    const g = solveFK(r, groundPose(r, getPose("crouch")));
    expect(Math.max(g["foot_L"]!.tip.y, g["foot_R"]!.tip.y, g["foot_L"]!.origin.y, g["foot_R"]!.origin.y)).toBeCloseTo(0, 4);
    expect(retargetPose({ root: { y: 10 } }, 100, 200)["root"]!.y).toBe(20);
  });
  it("validation and body types", () => {
    for (const t of Object.keys(BODY_TYPES)) expect(validateCharacterDef(buildBodyType(t)), t).toEqual([]);
    const bad = buildStickman(); bad.roles["head"] = "nope";
    expect(validateCharacterDef(bad)).toHaveLength(1);
  });
});
