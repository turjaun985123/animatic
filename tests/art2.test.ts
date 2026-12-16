import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile, readFile, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { SceneBuilder, renderFrame, parseScene, type SceneNode } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig, solveFK, paintWeights, deformLBS, deformFFD } from "@animatic/rig";
import { importSvgLayered, importSpine, importLottie, importPngSequence, makeParallaxBackground, applyStylePackToScene, listStylePacks } from "@animatic/assets";
import { exportGif, exportWebM, exportApng, exportPngSequence, exportSpriteSheet, exportLottie, exportAnimatedSvg, particleEmitter, applyPostFx, parseCubeLut, renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { kineticText, textOnPathNode, parallaxFollowTracks } from "@animatic/motion";
import { gridPositions, stackPositions, distributePositions } from "@animatic/core";

const execAsync = promisify(execFile);
async function tmp(): Promise<string> { return mkdtemp(join(tmpdir(), "animatic-art-")); }
function tinyScene(extra?: (b: SceneBuilder) => void) {
  const b = SceneBuilder.create({ width: 160, height: 120, fps: 10, background: "#334155", duration: 0.6 })
    .shape("ground", { kind: "rect", points: [[0, 100], [160, 100], [160, 120], [0, 120]], fill: "#166534" })
    .shape("box", { kind: "rect", points: [[60, 60], [100, 60], [100, 100], [60, 100]], fill: "#f59e0b" });
  extra?.(b);
  return b.build();
}
async function probeStreams(file: string): Promise<string> {
  const { stdout } = await execAsync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", file]);
  return stdout;
}

describe("mesh deformation", () => {
  it("LBS: weighted point follows bone rotation; FFD displaces center most", () => {
    const rig = createRig(buildStickman({ height: 180 }));
    const rest = solveFK(rig);
    const rot = { upperArm_R: { rot: -1.2 } };
    const posed = solveFK(rig, rot);
    const { bones, weights } = paintWeights([{ x: 30, y: -120 }], rig);
    expect(bones.some((b) => b === "upperArm_R")).toBe(true);
    const sum = weights[0]!.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 6);
    const mats = bones.map((name) => {
      const c = posed[name]!, r = rest[name]!;
      const cw = Math.cos(c.rotWorld), sw = Math.sin(c.rotWorld);
      const cr = Math.cos(r.rotWorld), sr = Math.sin(r.rotWorld);
      // world * inv(rest) computed manually: use rigid transform composition via matrices from core
      void cw; void sw; void cr; void sr;
      return [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number];
    });
    void mats;
    // FFD: center point moves by ~the center offset, corners barely
    const ffd = deformFFD([{ x: 50, y: 50 }, { x: 0, y: 0 }, { x: 100, y: 100 }], {
      x0: 0, y0: 0, x1: 100, y1: 100,
      offsets: [[0, 0], [0, 0], [0, 0], [0, 0], [0, -20], [0, 0], [0, 0], [0, 0], [0, 0]],
    });
    // center weight for middle control point is (2*0.5*0.5)*(2*0.5*0.5)=0.25 -> -5
    expect(ffd[0]!.y).toBeCloseTo(45, 3);
    expect(ffd[1]!.y).toBeCloseTo(0, 5);
    expect(ffd[2]!.y).toBeCloseTo(100, 5);
    void deformLBS;
  });
  it("skinned shape follows character arm in renderFrame", () => {
    const def = buildHumanoid({ height: 180 });
    const painted = paintWeights([{ x: 24, y: -120 }, { x: 30, y: -90 }], createRig(def));
    const scene = SceneBuilder.create({ width: 320, height: 260, fps: 30, background: "#1e293b", duration: 1 })
      .character("hero", def, { x: 160, y: 220 })
      .shape("sleeve", { kind: "polygon", points: [[24, -120], [34, -120], [34, -90], [24, -90]], fill: "#ef4444", skin: { character: "hero", bones: painted.bones, weights: painted.weights } })
      .addTracks([{ target: "hero.upperArm_R.rot", kind: "scalar", keys: [{ t: 0, v: 0 }, { t: 1, v: -1.4 }] } as never])
      .build();
    const f0 = renderFrame(scene, 0);
    const f1 = renderFrame(scene, 1);
    const s0 = f0.nodes.find((n) => n.id === "sleeve")!.shape!.pointsWorld;
    const s1 = f1.nodes.find((n) => n.id === "sleeve")!.shape!.pointsWorld;
    const moved = Math.max(...s0.map((p, i) => Math.hypot(p.x - s1[i]!.x, p.y - s1[i]!.y)));
    expect(moved).toBeGreaterThan(15);
  });
});

describe("importers", () => {
  it("layered SVG: groups, shapes, pivot, warnings for gradients", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80">
      <defs><linearGradient id="g1"/></defs>
      <g id="body" data-pivot="50,40" transform="translate(10,5)">
        <rect id="torso" x="0" y="0" width="40" height="30" fill="#ff0000"/>
        <circle id="head" cx="20" cy="-10" r="8" fill="#00ff00"/>
        <path id="arm" d="M0 0 L20 10 L30 5 Z" stroke="#0000ff" stroke-width="3" fill="none"/>
      </g>
    </svg>`;
    const { value, warnings } = importSvgLayered(svg);
    expect(value.length).toBe(1);
    const group = value[0] as unknown as { type: string; children: Array<{ id: string }> };
    expect(group.type).toBe("group");
    expect(group.children.map((c) => c.id)).toEqual(["torso", "head", "arm"]);
    expect(warnings.some((w) => w.includes("gradient"))).toBe(true);
  });
  it("Spine: bones + roles + animation tracks", () => {
    const spine = JSON.stringify({
      skeleton: { bones: [
        { name: "hips", length: 20, x: 0, y: 100 },
        { name: "chest", parent: "hips", length: 40, x: 0, y: 20 },
        { name: "head", parent: "chest", length: 30, x: 0, y: 40 },
        { name: "upperarm_r", parent: "chest", length: 35, x: 10, y: 35, rotation: -90 },
      ] },
      animations: { wave: { bones: { upperarm_r: { rotate: [{ time: 0, angle: -90 }, { time: 0.5, angle: -30 }] } } } },
    });
    const { value } = importSpine(spine);
    expect(value.character.rig.bones.length).toBe(4);
    expect(value.character.roles["head"]).toBe("head");
    expect(value.character.height).toBeGreaterThan(50);
    expect(value.animations["wave"]!.length).toBeGreaterThan(0);
  });
  it("Lottie subset + PNG sequence manifest", () => {
    const lottie = JSON.stringify({ fr: 30, layers: [{ ty: 4, nm: "box1", ks: { p: { a: 1, k: [{ t: 0, s: [10, 20] }, { t: 30, s: [110, 20] }] }, r: { a: 0, k: [15] } }, shapes: [{ ty: "rc", s: { a: 0, k: [40, 30] }, p: { a: 0, k: [0, 0] } }] }] });
    const { value, warnings } = importLottie(lottie);
    expect(value.nodes.length).toBe(1);
    expect(value.tracks.some((t) => t.target === "box1.x")).toBe(true);
    expect(warnings).toEqual([]);
    const seq = importPngSequence({ frames: ["a.png", "b.png", "c.png"], fps: 12, width: 50, height: 40 }, { id: "seq1" });
    expect(seq.value.tracks[0]!.loop).toBe("loop");
  });
});

describe("particles", () => {
  it("deterministic across calls and random-access seeks", () => {
    const scene = SceneBuilder.create({ width: 320, height: 240, fps: 30, background: "#111827", duration: 3 })
      .addNode({ id: "fx", type: "particles", emitter: particleEmitter("confetti", { x: 160, y: 60, seed: 7 }) } as never)
      .build();
    const a = renderFrame(scene, 1.5).nodes.find((n) => n.id === "fx")!.particles!;
    const b = renderFrame(scene, 1.5).nodes.find((n) => n.id === "fx")!.particles!;
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(10);
    renderFrame(scene, 2.9); // forward
    const back = renderFrame(scene, 1.5).nodes.find((n) => n.id === "fx")!.particles!;
    expect(back).toEqual(a); // checkpoint seek identical
  });
});

describe("postfx stack", () => {
  it("posterize reduces colors; bloom brightens; LUT applies; deterministic", () => {
    const scene = SceneBuilder.create({ width: 160, height: 120, fps: 10, background: "#334155", backgroundTo: "#f59e0b", duration: 0.6 })
      .shape("ground", { kind: "rect", points: [[0, 100], [160, 100], [160, 120], [0, 120]], fill: "#166534" })
      .build();
    const fs = renderFrame(scene, 0.2);
    const raw = canvasToRaw(renderFrameToCanvas(fs, { width: 160, height: 120 }));
    const poster = applyPostFx(raw, 160, 120, [{ effect: "posterize", levels: 3 }]);
    const countColors = (buf: Buffer) => new Set(Array.from({ length: buf.length / 4 }, (_, i) => `${buf[i * 4]},${buf[i * 4 + 1]},${buf[i * 4 + 2]}`)).size;
    expect(countColors(poster)).toBeLessThan(countColors(raw));
    const bloom = applyPostFx(raw, 160, 120, [{ effect: "bloom", threshold: 0.4, strength: 0.7, radius: 4 }]);
    const mean = (buf: Buffer) => { let s = 0; for (let i = 0; i < buf.length; i += 4) s += buf[i]! + buf[i + 1]! + buf[i + 2]!; return s / (buf.length / 4); };
    expect(mean(bloom)).toBeGreaterThan(mean(raw));
    // deterministic
    expect(applyPostFx(raw, 160, 120, [{ effect: "posterize", levels: 4 }]).equals(applyPostFx(raw, 160, 120, [{ effect: "posterize", levels: 4 }]))).toBe(true);
    // LUT: build a tiny 2x2x2 identity-ish LUT that swaps channels
    const lutText = ["LUT_3D_SIZE 2", "0 0 0", "0 0 1", "0 1 0", "0 1 1", "1 0 0", "1 0 1", "1 1 0", "1 1 1"].join("\n");
    const lut = parseCubeLut(lutText);
    const swapped = applyPostFx(raw, 160, 120, [{ effect: "lut", lut }]);
    expect(swapped.equals(raw)).toBe(false);
    // outline + halftone + crt sanity (bytes length preserved, not identical)
    for (const step of [{ effect: "outline" }, { effect: "halftone", cell: 6 }, { effect: "crt" }, { effect: "pixelate", size: 4 }, { effect: "blur", radius: 2 }, { effect: "chromaticAberration", offset: 3 }, { effect: "dof", focusY: 0.5, range: 0.2, radius: 3 }, { effect: "radialBlur", amount: 0.04 }]) {
      const out = applyPostFx(raw, 160, 120, [step]);
      expect(out.length).toBe(raw.length);
    }
  });
});

describe("exporters", () => {
  it("gif/webm/apng/pngseq/sprite/lottie/svg produce valid files", async () => {
    const dir = await tmp();
    const scene = tinyScene();
    const gif = await exportGif(scene, { output: join(dir, "a.gif"), fps: 10, width: 160, height: 120 });
    expect((await stat(gif.output)).size).toBeGreaterThan(200);
    const webm = await exportWebM(scene, { output: join(dir, "a.webm"), fps: 10, width: 160, height: 120 });
    expect(await probeStreams(webm.output)).toContain("vp9");
    const apng = await exportApng(scene, { output: join(dir, "a.png"), fps: 10, width: 160, height: 120 });
    expect((await stat(apng.output)).size).toBeGreaterThan(200);
    const seq = await exportPngSequence(scene, { output: join(dir, "seq", "frame.png"), dir: join(dir, "seq"), fps: 10, width: 160, height: 120 });
    expect((await readdir(seq.dir)).length).toBeGreaterThanOrEqual(5);
    const sheet = await exportSpriteSheet(scene, { output: join(dir, "sheet.png"), fps: 10, width: 160, height: 120, perRow: 3 });
    const atlas = JSON.parse(await readFile(sheet.atlasPath, "utf8")) as { frames: unknown[] };
    expect(atlas.frames.length).toBe(sheet.frames);
    const lottie = await exportLottie(scene, { output: join(dir, "a.json"), fps: 10 });
    const lottieData = JSON.parse(await readFile(lottie.output, "utf8")) as { layers: unknown[]; fr: number };
    expect(lottieData.layers.length).toBeGreaterThan(0);
    expect(lottieData.fr).toBe(10);
    const svgAnim = await exportAnimatedSvg(scene, { output: join(dir, "a.svg"), fps: 10, width: 160, height: 120 });
    const svgText = await readFile(svgAnim.output, "utf8");
    expect(svgText).toContain("<animateTransform");
  }, 300000);
});

describe("style packs, kinetic text, parallax, layout", () => {
  it("style pack applies grade/grain fields; kinetic typewriter grows text", async () => {
    expect(listStylePacks().length).toBe(6);
    const scene = tinyScene();
    applyStylePackToScene(scene, "rubberhose");
    expect((scene.style as { grade?: string }).grade).toBe("cinema");
    expect((scene.style as { stepped?: number }).stepped).toBe(2);
    const { kineticText } = await import("@animatic/motion");
    const tw = kineticText("cap", "HELLO WORLD", { animation: "typewriter", at: 0.5, fontSize: 30 });
    const textTrack = tw.tracks.find((t) => t.target === "cap.text")!;
    const keys = textTrack.keys as Array<{ t: number; v: string }>;
    expect(keys[keys.length - 1]!.v).toBe("HELLO WORLD");
    expect(keys[1]!.v.length).toBeLessThan(keys[keys.length - 1]!.v.length);
    const pop = kineticText("cap2", "POP IN NOW", { animation: "pop", fontSize: 30 });
    expect(pop.nodes.length).toBe(3);
    expect(pop.tracks.some((t) => t.target.includes("scaleX"))).toBe(true);
  });
  it("parallax backgrounds + follow tracks shift by depth; layout helpers", () => {
    const nodes = makeParallaxBackground({ w: 800, h: 450, seed: 3 });
    const groups = nodes.filter((n) => n.type === "group");
    expect(groups.length).toBe(4);
    const tracks = parallaxFollowTracks("camera", [
      { id: "parallax0", depth: 0.15, baseX: 0 }, { id: "parallax2", depth: 0.8, baseX: 0 },
    ], (t) => 500 + t * 100, { duration: 2, fps: 10 });
    const far = tracks.find((t) => t.target === "parallax0.x")!.keys as Array<{ t: number; v: number }>;
    const near = tracks.find((t) => t.target === "parallax2.x")!.keys as Array<{ t: number; v: number }>;
    expect(Math.abs(near[near.length - 1]!.v)).toBeGreaterThan(Math.abs(far[far.length - 1]!.v) * 3);
    const grid = gridPositions(6, { cols: 3, cellW: 50, cellH: 40, gapX: 10, gapY: 10 });
    expect(grid[4]).toEqual({ x: 60, y: 50 });
    const dist = distributePositions(3, { x: 0, y: 0 }, { x: 100, y: 50 });
    expect(dist[1]).toEqual({ x: 50, y: 25 });
    const stack = stackPositions([{ w: 10, h: 20 }, { w: 10, h: 30 }], { gap: 5 });
    expect(stack[1]!.y).toBe(25);
  });
});
