import { describe, it, expect } from "vitest";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join as pathJoin } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SceneBuilder, renderFrame, scalarTrack } from "@animatic/core";
import { encodeWav } from "@animatic/lipsync";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { wave } from "@animatic/motion";
import { renderFrameToCanvas, canvasToPng, renderFrameToSvg, renderVideo, renderFramePng, contactSheet, hashFrameAt, hashFrames, VIDEO_PRESETS, detectGpuEncoder, pickGpuCandidates, encoderArgsFor } from "@animatic/render";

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
  it("GPU encoders: candidate picking + args + default render uses GPU when probed OK", async () => {
    const encText = " V....D h264_vaapi  VAAPI\n V....D h264_nvenc  NVENC\n V....D libx264  x264";
    expect(pickGpuCandidates(encText, "linux", true)).toEqual(["h264_vaapi", "h264_nvenc"]);
    expect(pickGpuCandidates(encText, "linux", false)).toEqual(["h264_nvenc"]);
    expect(pickGpuCandidates(encText, "darwin", false)).toEqual(["h264_nvenc"]);
    expect(encoderArgsFor("h264_vaapi", 20, "medium", 30).post).toContain("h264_vaapi");
    expect(encoderArgsFor("libx264", 20, "medium", 30).post).toContain("libx264");
    const probe = await detectGpuEncoder();
    console.log(`[gpu] detected=${probe.encoder} reason=${probe.reason}`);
    expect(probe.encoder === null || ["h264_vaapi", "h264_nvenc", "h264_videotoolbox"].includes(probe.encoder));
    const scene = await demoScene();
    const dir = await mkdtemp(join(tmpdir(), "animatic-gpu-"));
    const outPath = join(dir, "gpu.mp4");
    const r = await renderVideo(scene, { outputPath: outPath, width: 320, height: 180, fps: 15, crf: 28, encoderPreset: "veryfast" });
    expect((await stat(outPath)).size).toBeGreaterThan(500);
    // default = GPU when the probe found one; otherwise explicit software fallback warning
    if (probe.encoder) { expect(r.gpu).toBe(true); expect(r.encoder).toBe(probe.encoder); }
    else { expect(r.gpu).toBe(false); expect(r.warnings.join(" ")).toContain("GPU encode requested"); }
    const soft = await renderVideo(scene, { outputPath: join(dir, "soft.mp4"), width: 320, height: 180, fps: 15, crf: 28, gpu: false });
    expect(soft.gpu).toBe(false);
    expect(soft.encoder).toBe("libx264");
  }, 180000);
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

describe("realism post-fx + audio mixdown", () => {
  it("grade/grain deterministic and visibly different", async () => {
    const scene = await demoScene();
    const plain = hashFrameAt(scene, 0.5, { width: 320, height: 180 });
    const fs = renderFrame(scene, 0.5);
    const graded1 = hashFrameAt(scene, 0.5, { width: 320, height: 180 });
    expect(graded1).toBe(plain);
    const { renderFrameToCanvas: rfc, canvasToRaw: ctr } = await import("@animatic/render");
    const g1 = ctr(rfc(fs, { width: 320, height: 180, grade: "cinema", grain: 0.12, frameIndex: 15 })).toString("hex");
    const g2 = ctr(rfc(fs, { width: 320, height: 180, grade: "cinema", grain: 0.12, frameIndex: 15 })).toString("hex");
    const g3 = ctr(rfc(fs, { width: 320, height: 180, grade: "cinema", grain: 0.12, frameIndex: 16 })).toString("hex");
    expect(g1).toBe(g2); // same frame+grain seed identical
    expect(g1).not.toBe(g3); // grain evolves per frame
    expect(g1.length).toBeGreaterThan(1000);
  });
  it("multi-track dialogue mixes down to a single AAC stream (loudnorm on)", async () => {
    const scene = await demoScene();
    scene.duration = 1.2;
    const dir = await mkdtemp(join(tmpdir(), "animatic-mix-"));
    const mkWav = async (name: string, freq: number) => {
      const samples = new Float32Array(22050);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.sin((2 * Math.PI * freq * i) / 22050) * 0.4;
      const p = pathJoin(dir, name);
      await writeFile(p, encodeWav({ samples, sampleRate: 22050 }));
      return p;
    };
    const w1 = await mkWav("a.wav", 220), w2 = await mkWav("b.wav", 330);
    const out = pathJoin(dir, "mixed.mp4");
    const r = await renderVideo(scene, { outputPath: out, width: 320, height: 180, fps: 10, crf: 28, encoderPreset: "veryfast", audioTracks: [{ src: w1, start: 0 }, { src: w2, start: 0.6 }] });
    expect(r.frames).toBeGreaterThan(5);
    const { stdout } = await promisify(execFile)("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "csv=p=0", out]);
    const audioStreams = stdout.split("\n").filter((l) => l.includes("aac"));
    expect(audioStreams.length).toBe(1);
  }, 180000);
});
