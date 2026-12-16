import { describe, it, expect } from "vitest";
import { buildStickman, buildBlob, buildHumanoid, createRig, solveFK, solveTwoBoneIK, solveFABRIK, solveLookAt, blendPoses, getPose, SpringBoneChain, clampAngleLimits } from "@animatic/rig";
import { deg } from "@animatic/core";

describe("characters", () => {
  it("builders produce complete rigs with all roles", () => {
    for (const def of [buildStickman(), buildBlob({ height: 120 }), buildHumanoid({ hair: true })]) {
      const rig = createRig(def);
      for (const role of ["head", "torso", "upperArm_L", "upperArm_R", "thigh_L", "thigh_R", "shin_L", "foot_R", "hand_L"]) {
        expect(rig.bones.has(def.roles[role]!), role).toBe(true);
      }
      const bones = solveFK(rig);
      // head top above hips above ground (screen y down: smaller y = up)
      expect(bones["head"]!.tip.y).toBeLessThan(bones["hips"]!.origin.y);
      expect(bones["hips"]!.origin.y).toBeCloseTo(-def.height * 0.46, 5);
      expect(bones["foot_L"]!.tip.y).toBeCloseTo(0, 4);
    }
  });
  it("parametric height scales", () => {
    const a = solveFK(createRig(buildStickman({ height: 100 })));
    const b = solveFK(createRig(buildStickman({ height: 200 })));
    expect(Math.abs(b["head"]!.tip.y) / Math.abs(a["head"]!.tip.y)).toBeCloseTo(2, 5);
  });
});

describe("FK + poses", () => {
  it("rotating thigh rotates shin (hierarchy)", () => {
    const rig = createRig(buildStickman());
    const rest = solveFK(rig);
    const bent = solveFK(rig, { thigh_L: { rot: deg(40) } });
    expect(bent["shin_L"]!.origin.x).not.toBeCloseTo(rest["shin_L"]!.origin.x, 3);
    expect(bent["thigh_R"]!.tip.x).toBeCloseTo(rest["thigh_R"]!.tip.x, 6);
  });
  it("pose blend shortest angle + library", () => {
    const a = { upperArm_L: { rot: deg(170) } }, b = { upperArm_L: { rot: deg(-170) } };
    const mid = blendPoses(a, b, 0.5);
    expect(Math.abs(mid["upperArm_L"]!.rot!)).toBeGreaterThan(deg(175));
    expect(getPose("wave")["upperArm_R"]).toBeDefined();
    expect(() => getPose("nope")).toThrow();
  });
  it("angle limits clamp shortest representation", () => {
    expect(clampAngleLimits(deg(400), [0, deg(90)])).toBeCloseTo(deg(40), 6);
    expect(clampAngleLimits(deg(-20), [0, deg(90)])).toBe(0);
  });
});

describe("IK", () => {
  it("2-bone reaches target, elbow on pole side", () => {
    const r = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 60, y: 30 }, Math.PI / 2);
    expect(r.reachable).toBe(true);
    expect(Math.hypot(r.end.x - 60, r.end.y - 30)).toBeLessThan(1e-6);
    expect(Math.hypot(r.elbow.x - 0, r.elbow.y - 0)).toBeCloseTo(50, 4);
    expect(Math.hypot(r.end.x - r.elbow.x, r.end.y - r.elbow.y)).toBeCloseTo(40, 4);
    // pole down (+y): elbow below the root->target line
    const cross = 60 * r.elbow.y - 30 * r.elbow.x;
    expect(cross).toBeGreaterThan(0);
  });
  it("2-bone clamps unreachable targets", () => {
    const r = solveTwoBoneIK({ x: 0, y: 0 }, 30, 30, { x: 500, y: 0 }, 0);
    expect(r.reachable).toBe(false);
    expect(Math.hypot(r.end.x, r.end.y)).toBeLessThan(60);
  });
  it("FABRIK converges and respects segment lengths", () => {
    const init = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 60, y: 10 }, { x: 80, y: 30 }];
    const lengths = [30, 35, 25];
    const r = solveFABRIK(init, lengths, { x: 40, y: 50 }, { tolerance: 1e-3 });
    expect(r.error).toBeLessThan(0.1);
    expect(r.points[0]).toEqual({ x: 0, y: 0 });
    for (let i = 1; i < r.points.length; i++) {
      const d = Math.hypot(r.points[i]!.x - r.points[i - 1]!.x, r.points[i]!.y - r.points[i - 1]!.y);
      expect(d).toBeCloseTo(lengths[i - 1]!, 3);
    }
    const far = solveFABRIK(init, lengths, { x: 1000, y: 0 });
    expect(far.success).toBe(false);
  });
  it("look-at aims at target", () => {
    expect(solveLookAt({ x: 0, y: 0 }, { x: 0, y: -10 })).toBeCloseTo(-Math.PI / 2, 6);
  });
});

describe("spring bones", () => {
  it("deterministic random access + settles under gravity", () => {
    const make = () => new SpringBoneChain([20, 18], { stiffness: 0.2, damping: 0.95, gravity: 900 }, (tau) => {
      const sway = Math.sin(tau * 2) * 10;
      return [{ x: sway, y: 0 }, { x: sway + 20, y: 2 }, { x: sway + 38, y: 4 }];
    });
    const a = make(), b = make();
    expect(a.pointsAt(1.37)).toEqual(b.pointsAt(1.37));
    expect(a.pointsAt(0.5)).toEqual(b.pointsAt(0.5)); // backward random access via checkpoints
    const pts = a.pointsAt(2);
    expect(pts[2]!.y).toBeGreaterThan(pts[0]!.y); // fell downward
    const seg = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
    expect(seg).toBeCloseTo(20, 1);
  });
});
