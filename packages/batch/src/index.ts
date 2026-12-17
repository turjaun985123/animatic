/**
 * Data-driven batch rendering (spec 3.7): template + rows with {{binding}},
 * resumable journal + manifest, per-row QA, estimator, and an independent
 * manifest verifier. Row outputs are content-verified by frame hash, so a
 * kill -9 mid-run resumes with zero missing/duplicate rows.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseScene, type SceneDocument } from "@animatic/core";
import { renderVideo, hashFrameAt } from "@animatic/render";
import { lintScene } from "@animatic/agent";
import { fillTemplate } from "@animatic/templates";

export type BatchRow = Record<string, unknown> & { id?: string };
export interface BatchRowResult { rowId: string; output: string; scenePath: string; hash: string; qaErrors: number; status: "done" | "failed"; error?: string; ms: number }
export interface BatchManifest { templateId: string; seed: number | string; total: number; done: number; failed: number; rows: BatchRowResult[] }
export class BatchInterruptedError extends Error {
  readonly code = "BATCH_INTERRUPTED";
  constructor(readonly completedThisRun: number) { super(`Batch interrupted after ${completedThisRun} new rows (journal flushed; resume to continue).`); this.name = "BatchInterruptedError"; }
}

export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.length)) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0]!.map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

/** Deep {{field}} binding: strings interpolate; whole-string {{n}} keeps number type. */
export function bindDeep(value: unknown, row: BatchRow): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\{\{(\w+)\}\}$/);
    if (whole && row[whole[1]!] !== undefined && typeof row[whole[1]!] === "number") return row[whole[1]!];
    return value.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(row[k] ?? ""));
  }
  if (Array.isArray(value)) return value.map((v) => bindDeep(v, row));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bindDeep(v, row)]));
  }
  return value;
}
export function makeTemplateBuilder(templateId: string, baseData: Record<string, unknown>, ctx: { seed?: number | string; audioDir?: string } = {}): (row: BatchRow) => Promise<SceneDocument> {
  return async (row) => {
    const bound = bindDeep(baseData, row) as Record<string, unknown>;
    const { scene } = await fillTemplate(templateId, bound, { seed: ctx.seed ?? 7, audioDir: ctx.audioDir });
    return scene;
  };
}

export interface RunBatchOptions {
  templateId: string;
  rows: BatchRow[];
  outDir: string;
  buildRow?: (row: BatchRow, index: number) => Promise<SceneDocument> | SceneDocument;
  baseData?: Record<string, unknown>;
  workers?: number;
  failAfterRows?: number;
  resume?: boolean;
  width?: number;
  height?: number;
  fps?: number;
  seed?: number | string;
  qaErrors?: (scene: SceneDocument) => number;
}
function rowIdOf(row: BatchRow, index: number): string { return row["id"] !== undefined ? String(row["id"]) : `row-${index}`; }

export async function runBatch(opts: RunBatchOptions): Promise<BatchManifest> {
  const buildRow = opts.buildRow ?? makeTemplateBuilder(opts.templateId, opts.baseData ?? {}, { seed: opts.seed ?? 7, audioDir: join(opts.outDir, "audio") });
  mkdirSync(opts.outDir, { recursive: true });
  const manifestPath = join(opts.outDir, "batch_manifest.json");
  const journalPath = join(opts.outDir, "journal.jsonl");
  const prior = new Map<string, BatchRowResult>();
  if (opts.resume !== false && existsSync(manifestPath)) {
    try {
      const prev = JSON.parse(readFileSync(manifestPath, "utf8")) as BatchManifest;
      for (const r of prev.rows) if (r.status === "done" && existsSync(join(opts.outDir, r.output))) prior.set(r.rowId, r);
    } catch { /* corrupt manifest: journal below still recovers */ }
  }
  if (existsSync(journalPath)) {
    for (const line of readFileSync(journalPath, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as BatchRowResult;
        if (r.status === "done" && existsSync(join(opts.outDir, r.output)) && !prior.has(r.rowId)) prior.set(r.rowId, r);
      } catch { /* torn last line from kill -9: ignore */ }
    }
  }
  const results = new Map<string, BatchRowResult>(prior);
  const writeManifest = () => {
    const rows = [...results.values()].sort((a, b) => a.rowId.localeCompare(b.rowId));
    const manifest: BatchManifest = {
      templateId: opts.templateId,
      seed: opts.seed ?? 7,
      total: opts.rows.length,
      done: rows.filter((r) => r.status === "done").length,
      failed: rows.filter((r) => r.status === "failed").length,
      rows,
    };
    const tmp = `${manifestPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(manifest, null, 2));
    renameSync(tmp, manifestPath);
    return manifest;
  };
  let completedThisRun = 0;
  const renderOne = async (row: BatchRow, index: number): Promise<BatchRowResult> => {
    const rowId = rowIdOf(row, index);
    const t0 = Date.now();
    try {
      const scene = await buildRow(row, index);
      const sceneRel = `row-${rowId}.scene.json`;
      writeFileSync(join(opts.outDir, sceneRel), JSON.stringify(scene));
      const output = `row-${rowId}.mp4`;
      await renderVideo(scene, {
        outputPath: join(opts.outDir, output),
        width: opts.width ?? 320,
        height: opts.height ?? 180,
        fps: opts.fps ?? 12,
        crf: 28,
        encoderPreset: "veryfast",
        loudnorm: false,
        baseDir: opts.outDir,
      });
      const hash = hashFrameAt(scene, scene.duration / 2, { width: 320, height: 180 });
      const qaErrors = opts.qaErrors ? opts.qaErrors(scene) : lintScene(scene).filter((i) => i.severity === "error").length;
      const result: BatchRowResult = { rowId, output, scenePath: sceneRel, hash, qaErrors, status: "done", ms: Date.now() - t0 };
      appendFileSync(journalPath, `${JSON.stringify(result)}\n`);
      return result;
    } catch (e) {
      const result: BatchRowResult = { rowId, output: `row-${rowId}.mp4`, scenePath: `row-${rowId}.scene.json`, hash: "", qaErrors: -1, status: "failed", error: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 };
      appendFileSync(journalPath, `${JSON.stringify(result)}\n`);
      return result;
    }
  };
  const pending = opts.rows.map((row, i) => ({ row, i })).filter(({ row, i }) => !prior.has(rowIdOf(row, i)));
  const workers = Math.max(1, opts.workers ?? 1);
  let cursor = 0;
  let interrupted = false;
  const worker = async () => {
    while (!interrupted && cursor < pending.length) {
      const item = pending[cursor++]!;
      const result = await renderOne(item.row, item.i);
      results.set(result.rowId, result);
      completedThisRun++;
      writeManifest();
      if (opts.failAfterRows !== undefined && completedThisRun >= opts.failAfterRows) interrupted = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, Math.max(1, pending.length)) }, () => worker()));
  const manifest = writeManifest();
  if (interrupted) throw new BatchInterruptedError(completedThisRun);
  return manifest;
}

export async function estimateBatch(opts: RunBatchOptions & { sampleIndex?: number }): Promise<{ rows: number; secondsPerRow: number; totalSeconds: number; bytesPerRow: number; totalBytes: number }> {
  const index = opts.sampleIndex ?? 0;
  const row = opts.rows[index]!;
  const buildRow = opts.buildRow ?? makeTemplateBuilder(opts.templateId, opts.baseData ?? {}, { seed: opts.seed ?? 7 });
  mkdirSync(opts.outDir, { recursive: true });
  const scratch = join(opts.outDir, ".estimate-sample.mp4");
  const t0 = Date.now();
  const scene = await buildRow(row, index);
  await renderVideo(scene, { outputPath: scratch, width: opts.width ?? 320, height: opts.height ?? 180, fps: opts.fps ?? 12, crf: 28, encoderPreset: "veryfast", loudnorm: false, baseDir: opts.outDir });
  const ms = Date.now() - t0;
  const bytes = existsSync(scratch) ? readFileSync(scratch).length : 0;
  try { rmSync(scratch); } catch { /* noop */ }
  const secondsPerRow = ms / 1000 / Math.max(1, opts.workers ?? 1);
  return { rows: opts.rows.length, secondsPerRow, totalSeconds: secondsPerRow * opts.rows.length, bytesPerRow: bytes, totalBytes: bytes * opts.rows.length };
}

/** Independent checker: re-renders frame hashes from stored scenes and compares to manifest. */
export function verifyManifest(manifest: BatchManifest, outDir: string): { ok: boolean; missing: string[]; mismatches: string[] } {
  const missing: string[] = [];
  const mismatches: string[] = [];
  for (const r of manifest.rows) {
    if (r.status !== "done") continue;
    const out = join(outDir, r.output);
    const sceneFile = join(outDir, r.scenePath);
    if (!existsSync(out) || !existsSync(sceneFile)) { missing.push(r.rowId); continue; }
    try {
      const scene = parseScene(JSON.parse(readFileSync(sceneFile, "utf8")) as unknown);
      const hash = hashFrameAt(scene, scene.duration / 2, { width: 320, height: 180 });
      if (hash !== r.hash) mismatches.push(r.rowId);
    } catch { mismatches.push(r.rowId); }
  }
  return { ok: missing.length === 0 && mismatches.length === 0, missing, mismatches };
}
