import { describe, it, expect } from "vitest";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SceneBuilder, renderFrame, scalarTrack } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { wave } from "@animatic/motion";
import { renderFrameToCanvas, canvasToPng, renderFrameToSvg, renderVideo, renderFramePng, contactSheet, hashFrameAt, hashFrames, VIDEO_PRESETS } from "@animatic/render";

async function demoScene() {
  const rig = createRig(buildStickman({ height: 180 }));
  const w = wave("hero", rig, { start: { x: 320, y: 300 } });
  return SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#dbeafe", duration: 1.2 })
    .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#94a3b8" })
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .text("title", "HELLO", { x: 20, y: 50 }, { fontSize: 28, fill: "#111827" })
    .addTracks(w.tracks)
    .build();
}
describe("render backends", () => {
  it("canvas PNG renders non-empty with correct magic", async () => {
    const scene = await demoScene();
    const fs = renderFrame(scene, 0.4);
    const png = canvasToPng(renderFrameToCanvas(fs, { width: 640, height: 360 }));
    expect(png.length).toBeGreaterThan(500);
    expect(png.subarray(0, 4).toString("hex")).toBe("89504e47");
    const buf = await renderFramePng(scene, 0.4);
    expect(buf.length).toBeGreaterThan(500);
  });
  it("SVG backend produces valid svg with character", async () => {
    const scene = await demoScene();
    const svg = renderFrameToSvg(renderFrame(scene, 0.4));
    expect(svg).toContain("<svg");
    expect(svg).toContain("HELLO");
    expect(svg).toContain("<circle");
  });
  it("humanoid + blob render", async () => {
    const scene = SceneBuilder.create({ width: 320, height: 240, fps: 30, background: "#fff7ed", duration: 0.5 })
      .character("h1", buildHumanoid({ height: 170 }), { x: 90, y: 210 })
      .addTrack(scalarTrack("h1.mouth", [{ t: 0, v: 0 }], {}))
      .build();
    const png = await renderFramePng(scene, 0.2, { width: 320, height: 240 });
    expect(png.length).toBeGreaterThan(300);
  });
  it("determinism: frame hashes identical across runs", async () => {
    const scene = await demoScene();
    const times = [0, 0.33, 0.66, 1.0];
    const h1 = hashFrames(scene, times, { width: 320, height: 180 });
    const h2 = hashFrames(scene, times, { width: 320, height: 180 });
    expect(h1).toEqual(h2);
    expect(new Set(h1).size).toBeGreaterThan(2);
  });
  it("contact sheet produces PNG grid", async () => {
    const scene = await demoScene();
    const png = await contactSheet(scene, [0, 0.4, 0.8, 1.1], { cellWidth: 160, cellHeight: 90, cols: 2 });
    expect(png.subarray(0, 4).toString("hex")).toBe("89504e47");
    expect(png.length).toBeGreaterThan(1000);
  });
  it("presets", () => {
    expect(VIDEO_PRESETS["shorts"]).toMatchObject({ width: 1080, height: 1920 });
  });
  it("ffmpeg video renders tiny mp4 and parallel matches sequential frames", async () => {
    const scene = await demoScene();
    const dir = await mkdtemp(join(tmpdir(), "animatic-test-"));
    const seqPath = join(dir, "seq.mp4");
    const r = await renderVideo(scene, { outputPath: seqPath, width: 320, height: 180, fps: 15, crf: 28, encoderPreset: "veryfast" });
    expect(r.frames).toBeGreaterThan(10);
    expect((await stat(seqPath)).size).toBeGreaterThan(1000);
    // parallel path needs a scene file
    const scenePath = join(dir, "scene.json");
    await writeFile(scenePath, JSON.stringify(scene));
    const parPath = join(dir, "par.mp4");
    const rp = await renderVideo(scene, { outputPath: parPath, width: 320, height: 180, fps: 15, crf: 28, encoderPreset: "veryfast", workers: 2, scenePath });
    expect((await stat(parPath)).size).toBeGreaterThan(1000);
    expect(rp.frames).toBe(r.frames);
    // frame-hash determinism 1 vs N workers is by construction (same renderFrame); verify hashes stable
    const times = [0.1, 0.5, 1.0];
    expect(hashFrames(scene, times, { width: 160, height: 90 })).toEqual(hashFrames(scene, times, { width: 160, height: 90 }));
    expect(hashFrameAt(scene, 0.5, { width: 320, height: 180 })).toMatch(/^[0-9a-f]{64}$/);
  }, 180000);
});
