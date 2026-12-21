import { cpus, platform, arch } from "node:os";
import { cubicBezier, EASINGS, type SceneDocument } from "@animatic/core";
import { fft as coreFft } from "@animatic/lipsync";
import { solveTwoBoneIK, buildHumanoid } from "@animatic/rig";
import { microPerformanceTracks, scoreActing } from "@animatic/acting";
import { planShots } from "@animatic/cinematic";
import { stepSpringChain, initSpringChain } from "@animatic/core";
import { parseScene, renderFrame, SceneBuilder, scalarTrack, projectMatrix25D, type Mat3 } from "@animatic/core";
import { applyPostFx, renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { buildStudioLook, buildCharacterFromTemplate } from "@animatic/character";
import { applyOverlapPolish, applyTextureToRaw, generateTexture, TextureSchema, LineStyleSchema } from "@animatic/craft";

export interface BenchResult { name: string; kind: "micro" | "macro"; opsPerSec: number; msPerOp: number; detail?: string }
export interface BenchReport { machine: { platform: string; arch: string; node: string; cores: number }; results: BenchResult[]; rssMB: number }
function timeIt(fn: () => void, iterations: number): { opsPerSec: number; msPerOp: number } {
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const ms = Math.max(0.001, performance.now() - t0);
  return { opsPerSec: (iterations / ms) * 1000, msPerOp: ms / iterations };
}
export function microBenchmarks(scale = 1): BenchResult[] {
  const out: BenchResult[] = [];
  const s = Math.max(0.01, scale);
  // FFT 1024
  {
    const input = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) input[i] = Math.sin(i * 0.1);
    const iters = Math.max(10, Math.round(2000 * s));
    let sink = 0;
    const r = timeIt(() => { const f = coreFft(input); sink += f.re[10]!; }, iters);
    out.push({ name: "fft1024", kind: "micro", ...r, detail: `sink=${sink.toFixed(2)}` });
  }
  // Easing evaluation (cubic-bezier + named easings)
  {
    const bez = cubicBezier(0.42, 0, 0.58, 1);
    const iters = Math.max(1000, Math.round(200000 * s));
    let sink = 0;
    const r = timeIt(() => { sink += bez(0.37) + EASINGS.cubicInOut(0.61) + EASINGS.bounceOut(0.42); }, iters);
    out.push({ name: "easingEval", kind: "micro", ...r, detail: `sink=${sink.toFixed(2)}` });
  }
  // IK solve
  {
    const iters = Math.max(100, Math.round(20000 * s));
    let sink = 0;
    const r = timeIt(() => { const ik = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 60, y: 30 }, Math.PI / 2); sink += ik.elbow.x; }, iters);
    out.push({ name: "ikTwoBone", kind: "micro", ...r, detail: `sink=${sink.toFixed(2)}` });
  }
  // Spring-bone step (3-bone chain, 3 iterations)
  {
    const chain = initSpringChain({ x: 0, y: 0 }, [{ x: 20, y: 2 }, { x: 38, y: 4 }, { x: 54, y: 6 }]);
    const targets = [{ x: 0, y: 0 }, { x: 20, y: 2 }, { x: 38, y: 4 }, { x: 54, y: 6 }];
    const lengths = [20, 18, 16];
    const opts = { stiffness: 0.3, damping: 0.9, gravity: 900, iterations: 3 };
    const iters = Math.max(100, Math.round(20000 * s));
    let sink = 0;
    const r = timeIt(() => { const st = stepSpringChain(chain, targets, lengths, opts, 1 / 240); sink += st.points[3]!.x; chain.points = st.points; chain.prev = st.prev; }, iters);
    out.push({ name: "springStep", kind: "micro", ...r, detail: `sink=${sink.toFixed(2)}` });
  }
  // Scene evaluation (renderFrame on a small synthetic scene)
  {
    const scene = demoBenchScene();
    const iters = Math.max(5, Math.round(120 * s));
    let sink = 0;
    const r = timeIt(() => { const fs = renderFrame(scene, 0.5); sink += fs.nodes.length; }, iters);
    out.push({ name: "renderFrameEval", kind: "micro", ...r, detail: `nodes=${sink}` });
  }
  // Skia draw (full canvas raster of the demo scene)
  {
    const scene = demoBenchScene();
    const fs = renderFrame(scene, 0.5);
    const iters = Math.max(3, Math.round(30 * s));
    const r = timeIt(() => { canvasToRaw(renderFrameToCanvas(fs, { width: 640, height: 360 })); }, iters);
    out.push({ name: "skiaDraw640", kind: "micro", ...r, detail: `${iters} frames` });
  }
  // Studio character look (v4 P1): five-finger rig + outfit/hair/accessories on Skia.
  {
    const def = buildStudioLook("ayesha-teacher");
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#e2e8f0", duration: 2 })
      .character("hero", def, { x: 320, y: 340 })
      .build();
    const fs = renderFrame(scene, 0.4);
    const iters = Math.max(5, Math.round(50 * s));
    const r = timeIt(() => { canvasToRaw(renderFrameToCanvas(fs, { width: 640, height: 360 })); }, iters);
    out.push({ name: "skiaDrawStudioChar", kind: "micro", ...r, detail: `${iters} frames 640x360 studio look` });
  }
  // Scene v3 look/light (v4 P2): gradient + blend/filter/mask + light + lens vignette/bloom.
  {
    const scene = parseScene({
      version: 3, name: "bench-look", seed: 1,
      settings: { width: 320, height: 180, fps: 30, background: { color: "#0f172a", gradientTo: "#4c1d95", gradientAngle: 60 } },
      nodes: [
        { id: "cam", type: "camera", zoom: 1, lens: { vignette: 0.3, bloom: 0.25, bloomRadius: 6 } },
        { id: "card", type: "shape", blendMode: "screen", filter: { blur: 0.5 }, mask: { kind: "rect", x: 10, y: 10, w: 220, h: 120, rx: 12 }, transform: { x: 40, y: 20 }, shape: { kind: "rect", points: [[0, 0], [220, 0], [220, 120], [0, 120]], fillGradient: { kind: "linear", stops: [{ at: 0, color: "#f97316" }, { at: 1, color: "#38bdf8" }] } } },
        { id: "key", type: "light", light: { kind: "point", color: "#fff2cc", intensity: 0.7, radius: 180 }, transform: { x: 160, y: 90 } },
      ],
    });
    const fs = renderFrame(scene, 0.5);
    const iters = Math.max(4, Math.round(24 * s));
    const r = timeIt(() => { canvasToRaw(renderFrameToCanvas(fs, { width: 320, height: 180 })); }, iters);
    out.push({ name: "skiaDrawLookV3", kind: "micro", ...r, detail: `${iters} frames 320x180 v3 look+light+lens` });
  }
  // Post-FX stack (v4 P2): bloom + posterize fast path at 480x270.
  {
    const w = 480, h = 270;
    const raw = Buffer.alloc(w * h * 4);
    for (let i = 0; i < raw.length; i += 4) { raw[i] = (i / 4) % 255; raw[i + 1] = (i / 13) % 255; raw[i + 2] = (i / 29) % 255; raw[i + 3] = 255; }
    const stack = [{ effect: "bloom", threshold: 0.62, strength: 0.35, radius: 4 }, { effect: "posterize", levels: 24 }] as never;
    const iters = Math.max(4, Math.round(16 * s));
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) applyPostFx(raw, w, h, stack, i);
    const ms = Math.max(0.001, performance.now() - t0);
    out.push({ name: "postfxStackV3", kind: "micro", opsPerSec: (iters / ms) * 1000, msPerOp: ms / iters, detail: `${iters} frames 480x270 bloom+posterize` });
  }
  // Craft texture composite (v4 P3): cached procedural overlay onto 480x270 RGBA.
  {
    const w = 480, h = 270;
    const raw = Buffer.alloc(w * h * 4);
    for (let i = 0; i < raw.length; i += 4) { raw[i] = (i / 4) % 255; raw[i + 1] = (i / 13) % 255; raw[i + 2] = (i / 29) % 255; raw[i + 3] = 255; }
    const spec = TextureSchema.parse({ kind: "paper", seed: 7, opacity: 0.45, strength: 0.6 });
    const overlay = generateTexture(spec, w, h);
    const iters = Math.max(4, Math.round(16 * s));
    let sink = 0;
    const r = timeIt(() => { const out = applyTextureToRaw(raw, w, h, spec, overlay); sink += out[0]!; }, iters);
    out.push({ name: "craftTextureComposite", kind: "micro", ...r, detail: `${iters} frames 480x270 paper overlay sink=${sink}` });
  }
  // Craft texture at delivery resolution (v4 P8 capacity guard): 1080x1920
  // paper overlay composite with a warm cached overlay — the per-frame cost a
  // vertical Short actually pays for craft texture.
  {
    const w = 1080, h = 1920;
    const raw = Buffer.alloc(w * h * 4);
    for (let i = 0; i < raw.length; i += 4) { raw[i] = (i / 4) % 255; raw[i + 1] = (i / 13) % 255; raw[i + 2] = (i / 29) % 255; raw[i + 3] = 255; }
    const spec = TextureSchema.parse({ kind: "paper", seed: 7, opacity: 0.45, strength: 0.6 });
    const overlay = generateTexture(spec, w, h);
    const iters = Math.max(2, Math.round(6 * s));
    let sink = 0;
    const r = timeIt(() => { const out = applyTextureToRaw(raw, w, h, spec, overlay); sink += out[0]!; }, iters);
    out.push({ name: "craftTextureDelivery", kind: "micro", ...r, detail: `${iters} frames 1080x1920 paper overlay sink=${sink}` });
  }
  // Craft scene render (v4 P3): paper texture + tapered/rough/inked line polish at 320x180.
  {
    const scene = parseScene({
      version: 3, name: "bench-craft", seed: 3,
      settings: { width: 320, height: 180, fps: 30, background: { color: "#f8fafc" } },
      style: {
        texture: TextureSchema.parse({ kind: "paper", seed: 5, opacity: 0.35, strength: 0.6 }),
        lines: LineStyleSchema.parse({ weight: 1.5, taper: 0.5, roughness: 1.5, ink: "#1f2937", seed: 4 }),
      },
      nodes: [
        { id: "card", type: "shape", transform: { x: 30, y: 30 }, shape: { kind: "rect", points: [[0, 0], [240, 0], [240, 110], [0, 110]], fill: "#fde68a", stroke: "#1f2937" } },
        { id: "wave", type: "shape", transform: { x: 0, y: 0 }, shape: { kind: "polyline", points: [[20, 150], [80, 120], [140, 155], [200, 125], [290, 150]], fill: "#1f2937", strokeWidth: 5 } },
      ],
    });
    const fs = renderFrame(scene, 0.5);
    const iters = Math.max(4, Math.round(20 * s));
    const r = timeIt(() => { canvasToRaw(renderFrameToCanvas(fs, { width: 320, height: 180 })); }, iters);
    out.push({ name: "skiaDrawCraft", kind: "micro", ...r, detail: `${iters} frames 320x180 paper+line polish` });
  }
  // Craft overlap resampler (v4 P3): 3 rotation tracks, 2s @ 24fps.
  {
    const scene = parseScene({
      version: 3, name: "bench-overlap", seed: 2,
      settings: { width: 320, height: 180, fps: 24, background: { color: "#ffffff" } },
      tracks: [
        scalarTrack("hero.head.rot", [{ t: 0, v: 0 }, { t: 0.8, v: 0.8 }, { t: 1.6, v: 0.1 }, { t: 2, v: 0 }]),
        scalarTrack("hero.torso.rot", [{ t: 0, v: 0 }, { t: 1, v: 0.4 }, { t: 2, v: 0 }]),
        scalarTrack("hero.arm_L.rot", [{ t: 0, v: 0 }, { t: 0.6, v: -0.7 }, { t: 1.4, v: 0.2 }, { t: 2, v: 0 }]),
        scalarTrack("hero.arm_R.rot", [{ t: 0, v: 0 }, { t: 0.7, v: 0.7 }, { t: 1.5, v: -0.2 }, { t: 2, v: 0 }]),
      ],
    });
    const iters = Math.max(5, Math.round(80 * s));
    let sink = 0;
    const r = timeIt(() => { const res = applyOverlapPolish(scene, { omega: 14, damping: 0.45, lag: 0.04 }); sink += res.keys; }, iters);
    out.push({ name: "overlapPolish", kind: "micro", ...r, detail: `${iters} scenes 3 rotation tracks sink=${sink}` });
  }
  // 2.5D projection (Main Repo Extensions): 8 depth layers projected per iteration.
  {
    const m: Mat3 = [1, 0, 0, 1, 320, 180];
    const iters = Math.max(500, Math.round(120000 * s));
    let sink = 0;
    const r = timeIt(() => {
      for (let i = 0; i < 8; i++) {
        const p = projectMatrix25D(m, { depth: (i - 4) * 120, yaw: 0.22, pitch: 0.08, camX: 320, camY: 180 });
        sink += p[4]!;
      }
    }, iters);
    out.push({ name: "projectMatrix25D", kind: "micro", ...r, detail: `8 depth layers/op sink=${sink.toFixed(0)}` });
  }
  // 2.5D scene evaluation: depth-sorted multiplane nodes + yaw/pitch camera.
  {
    const scene = parseScene({
      version: 3, name: "bench-25d", seed: 4,
      settings: { width: 640, height: 360, fps: 30, background: { color: "#e2e8f0" } },
      nodes: [
        { id: "cam", type: "camera", zoom: 1, yaw: 0.25, pitch: 0.1 },
        { id: "sky", type: "group", depth: 900, children: [
          { id: "sky-card", type: "shape", transform: { x: 0, y: 0 }, shape: { kind: "rect", points: [[-200, -120], [840, -120], [840, 520], [-200, 520]], fill: "#93c5fd" } },
        ] },
        ...([120, 40, 0, -60, -140].map((d, i) => ({
          id: `card-${i}`, type: "shape", depth: d, transform: { x: 120 + i * 100, y: 200 + (i % 2) * 30 },
          shape: { kind: "rect", points: [[0, 0], [70, 0], [70, 90], [0, 90]], fill: ["#f97316", "#22c55e", "#3b82f6", "#a855f7", "#ef4444"][i]! },
        }))),
      ],
    });
    const iters = Math.max(5, Math.round(120 * s));
    let sink = 0;
    const r = timeIt(() => { const fs = renderFrame(scene, 0.5); sink += fs.nodes.length; }, iters);
    out.push({ name: "scene25dEval", kind: "micro", ...r, detail: `nodes=${sink} depth+yaw+pitch` });
  }
  // Part-Kit character render: part-built rig + parts on Skia at 640x360.
  {
    const def = buildCharacterFromTemplate("haripada-babu-pro");
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#e2e8f0", duration: 2 })
      .character("hero", def, { x: 320, y: 340 })
      .build();
    const fs = renderFrame(scene, 0.4);
    const iters = Math.max(5, Math.round(50 * s));
    const r = timeIt(() => { canvasToRaw(renderFrameToCanvas(fs, { width: 640, height: 360 })); }, iters);
    out.push({ name: "skiaDrawPartKit", kind: "micro", ...r, detail: `${iters} frames 640x360 part-kit character` });
  }
  // Micro-performance generation (v4 P4): seeded blink/breath/gaze/arm-settle tracks, 6s @30fps.
  {
    const roles = buildHumanoid({ height: 170 }).roles;
    const iters = Math.max(5, Math.round(120 * s));
    let sink = 0;
    const r = timeIt(() => {
      const tracks = microPerformanceTracks("hero", roles, { duration: 6, seed: 7, emotion: "proud", pauses: [{ t: 2, duration: 1.2 }] });
      sink += tracks.length;
    }, iters);
    out.push({ name: "microPerformanceGen", kind: "micro", ...r, detail: `${iters} generations 6s@30fps sink=${sink}` });
  }
  // Acting critic v2 (v4 P4): 16-metric scoreActing over a 6s micro-performed scene.
  {
    const roles = buildHumanoid({ height: 170 }).roles;
    const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#22304a", duration: 6 })
      .character("hero", buildHumanoid({ height: 170 }), { x: 320, y: 300 })
      .addTracks(microPerformanceTracks("hero", roles, { duration: 6, seed: 7, emotion: "proud" }) as never)
      .build();
    const iters = Math.max(2, Math.round(6 * s));
    let sink = 0;
    const r = timeIt(() => { sink += scoreActing(scene, { characterId: "hero", emotion: "proud" }).score; }, iters);
    out.push({ name: "actingScore16", kind: "micro", ...r, detail: `${iters} scorings 6s scene sink=${sink}` });
  }
  // Shot grammar (v4 P6): plan a 12s two-character dialogue scene.
  {
    const spec = {
      width: 1280, height: 720, duration: 12, fps: 30,
      subjects: [
        { id: "hero", x: 420, y: 640, height: 340 },
        { id: "side", x: 860, y: 640, height: 340 },
      ],
      lines: [
        { id: "l1", character: "hero", start: 0.5, end: 3.5 },
        { id: "l2", character: "side", start: 4, end: 5.2 },
        { id: "l3", character: "hero", start: 6, end: 10.5 },
      ],
    };
    const iters = Math.max(20, Math.round(400 * s));
    let sink = 0;
    const r = timeIt(() => { sink += planShots(spec).shots.length; }, iters);
    out.push({ name: "cinematicPlan", kind: "micro", ...r, detail: `${iters} plans 12s scene sink=${sink}` });
  }
  return out;
}
export function demoBenchScene(): SceneDocument {
  return SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#223", duration: 2 })
    .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#445" })
    .text("title", "BENCH", { x: 20, y: 40 }, { fontSize: 32, fill: "#ffffff" })
    .build();
}
export interface MacroResult extends BenchResult { frames: number; width: number; height: number }
export function macroBenchmarks(scale = 1): MacroResult[] {
  const scene = demoBenchScene();
  const width = 640, height = 360;
  const frames = Math.max(10, Math.round(60 * scale));
  const t0 = performance.now();
  for (let f = 0; f < frames; f++) {
    const fs = renderFrame(scene, f / 30);
    canvasToRaw(renderFrameToCanvas(fs, { width, height })); // force rasterization
  }
  const ms = Math.max(1, performance.now() - t0);
  return [{
    name: "macroRender640", kind: "macro", frames, width, height,
    opsPerSec: (frames / ms) * 1000, msPerOp: ms / frames,
    detail: `${frames} frames @${width}x${height} (raster only, no encode)`,
  }];
}
export interface Regression { name: string; baselineOps: number; currentOps: number; dropPct: number }
export function compareBaseline(current: BenchResult[], baseline: BenchResult[], tolerance = 0.25): Regression[] {
  const regressions: Regression[] = [];
  const baseByName = new Map(baseline.map((b) => [b.name, b]));
  for (const cur of current) {
    const base = baseByName.get(cur.name);
    if (!base || base.opsPerSec <= 0) continue;
    const drop = 1 - cur.opsPerSec / base.opsPerSec;
    if (drop > tolerance) regressions.push({ name: cur.name, baselineOps: base.opsPerSec, currentOps: cur.opsPerSec, dropPct: drop * 100 });
  }
  return regressions;
}
export function runBench(opts: { scale?: number; macro?: boolean } = {}): BenchReport {
  const scale = opts.scale ?? 1;
  const results: BenchResult[] = [...microBenchmarks(scale)];
  if (opts.macro !== false) results.push(...macroBenchmarks(scale));
  return {
    machine: { platform: platform(), arch: arch(), node: process.version, cores: cpus().length },
    results,
    rssMB: Math.round(process.memoryUsage().rss / 1048576),
  };
}
export { cpus };
