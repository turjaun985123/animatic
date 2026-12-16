import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { evaluateTrack, sceneEnd, renderFrame as coreRenderFrame } from "@animatic/core";
import { lipSyncQA, decodeAudioFile } from "@animatic/lipsync";
import { renderVideo, contactSheet, renderFramePng, renderFrameToSvg } from "@animatic/render";
import { lintScene, summarizeIssues, flashLintScene } from "./qa.js";
import type { ToolExecutor } from "./tools.js";
import type { ProjectState } from "./actions.js";

/** Render/QA tools registered from ToolExecutor.registerAll (kept in tools.ts under 400 lines). */
export function registerRenderTools(executor: ToolExecutor): void {
  const P: ProjectState = executor.project;
    executor.addTool({
      name: "contact_sheet", description: "Render a PNG contact sheet grid at the given times (default: 5 evenly spaced).",
      inputSchema: z.object({ times: z.array(z.number()).optional(), path: z.string().optional(), cellWidth: z.number().positive().optional(), cols: z.number().int().positive().optional() }),
      execute: async (_p, input) => {
        const dur = sceneEnd(P.scene);
        const times = input.times?.length ? input.times : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.min(dur, f * dur));
        const outPath = input.path ? resolve(P.workDir, input.path) : join(P.workDir, "contact-sheet.png");
        await mkdir(dirname(outPath), { recursive: true });
        await contactSheet(P.scene, times, { path: outPath, cellWidth: input.cellWidth ?? 320, cols: input.cols });
        return { path: outPath, times, count: times.length };
      },
    });
    executor.addTool({
      name: "render_preview", description: "Render a low-resolution preview MP4 of the whole scene.",
      inputSchema: z.object({ output: z.string().optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), fps: z.number().positive().optional() }),
      execute: async (_p, input) => {
        const outPath = input.output ? resolve(P.workDir, input.output) : join(P.workDir, "preview.mp4");
        await mkdir(dirname(outPath), { recursive: true });
        const r = await renderVideo(P.scene, { outputPath: outPath, width: input.width ?? 640, height: input.height ?? 360, fps: input.fps ?? P.scene.settings.fps, crf: 26, encoderPreset: "veryfast", baseDir: P.workDir });
        return { ...r, preview: true };
      },
    });
    executor.addTool({
      name: "render_final", description: "Render the final MP4 (preset: shorts 1080x1920 30fps libx264+AAC by default for vertical, else scene resolution).",
      inputSchema: z.object({ output: z.string().optional(), preset: z.string().optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), fps: z.number().positive().optional(), workers: z.number().int().positive().optional() }),
      execute: async (_p, input) => {
        const outPath = input.output ? resolve(P.workDir, input.output) : join(P.workDir, "out.mp4");
        await mkdir(dirname(outPath), { recursive: true });
        const isVertical = P.scene.settings.height > P.scene.settings.width;
        const r = await renderVideo(P.scene, { outputPath: outPath, preset: input.preset ?? (isVertical ? "shorts" : undefined), width: input.width, height: input.height, fps: input.fps, workers: input.workers ?? 1, baseDir: P.workDir });
        return r;
      },
    });
    executor.addTool({
      name: "render_frame", description: "Render a single frame to PNG (and SVG sidecar path optionally).",
      inputSchema: z.object({ t: z.number().min(0), output: z.string().optional(), svg: z.boolean().optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional() }),
      execute: async (_p, input) => {
        const outPath = input.output ? resolve(P.workDir, input.output) : join(P.workDir, `frame-${input.t.toFixed(2)}.png`);
        await mkdir(dirname(outPath), { recursive: true });
        const png = await renderFramePng(P.scene, input.t, { width: input.width, height: input.height });
        await writeFile(outPath, png);
        let svgPath: string | undefined;
        if (input.svg) { svgPath = outPath.replace(/\.png$/, ".svg"); await writeFile(svgPath, renderFrameToSvg(coreRenderFrame(P.scene, input.t))); }
        return { path: outPath, ...(svgPath ? { svgPath } : {}), bytes: png.length };
      },
    });
    executor.addTool({
      name: "run_lipsync_qa", description: "Measure lip-sync quality per dialogue line from the scene's mouth tracks vs audio.",
      inputSchema: z.object({ character: z.string().optional() }),
      execute: async (_p, input) => {
        const reports: Record<string, unknown> = {};
        for (const d of P.scene.dialogue) {
          if (input.character && d.character !== input.character) continue;
          if (!d.audio) continue;
          let audio: Awaited<ReturnType<typeof decodeAudioFile>>;
          try { audio = await decodeAudioFile(resolve(P.workDir, d.audio)); } catch { continue; }
          const mouthTrack = P.scene.tracks.find((t) => t.target === `${d.character}.mouth`);
          const jawTrack = P.scene.tracks.find((t) => t.target === `${d.character}.jaw`);
          const keys = (mouthTrack?.keys ?? []) as Array<{ t: number; v: string }>;
          const segments = keys.map((k, i) => ({ viseme: k.v, start: k.t, end: keys[i + 1]?.t ?? (d.end ?? k.t + 0.1) })).filter((s) => s.end > s.start);
          const jawTimes: number[] = [], jawVals: number[] = [];
          if (jawTrack) {
            const fps = P.scene.settings.fps;
            for (let t = d.start; t <= (d.end ?? t); t += 1 / fps) { jawTimes.push(t - d.start); jawVals.push((evaluateTrack(jawTrack as never, t) as number) ?? 0); }
          }
          const shiftedSegs = segments.map((s) => ({ ...s, start: s.start - d.start, end: s.end - d.start }));
          const report = lipSyncQA(audio, shiftedSegs, jawTrack ? { times: jawTimes, jaw: jawVals } : undefined, { fps: P.scene.settings.fps });
          reports[d.id] = { character: d.character, ...report };
        }
        return { reports };
      },
    });
    executor.addTool({
      name: "run_motion_qa", description: "Motion-only QA subset (foot slide, jitter, too-fast, limb lock).",
      inputSchema: z.object({}),
      execute: () => {
        const issues = lintScene(P.scene).filter((i) => ["foot-slide", "motion-jitter", "motion-too-fast", "limb-lock"].includes(i.code));
        return { issues, summary: summarizeIssues(issues) };
      },
    });
  executor.addTool({
    name: "run_flash_lint",
    description: "Photosensitivity check: flags >3 luminance flashes/sec and >2 saturated-red flashes/sec (WCAG 2.3.1-style thresholds).",
    inputSchema: z.object({}),
    execute: () => {
      const issues = flashLintScene(P.scene);
      return { issues, passed: !issues.some((i) => i.severity === "error") };
    },
  });
}
