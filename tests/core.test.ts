import { describe, it, expect } from "vitest";
import {
  Mulberry32, Xoshiro128, SimplexNoise, EASINGS, EASING_NAMES, cubicBezier, springStep,
  evaluateTrack, scalarTrack, discreteTrack, applyPatch, parseScene, SceneBuilder, renderFrame,
  frameToTime, timeToFrame, normalizeTransform, transformToMat, applyMat,
} from "@animatic/core";

describe("prng", () => {
  it("mulberry32 deterministic + in range", () => {
    const a = new Mulberry32(42), b = new Mulberry32(42);
    const seqA = Array.from({ length: 100 }, () => a.next());
    const seqB = Array.from({ length: 100 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(seqA.every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it("xoshiro deterministic", () => {
    const a = new Xoshiro128("seed"), b = new Xoshiro128("seed");
    expect(Array.from({ length: 50 }, () => a.next())).toEqual(Array.from({ length: 50 }, () => b.next()));
  });
});

describe("noise", () => {
  it("deterministic, bounded, varies", () => {
    const n1 = new SimplexNoise(7), n2 = new SimplexNoise(7);
    expect(n1.noise2D(1.3, 2.1)).toBeCloseTo(n2.noise2D(1.3, 2.1), 12);
    let max = 0; for (let i = 0; i < 200; i++) max = Math.max(max, Math.abs(n1.noise2D(i * 0.1, i * 0.07)));
    expect(max).toBeLessThan(1.2); expect(max).toBeGreaterThan(0.3);
  });
});

describe("easing", () => {
  it("all easings hit endpoints", () => {
    for (const name of EASING_NAMES) {
      const f = EASINGS[name];
      expect(f(0), name).toBeCloseTo(0, 5);
      expect(f(1), name).toBeCloseTo(1, 5);
    }
  });
  it("monotonic easings are non-decreasing", () => {
    for (const name of ["linear", "quadIn", "quadOut", "cubicInOut", "sineInOut", "expoOut", "circOut", "smooth"] as const) {
      const f = EASINGS[name]; let prev = -Infinity;
      for (let i = 0; i <= 100; i++) { const v = f(i / 100); expect(v, `${name}@${i}`).toBeGreaterThanOrEqual(prev - 1e-9); prev = v; }
    }
  });
  it("cubic-bezier identity + endpoints", () => {
    const id = cubicBezier(0, 0, 1, 1);
    expect(id(0.37)).toBeCloseTo(0.37, 4);
    const ease = cubicBezier(0.42, 0, 0.58, 1);
    expect(ease(0.5)).toBeCloseTo(0.5, 4); expect(ease(0)).toBe(0); expect(ease(1)).toBe(1);
  });
  it("analytic spring matches numeric integration (underdamped)", () => {
    // numeric RK4 integration of m x'' = -k(x-1) - c x'
    const k = 180, c = 8, m = 1.2;
    const omega = Math.sqrt(k / m), zeta = c / (2 * Math.sqrt(k * m));
    let x = 0, v = 0; const dt = 1e-4;
    const accel = (xx: number, vv: number) => (-k * (xx - 1) - c * vv) / m;
    for (let i = 0; i < 5000; i++) {
      const t = i * dt;
      const a1 = accel(x, v);
      const a2 = accel(x + v * dt / 2, v + a1 * dt / 2);
      x += v * dt; v += a2 * dt;
      if (i % 1000 === 0) expect(springStep(t, { stiffness: k, damping: c, mass: m })).toBeCloseTo(x, 1);
    }
    expect(omega).toBeGreaterThan(0); expect(zeta).toBeLessThan(1);
    expect(springStep(5, { stiffness: k, damping: c, mass: m })).toBeCloseTo(1, 2);
  });
  it("spring overdamped/critical converge without overshoot", () => {
    for (const spec of [{ stiffness: 100, damping: 30, mass: 1 }, { stiffness: 100, damping: 20, mass: 1 }]) {
      let prev = 0;
      for (let i = 0; i <= 40; i++) { const v = springStep(i * 0.1, spec); expect(v).toBeGreaterThanOrEqual(prev - 1e-9); expect(v).toBeLessThanOrEqual(1.0001); prev = v; }
    }
  });
});

describe("time", () => {
  it("frame<->time no drift over 100k frames", () => {
    for (const f of [0, 1, 29, 30, 12345, 100000]) expect(timeToFrame(frameToTime(f, 30), 30)).toBe(f);
  });
});

describe("tracks", () => {
  it("scalar interp + easing + hold", () => {
    const tr = scalarTrack("a.x", [{ t: 0, v: 0 }, { t: 1, v: 10, ease: "linear" }]);
    expect(evaluateTrack(tr, 0.5)).toBeCloseTo(5);
    const hold = scalarTrack("a.x", [{ t: 0, v: 1, hold: true }, { t: 1, v: 3 }]);
    expect(evaluateTrack(hold, 0.99)).toBe(1);
    expect(evaluateTrack(hold, 5)).toBe(3);
  });
  it("loop and pingpong", () => {
    const loop = scalarTrack("a.x", [{ t: 0, v: 0 }, { t: 1, v: 10 }], { loop: "loop" });
    expect(evaluateTrack(loop, 1.5)).toBeCloseTo(5);
    const pp = scalarTrack("a.x", [{ t: 0, v: 0 }, { t: 1, v: 10 }], { loop: "pingpong" });
    expect(evaluateTrack(pp, 1.5)).toBeCloseTo(5);
    expect(evaluateTrack(pp, 2.5)).toBeCloseTo(5);
  });
  it("discrete holds previous", () => {
    const tr = discreteTrack("a.mouth", [{ t: 0, v: "rest" }, { t: 1, v: "AI" }]);
    expect(evaluateTrack(tr, 0.9)).toBe("rest");
    expect(evaluateTrack(tr, 1.0)).toBe("AI");
  });
});

describe("patch", () => {
  it("add/replace/remove/move/copy/test + root replace", () => {
    const doc = { a: { b: [1, 2, 3] }, c: 5 } as unknown;
    const out = applyPatch(doc, [
      { op: "replace", path: "/c", value: 6 },
      { op: "add", path: "/a/b/-", value: 4 },
      { op: "copy", from: "/c", path: "/d" },
      { op: "move", from: "/a/b/0", path: "/a/b/2" },
      { op: "test", path: "/c", value: 6 },
      { op: "remove", path: "/a/b/0" },
    ]);
    expect(out).toEqual({ a: { b: [3, 1, 4] }, c: 6, d: 6 });
    expect(() => applyPatch(doc, [{ op: "test", path: "/c", value: 99 }])).toThrow();
  });
});

describe("scene + builder + determinism", () => {
  function demoScene() {
    return SceneBuilder.create({ width: 320, height: 240, fps: 30, background: "#101018" })
      .shape("ground", { kind: "rect", points: [[0, 200], [320, 200], [320, 240], [0, 240]], fill: "#334" })
      .text("title", "HELLO", { x: 10, y: 40 }, { fontSize: 20, fill: "#fff" })
      .marker("mid", 1.0)
      .addTrack(scalarTrack("title.x", [{ t: 0, v: 0 }, { t: 2, v: 100 }]))
      .build();
  }
  it("builder compiles + validates + migrates v1", () => {
    const s = demoScene();
    expect(s.settings.width).toBe(320);
    const v1 = { version: 1, width: 640, height: 360, fps: 24, nodes: [{ id: "g", type: "group", parent: null }, { id: "s", type: "shape", parent: "g", shape: { kind: "rect", points: [[0, 0]] } }] };
    const migrated = parseScene(v1);
    expect(migrated.version).toBe(3);
    expect(migrated.settings.fps).toBe(24);
    expect(migrated.nodes[0]!.type).toBe("group");
  });
  it("renderFrame pure + deterministic + transform math", () => {
    const s = demoScene();
    const f1 = renderFrame(s, 0.5), f2 = renderFrame(s, 0.5), f3 = renderFrame(s, 1.5);
    expect(JSON.stringify(f1)).toBe(JSON.stringify(f2));
    expect(JSON.stringify(f1)).not.toBe(JSON.stringify(f3));
    const m = transformToMat(normalizeTransform({ x: 10, y: 20, rot: Math.PI / 2, pivotX: 5 }));
    const p = applyMat(m, { x: 5, y: 0 });
    expect(p.x).toBeCloseTo(10, 6); expect(p.y).toBeCloseTo(20, 6);
  });
});
