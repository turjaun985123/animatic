/**
 * Dailies orchestration (v4 P9): take a batch of scenes (files and/or the
 * current project scene), QC each one (lint + Studio Grade Score), render a
 * low-resolution review MP4 + contact sheet per take, and emit a review
 * index (`index.html`) plus a machine-readable `dailies-report.json`.
 *
 * Verdicts: `select` (clean + SGS ≥ 85 or certified), `review` (clean and
 * at/above the requested minimum score), `fix` (lint errors, below minimum,
 * or render failure), `error` (take could not be loaded at all). One bad
 * take never sinks the batch — it is reported and the run continues.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseScene, sceneEnd, type SceneDocument } from "@animatic/core";
import { renderVideo, contactSheet } from "@animatic/render";
import { lintScene } from "./qa.js";
import { scoreStudioGrade } from "./sgs.js";

export type DailiesVerdict = "select" | "review" | "fix" | "error";

export interface DailiesTakeReport {
  id: string;
  source: string;
  verdict: DailiesVerdict;
  lintErrors: number;
  lintWarnings: number;
  sgs: number | null;
  certified: boolean;
  durationSec: number;
  mp4?: string;
  sheet?: string;
  notes: string[];
  error?: string;
}

export interface DailiesReport {
  outDir: string;
  minScore: number;
  renderPreviews: boolean;
  takes: DailiesTakeReport[];
  counts: Record<DailiesVerdict, number>;
}

export interface RunDailiesOptions {
  outDir: string;
  workDir: string;
  width?: number;
  height?: number;
  fps?: number;
  minScore?: number;
  renderPreviews?: boolean;
  currentScene?: SceneDocument;
}

function escapeHtml(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function sanitizeId(raw: string): string {
  const id = raw.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return id || "take";
}

function verdictColors(v: DailiesVerdict): string {
  return { select: "#1d9a6c", review: "#b98a1d", fix: "#c2452d", error: "#7a2d1d" }[v];
}

function renderIndexHtml(report: DailiesReport): string {
  const rows = report.takes.map((t) => {
    const media = t.mp4
      ? `<video controls preload="metadata" src="${escapeHtml(t.mp4)}" style="width:320px"></video>`
      : "";
    const sheet = t.sheet ? `<img src="${escapeHtml(t.sheet)}" alt="" style="width:320px">` : "";
    const notes = [...t.notes, ...(t.error ? [`Error: ${t.error}`] : [])]
      .map((n) => `<li>${escapeHtml(n)}</li>`).join("");
    return `<tr>
      <td><strong>${escapeHtml(t.id)}</strong><br><small>${escapeHtml(t.source)}</small></td>
      <td><span style="background:${verdictColors(t.verdict)};color:#fff;padding:2px 8px;border-radius:10px">${t.verdict}</span></td>
      <td>${t.sgs === null ? "—" : t.sgs.toFixed(1)}${t.certified ? " ★" : ""}</td>
      <td>${t.lintErrors} err / ${t.lintWarnings} warn</td>
      <td>${t.durationSec.toFixed(1)}s</td>
      <td>${media}${sheet}<ul>${notes}</ul></td>
    </tr>`;
  }).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Animatic Dailies</title>
<style>body{font-family:system-ui,sans-serif;background:#10161c;color:#dbe7ec;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #26343f;padding:8px;vertical-align:top}th{text-align:left}</style>
</head><body>
<h1>Animatic Dailies</h1>
<p>Minimum SGS for review: ${report.minScore} · Previews rendered: ${report.renderPreviews ? "yes" : "no"} · Takes: ${report.takes.length} (select ${report.counts.select} · review ${report.counts.review} · fix ${report.counts.fix} · error ${report.counts.error})</p>
<table><thead><tr><th>Take</th><th>Verdict</th><th>SGS</th><th>Lint</th><th>Duration</th><th>Preview</th></tr></thead>
<tbody>
${rows}
</tbody></table>
</body></html>
`;
}

export async function runDailies(sources: string[], opts: RunDailiesOptions): Promise<DailiesReport> {
  const outDir = resolve(opts.outDir);
  await mkdir(outDir, { recursive: true });
  const minScore = Math.max(0, Math.min(100, opts.minScore ?? 70));
  const renderPreviews = opts.renderPreviews ?? true;
  const takes: DailiesTakeReport[] = [];
  const usedIds = new Set<string>();
  const nextId = (base: string): string => {
    let id = sanitizeId(base);
    let n = 2;
    while (usedIds.has(id)) id = `${sanitizeId(base)}-${n++}`;
    usedIds.add(id);
    return id;
  };

  const effectiveSources: Array<{ source: string; scene?: SceneDocument }> = sources.map((s) => ({ source: s }));
  if (!effectiveSources.length && opts.currentScene) {
    effectiveSources.push({ source: "current", scene: opts.currentScene });
  }

  for (const entry of effectiveSources) {
    const id = nextId(entry.source === "current" ? (entry.scene?.name ?? "current") : basename(entry.source));
    const base: DailiesTakeReport = {
      id,
      source: entry.source,
      verdict: "fix",
      lintErrors: 0,
      lintWarnings: 0,
      sgs: null,
      certified: false,
      durationSec: 0,
      notes: [],
    };
    let scene: SceneDocument;
    try {
      scene = entry.scene ?? parseScene(JSON.parse(await readFile(resolve(opts.workDir, entry.source), "utf8")) as SceneDocument);
    } catch (e) {
      takes.push({ ...base, verdict: "error", error: e instanceof Error ? e.message : String(e) });
      continue;
    }
    const durationSec = Math.round(sceneEnd(scene) * 10) / 10;
    base.durationSec = durationSec;
    const issues = lintScene(scene);
    base.lintErrors = issues.filter((i) => i.severity === "error").length;
    base.lintWarnings = issues.filter((i) => i.severity === "warning").length;
    for (const i of issues.filter((x) => x.severity === "error").slice(0, 3)) {
      base.notes.push(`${i.code}: ${i.message}`);
    }
    const sgs = scoreStudioGrade(scene);
    base.sgs = sgs.overall;
    base.certified = sgs.certification.filmEligible || sgs.certification.heroReady;

    let renderError: string | undefined;
    if (renderPreviews) {
      try {
        const mp4Name = `${id}.mp4`;
        await renderVideo(scene, {
          outputPath: join(outDir, mp4Name),
          width: opts.width ?? 480,
          height: opts.height ?? 270,
          fps: opts.fps ?? Math.min(12, scene.settings.fps || 12),
          crf: 26,
          encoderPreset: "veryfast",
          baseDir: opts.workDir,
        });
        base.mp4 = mp4Name;
        const sheetName = `${id}-sheet.png`;
        const times = [0.15, 0.5, 0.85].map((f) => Math.max(0, durationSec * f));
        await contactSheet(scene, times, { path: join(outDir, sheetName), cellWidth: 320 });
        base.sheet = sheetName;
      } catch (e) {
        renderError = e instanceof Error ? e.message : String(e);
        base.notes.push(`render failed: ${renderError.slice(0, 200)}`);
      }
    }

    if (base.lintErrors > 0) base.verdict = "fix";
    else if (renderError) base.verdict = "fix";
    else if (base.sgs < minScore) {
      base.verdict = "fix";
      base.notes.push(`SGS ${base.sgs.toFixed(1)} below minimum ${minScore}.`);
    } else if (base.sgs >= 85 || base.certified) base.verdict = "select";
    else base.verdict = "review";
    takes.push(base);
  }

  const counts: Record<DailiesVerdict, number> = { select: 0, review: 0, fix: 0, error: 0 };
  for (const t of takes) counts[t.verdict]++;
  const report: DailiesReport = { outDir, minScore, renderPreviews, takes, counts };
  await writeFile(join(outDir, "dailies-report.json"), JSON.stringify(report, null, 2) + "\n");
  await writeFile(join(outDir, "index.html"), renderIndexHtml(report));
  return report;
}
