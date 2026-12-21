import { describe, it, expect } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planShots, evaluateAnimaticGate, type ShotPlanSpec } from "@animatic/cinematic";
import { createFullExecutor } from "@animatic/agent";

const SPEC: ShotPlanSpec = {
  width: 640,
  height: 360,
  duration: 10,
  fps: 30,
  subjects: [
    { id: "hero", x: 200, y: 300, height: 170 },
    { id: "side", x: 450, y: 300, height: 170 },
  ],
  lines: [
    { id: "l1", character: "hero", start: 0.5, end: 2.5 },
    { id: "l2", character: "side", start: 3, end: 4 },
    { id: "l3", character: "hero", start: 5, end: 9 },
  ],
};

describe("shot grammar (v4 P6)", () => {
  it("tiles the timeline, frames speakers, splits long takes, deterministic", () => {
    const plan = planShots(SPEC);
    expect(plan.shots.length).toBeGreaterThanOrEqual(4);
    expect(plan.shots[0]!.start).toBe(0);
    expect(plan.shots[plan.shots.length - 1]!.end).toBe(10);
    for (let i = 1; i < plan.shots.length; i++) {
      expect(Math.abs(plan.shots[i]!.start - plan.shots[i - 1]!.end)).toBeLessThan(0.011);
    }
    const kinds = plan.shots.map((s) => s.kind);
    expect(kinds).toContain("medium");
    expect(kinds).toContain("close-up"); // long hero line pushes in / reaction
    const heroShots = plan.shots.filter((s) => s.focalSubjectId === "hero");
    expect(heroShots.length).toBeGreaterThan(0);
    for (const s of heroShots) expect(s.camera.zoom).toBeGreaterThan(1);
    expect(plan.markers).toHaveLength(plan.shots.length);
    expect(JSON.stringify(planShots(SPEC))).toBe(JSON.stringify(plan));
    // Camera track has a one-frame cut key before a boundary.
    const zoom = plan.tracks.find((t) => t.target === "camera.zoom")!;
    const keys = zoom.keys as Array<{ t: number; v: number }>;
    const boundary = plan.shots[1]!.start;
    expect(keys.some((k) => Math.abs(k.t - (boundary - 1 / 30)) < 0.011)).toBe(true);
  });
  it("animatic gate passes the planned shots with full dialogue coverage", () => {
    const gate = evaluateAnimaticGate(SPEC, planShots(SPEC));
    expect(gate.pass).toBe(true);
    expect(gate.coveragePct).toBe(100);
    expect(gate.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("animatic gate fails when a line is not framed on its speaker", () => {
    const plan = planShots(SPEC);
    const tampered = {
      ...plan,
      shots: plan.shots.map((s) => ({ ...s, subjectIds: s.focalSubjectId === "hero" ? ["side"] : s.subjectIds })),
    };
    const gate = evaluateAnimaticGate(SPEC, tampered);
    expect(gate.pass).toBe(false);
    expect(gate.issues.some((i) => i.code === "SG001")).toBe(true);
    expect(gate.coveragePct).toBeLessThan(100);
  });
  it("animatic gate flags untiled timelines", () => {
    const plan = planShots(SPEC);
    const gappy = { ...plan, shots: plan.shots.slice(1) };
    const gate = evaluateAnimaticGate(SPEC, gappy);
    expect(gate.pass).toBe(false);
    expect(gate.issues.some((i) => i.code === "SG003")).toBe(true);
  });
});

describe("plan_shots tool", () => {
  it("dry-run reports the gate; apply appends camera tracks + markers", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-shots-"));
    const exec = createFullExecutor(workDir);
    expect((await exec.execute("create_project", { name: "shots", width: 640, height: 360, fps: 30, background: "#22304a" })).ok).toBe(true);
    expect((await exec.execute("add_character", { id: "hero", kind: "humanoid", x: 220, y: 310, height: 170 })).ok).toBe(true);
    expect((await exec.execute("add_character", { id: "side", kind: "humanoid", x: 440, y: 310, height: 170 })).ok).toBe(true);
    expect((await exec.execute("add_dialogue", { character: "hero", text: "Hello there, welcome in.", emotion: "happy" })).ok).toBe(true);
    expect((await exec.execute("add_dialogue", { character: "side", text: "Great to see you again.", emotion: "happy" })).ok).toBe(true);

    const tracksBefore = exec.project.scene.tracks.length;
    const dry = await exec.execute("plan_shots", {});
    expect(dry.ok).toBe(true);
    if (dry.ok) {
      const r = dry.result as { applied: boolean; gate: { pass: boolean }; shotCount: number };
      expect(r.applied).toBe(false);
      expect(r.shotCount).toBeGreaterThan(0);
    }
    expect(exec.project.scene.tracks.length).toBe(tracksBefore);

    const applied = await exec.execute("plan_shots", { apply: true });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      const r = applied.result as { applied: boolean; tracksAdded: number; markersAdded: number; gate: { pass: boolean; coveragePct: number } };
      expect(r.gate.pass).toBe(true);
      expect(r.gate.coveragePct).toBe(100);
      expect(r.applied).toBe(true);
      expect(r.tracksAdded).toBeGreaterThan(0);
      expect(r.markersAdded).toBeGreaterThan(0);
    }
    expect(exec.project.scene.markers.some((m) => m.name.startsWith("shot-"))).toBe(true);
  });
  it("fails structured when the scene has no characters", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "animatic-shots-empty-"));
    const exec = createFullExecutor(workDir);
    expect((await exec.execute("create_project", { name: "empty", width: 640, height: 360, fps: 30 })).ok).toBe(true);
    const res = await exec.execute("plan_shots", {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("NO_SUBJECTS");
  });
});
