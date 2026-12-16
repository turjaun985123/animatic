import { describe, it, expect } from "vitest";
import { Mulberry32, parseScene, applyPatch, PatchError, renderFrame, SceneBuilder } from "@animatic/core";
import { buildStickman, createRig } from "@animatic/rig";
import { walkCycle } from "@animatic/motion";
import { decodeWav } from "@animatic/lipsync";
import { g2p } from "@animatic/lipsync";
import { createExecutor, ToolError } from "@animatic/agent";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FUZZ_N = Math.max(50, Number.parseInt(process.env["ANIMATIC_FUZZ_CASES"] ?? "300", 10) || 300);
function randString(rand: Mulberry32, len: number): string {
  const alphabet = "abcXYZ019 _-.,:;!?\"'যমদূতহরিপদঅআই";
  let s = "";
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(rand.next() * alphabet.length)];
  return s;
}
function mutateJson(rand: Mulberry32, value: unknown, depth = 0): unknown {
  if (depth > 4) return value;
  const r = rand.next();
  if (Array.isArray(value)) {
    const arr = [...value];
    const op = rand.next();
    if (op < 0.3 && arr.length) arr.splice(Math.floor(rand.next() * arr.length), 1);
    else if (op < 0.6) arr.push(mutateJson(rand, randString(rand, 4), depth + 1));
    else if (arr.length) arr[Math.floor(rand.next() * arr.length)] = mutateJson(rand, arr[0], depth + 1);
    return arr;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
    const keys = Object.keys(out);
    const op = rand.next();
    if (op < 0.3 && keys.length) delete out[keys[Math.floor(rand.next() * keys.length)]!];
    else if (op < 0.6 && keys.length) { const k = keys[Math.floor(rand.next() * keys.length)]!; out[k] = mutateJson(rand, out[k], depth + 1); }
    else out[`x${Math.floor(rand.next() * 100)}`] = randString(rand, 6);
    return out;
  }
  if (r < 0.25) return randString(rand, 5);
  if (r < 0.4) return rand.next() * 1000 - 500;
  if (r < 0.5) return null;
  if (r < 0.6) return undefined;
  return value;
}

describe("fuzz: scene loader", () => {
  it("mutated scene JSON never crashes with non-Error / never hangs (300 cases)", () => {
    const rand = new Mulberry32(2024);
    const base = {
      version: 2, name: "fuzz", seed: 1,
      settings: { width: 320, height: 240, fps: 30, background: { color: "#fff" } },
      duration: 1, nodes: [{ id: "a", type: "shape", shape: { kind: "rect", points: [[0, 0], [10, 0], [10, 10]] } }],
      tracks: [], clips: [], markers: [], dialogue: [], audioTracks: [], style: {},
    };
    let okCount = 0, errCount = 0;
    for (let i = 0; i < FUZZ_N; i++) {
      const mutated = mutateJson(rand, JSON.parse(JSON.stringify(base)));
      try {
        parseScene(mutated);
        okCount++;
      } catch (e) {
        errCount++;
        expect(e).toBeInstanceOf(Error);
      }
    }
    expect(okCount + errCount).toBe(FUZZ_N);
    expect(errCount).toBeGreaterThan(20); // invalid mutations are rejected with Errors
  });
  it("random bytes never crash decodeWav (200 cases)", () => {
    const rand = new Mulberry32(77);
    for (let i = 0; i < Math.round(FUZZ_N * 2 / 3); i++) {
      const len = Math.floor(rand.next() * 200);
      const buf = Buffer.alloc(len);
      for (let j = 0; j < len; j++) buf[j] = Math.floor(rand.next() * 256);
      if (i % 3 === 0 && len >= 12) { buf.write("RIFF", 0); buf.write("WAVE", 8); }
      try { decodeWav(buf); } catch (e) { expect(e).toBeInstanceOf(Error); }
    }
  });
  it("fuzzed patch ops never crash the process (300 cases)", () => {
    const rand = new Mulberry32(99);
    const doc = { a: { b: [1, 2, 3] }, c: "x", n: 5 };
    for (let i = 0; i < FUZZ_N; i++) {
      const ops = [{
        op: (["add", "remove", "replace", "move", "copy", "test"] as const)[Math.floor(rand.next() * 6)]!,
        path: `/${randString(rand, 3).replace(/\s/g, "")}`,
        value: mutateJson(rand, 1, 3),
        from: `/a/b/${Math.floor(rand.next() * 4)}`,
      }];
      try {
        const out = applyPatch(doc, ops as never);
        JSON.stringify(out); // result must stay serializable
      } catch (e) {
        expect(e instanceof PatchError || e instanceof Error).toBe(true);
      }
    }
  });
  it("G2P fuzz: random unicode never throws, phonemes valid when produced", async () => {
    const rand = new Mulberry32(7);
    const { ARPABET_PHONEMES } = await import("@animatic/lipsync");
    for (let i = 0; i < Math.round(FUZZ_N * 2 / 3); i++) {
      const text = randString(rand, Math.floor(rand.next() * 40));
      const r = g2p(text);
      for (const p of r.phonemes) expect(ARPABET_PHONEMES).toContain(p.ph as never);
    }
  });
  it("tool API fuzz: every random call returns structured result (200 cases)", async () => {
    const rand = new Mulberry32(31);
    const work = await mkdtemp(join(tmpdir(), "animatic-fuzz-"));
    const exec = createExecutor(work);
    const toolNames = [...exec.tools.keys()];
    for (let i = 0; i < Math.round(FUZZ_N * 2 / 3); i++) {
      const name = rand.next() < 0.85 ? toolNames[Math.floor(rand.next() * toolNames.length)]! : `nope${Math.floor(rand.next() * 100)}`;
      const input = mutateJson(rand, { t: 0.5, id: "x", character: "hero", text: "hi" }, 0);
      const result = await exec.execute(name, input);
      expect(typeof result.ok).toBe("boolean");
      if (!result.ok) {
        expect(result.error.code).toBeTruthy();
        expect(result.error.hint.length).toBeGreaterThan(0);
        expect(result.error.message).toBeTruthy();
      }
    }
    void ToolError;
  });
});

describe("photosensitivity flash lint", () => {
  it("flags >3 luminance flashes/sec, passes steady scenes", async () => {
    const { flashLintFromSamples, flashLintScene } = await import("@animatic/agent");
    const strobe = Array.from({ length: 61 }, (_, i) => ({ t: i / 30, lum: i % 2 === 0 ? 0.95 : 0.05, red: i % 2 === 0 ? 0.9 : 0.1 }));
    const issues = flashLintFromSamples(strobe);
    expect(issues.some((i) => i.code === "photosensitive-flash")).toBe(true);
    const steady = Array.from({ length: 61 }, (_, i) => ({ t: i / 30, lum: 0.5, red: 0.5 }));
    expect(flashLintFromSamples(steady)).toEqual([]);
    // scene-level: alternating black/white overlay strobe
    const { SceneBuilder: SB, scalarTrack: ST, discreteTrack: DT, renderFrame: RF } = await import("@animatic/core");
    void SB; void ST; void DT; void RF;
    const scene = (await import("@animatic/core")).SceneBuilder.create({ width: 160, height: 90, fps: 30, background: "#000000", duration: 1 })
      .shape("flash", { kind: "rect", points: [[0, 0], [160, 0], [160, 90], [0, 90]], fill: "#ffffff" })
      .addTrack((await import("@animatic/core")).scalarTrack("flash.opacity", Array.from({ length: 31 }, (_, i) => ({ t: i / 30, v: i % 2 === 0 ? 1 : 0 }))))
      .build();
    const sceneIssues = flashLintScene(scene, { width: 160, height: 90 });
    expect(sceneIssues.some((i) => i.code === "photosensitive-flash")).toBe(true);
  });
});

describe("property tests", () => {
  it("patch then inverse patch is identity (add/replace/remove)", () => {
    const doc = { a: { b: [1, 2, 3] }, c: "x" } as unknown;
    const ops = [
      { op: "replace" as const, path: "/c", value: "y" },
      { op: "add" as const, path: "/a/b/-", value: 4 },
      { op: "add" as const, path: "/new", value: { deep: [true] } },
    ];
    const inverse = [
      { op: "remove" as const, path: "/new" },
      { op: "remove" as const, path: "/a/b/3" },
      { op: "replace" as const, path: "/c", value: "x" },
    ];
    const after = applyPatch(doc, ops);
    const restored = applyPatch(after, inverse);
    expect(restored).toEqual(doc);
  });
  it("migration is idempotent: v1 -> v2 -> v2 deep-equal", () => {
    const v1 = { version: 1, name: "old", width: 640, height: 360, fps: 24, duration: 2, nodes: [{ id: "g", type: "group" }, { id: "s", type: "shape", parent: "g", shape: { kind: "rect", points: [[0, 0], [5, 5]] } }] };
    const once = parseScene(JSON.parse(JSON.stringify(v1)));
    const twice = parseScene(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
    expect(once.settings.fps).toBe(24);
    expect(once.nodes[0]!.type).toBe("group");
  });
  it("timeline sampling is monotonic: walk root.x non-decreasing over time", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const walk = walkCycle("hero", rig, { distance: 300, start: { x: 50, y: 300 } });
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#fff", duration: walk.duration })
      .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
      .addTracks(walk.tracks as never)
      .build();
    let prev = -Infinity;
    for (let f = 0; f <= Math.floor(walk.duration * 30); f++) {
      const fs = renderFrame(scene, f / 30);
      const x = fs.nodes.find((n) => n.id === "hero")!.character!.root.x;
      expect(x).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = x;
    }
    expect(prev).toBeCloseTo(350, 0);
  });
});
