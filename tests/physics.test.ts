import { describe, it, expect } from "vitest";
import { PhysicsSim, simulatePhysics, bodyTracks, type WorldSpec } from "@animatic/physics";

const dropSpec: WorldSpec = {
  gravity: 1200, groundY: 400,
  bodies: [
    { id: "ball", kind: "circle", x: 100, y: 40, radius: 15, mass: 1, friction: 0.4, restitution: 0.55 },
    { id: "crate", kind: "box", x: 230, y: 60, w: 44, h: 44, mass: 2, friction: 0.6, restitution: 0.15 },
    { id: "floor", kind: "box", x: 200, y: 430, w: 500, h: 40, mass: 0, friction: 0.8, restitution: 0.1 },
  ],
};
describe(" rigid body physics", () => {
  it("ball falls, bounces on ground, settles", () => {
    const sim = new PhysicsSim(dropSpec);
    const yMid = sim.stateAt(0.35).find((b) => b.id === "ball")!.y;
    expect(yMid).toBeGreaterThan(100); // fell
    const end = sim.stateAt(4).find((b) => b.id === "ball")!;
    expect(end.y).toBeGreaterThan(360); // near ground (400 - r)
    expect(end.y).toBeLessThan(400);
    const events = sim.eventsUpTo(4);
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((e) => e.a === "ball")).toBe(true);
  });
  it("deterministic: two sims identical; random access == sequential", () => {
    const a = simulatePhysics(dropSpec, 2, { sampleFps: 30 });
    const b = simulatePhysics(dropSpec, 2, { sampleFps: 30 });
    expect(a.samples["ball"]).toEqual(b.samples["ball"]);
    expect(a.contacts.map((c) => c.t)).toEqual(b.contacts.map((c) => c.t));
    const sim = new PhysicsSim(dropSpec);
    const seq = sim.stateAt(1.7);
    const back = sim.stateAt(0.4);
    const again = sim.stateAt(1.7);
    expect(again).toEqual(seq);
    const sim2 = new PhysicsSim(dropSpec);
    expect(sim2.stateAt(0.4)).toEqual(back);
    expect(sim2.stateAt(1.7)).toEqual(seq);
  });
  it("circle-circle collision transfers momentum", () => {
    const spec: WorldSpec = {
      gravity: 0,
      bodies: [
        { id: "a", kind: "circle", x: 0, y: 0, radius: 12, vx: 120, mass: 1, restitution: 0.9, friction: 0 },
        { id: "b", kind: "circle", x: 120, y: 0, radius: 12, vx: -20, mass: 1, restitution: 0.9, friction: 0 },
      ],
    };
    const sim = new PhysicsSim(spec);
    const after = sim.stateAt(1.2);
    const a = after.find((x) => x.id === "a")!, b = after.find((x) => x.id === "b")!;
    expect(a.vx).toBeLessThan(0); // bounced back
    expect(b.vx).toBeGreaterThan(50);
  });
  it("distance joint keeps bodies apart; spring pulls together", () => {
    const spec: WorldSpec = {
      gravity: 0,
      bodies: [
        { id: "anchor", kind: "circle", x: 0, y: 0, radius: 8, mass: 0 },
        { id: "bob", kind: "circle", x: 200, y: 0, radius: 10, mass: 1 },
      ],
      joints: [{ type: "distance", a: "anchor", b: "bob", length: 100 }],
    };
    const sim = new PhysicsSim(spec);
    const p = sim.stateAt(1).find((x) => x.id === "bob")!;
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 0);
    const springSpec: WorldSpec = {
      gravity: 0,
      bodies: [
        { id: "anchor", kind: "circle", x: 0, y: 0, radius: 8, mass: 0 },
        { id: "bob", kind: "circle", x: 200, y: 0, radius: 10, mass: 1 },
      ],
      joints: [{ type: "spring", a: "anchor", b: "bob", length: 60, stiffness: 90, damping: 2 }],
    };
    const sim2 = new PhysicsSim(springSpec);
    const p2 = sim2.stateAt(1.5).find((x) => x.id === "bob")!;
    expect(Math.hypot(p2.x, p2.y)).toBeLessThan(150);
  });
  it("bodyTracks sampled at fps are finite and start at spec positions", () => {
    const tracks = bodyTracks(dropSpec, 1, { fps: 20, prefix: "prop:" });
    const ballX = tracks.find((t) => t.target === "prop:ball.x")!;
    expect(ballX).toBeDefined();
    const keys = ballX.keys as Array<{ t: number; v: number }>;
    expect(keys[0]!.v).toBe(100);
    expect(keys.every((k) => Number.isFinite(k.v))).toBe(true);
  });
  it("sleeping: resting body eventually sleeps", () => {
    const sim = new PhysicsSim(dropSpec);
    const end = sim.stateAt(6).find((b) => b.id === "ball")!;
    expect(Math.abs(end.vy)).toBeLessThan(1);
  });
});
