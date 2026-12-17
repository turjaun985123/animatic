/**
 * Collaboration (spec 3.7): canonical serialization for git-friendly diffs,
 * semantic three-way merge by node ID + time range with typed conflicts,
 * review comments sidecar, and QA approval gates.
 */
import type { PatchOp } from "@animatic/core";

export function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalStringify(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
export function canonicalSceneString(scene: unknown): string {
  // Pretty canonical form for VCS: 2-space indent over sorted keys.
  return JSON.stringify(sortDeep(scene), null, 2);
}
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortDeep(o[k])]));
  }
  return v;
}

export interface MergeConflict { code: "same-property" | "deleted-vs-edited" | "overlapping-time"; path: string; ours?: unknown; theirs?: unknown; detail: string }
export interface MergeResult<T> { merged: T; conflicts: MergeConflict[] }

function isIdArray(v: unknown): v is Array<Record<string, unknown>> {
  return Array.isArray(v) && v.every((x) => x && typeof x === "object" && typeof (x as Record<string, unknown>)["id"] === "string");
}
function mergeValue(path: string, base: unknown, ours: unknown, theirs: unknown, conflicts: MergeConflict[]): unknown {
  if (canonicalStringify(ours) === canonicalStringify(base)) return theirs;
  if (canonicalStringify(theirs) === canonicalStringify(base)) return ours;
  if (canonicalStringify(ours) === canonicalStringify(theirs)) return ours;
  if (Array.isArray(base) && Array.isArray(ours) && Array.isArray(theirs)) {
    if (isIdArray(base) && isIdArray(ours) && isIdArray(theirs)) {
      const byId = (arr: Array<Record<string, unknown>>) => new Map(arr.map((x) => [String(x["id"]), x]));
      const bMap = byId(base), oMap = byId(ours), tMap = byId(theirs);
      const order: string[] = [];
      for (const x of [...base, ...ours, ...theirs]) { const id = String(x["id"]); if (!order.includes(id)) order.push(id); }
      const out: unknown[] = [];
      for (const id of order) {
        const b = bMap.get(id), o = oMap.get(id), t = tMap.get(id);
        const p = `${path}/${id}`;
        if (o === undefined && t !== undefined && b !== undefined && canonicalStringify(t) !== canonicalStringify(b)) {
          conflicts.push({ code: "deleted-vs-edited", path: p, theirs: t, detail: `Deleted in ours, edited in theirs (#${id}). Kept edited version.` });
          out.push(t); continue;
        }
        if (t === undefined && o !== undefined && b !== undefined && canonicalStringify(o) !== canonicalStringify(b)) {
          conflicts.push({ code: "deleted-vs-edited", path: p, ours: o, detail: `Deleted in theirs, edited in ours (#${id}). Kept edited version.` });
          out.push(o); continue;
        }
        if (o === undefined || t === undefined) {
          const kept = o ?? t;
          if (kept !== undefined) out.push(kept);
          continue;
        }
        out.push(mergeValue(p, b, o, t, conflicts));
      }
      return out;
    }
    // Marker arrays keyed by name get id-semantics via name field.
    conflicts.push({ code: "same-property", path, ours, theirs, detail: "Both sides changed this list differently; kept ours." });
    return ours;
  }
  if (base && ours && theirs && typeof base === "object" && typeof ours === "object" && typeof theirs === "object" && !Array.isArray(base) && !Array.isArray(ours) && !Array.isArray(theirs)) {
    const bo = base as Record<string, unknown>, oo = ours as Record<string, unknown>, to = theirs as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(bo), ...Object.keys(oo), ...Object.keys(to)]);
    for (const k of keys) {
      if (!(k in oo) && !(k in to)) continue;
      if (!(k in oo)) { out[k] = to[k]; continue; }
      if (!(k in to)) { out[k] = oo[k]; continue; }
      out[k] = mergeValue(`${path}/${k}`, bo[k], oo[k], to[k], conflicts);
    }
    return out;
  }
  conflicts.push({ code: "same-property", path, ours, theirs, detail: "Both sides changed the same property differently; kept ours." });
  return ours;
}
interface TrackLike { target?: string; keys?: Array<{ t: number }> }
function trackRange(tr: TrackLike): [number, number] {
  const ks = tr.keys ?? [];
  return ks.length ? [ks[0]!.t, ks[ks.length - 1]!.t] : [0, 0];
}
/** Three-way semantic merge of scene-shaped documents. */
export function semanticMerge<T>(base: T, ours: T, theirs: T): MergeResult<T> {
  const conflicts: MergeConflict[] = [];
  const merged = mergeValue("", base, ours, theirs, conflicts) as T;
  // Overlapping-time check for tracks added on both sides to the same target.
  const baseTracks = (((base as Record<string, unknown>)["tracks"] as TrackLike[]) ?? []);
  const oursTracks = (((ours as Record<string, unknown>)["tracks"] as TrackLike[]) ?? []);
  const theirsTracks = (((theirs as Record<string, unknown>)["tracks"] as TrackLike[]) ?? []);
  const baseKeys = new Set(baseTracks.map((t) => canonicalStringify(t)));
  const oursAdded = oursTracks.filter((t) => !baseKeys.has(canonicalStringify(t)));
  const theirsAdded = theirsTracks.filter((t) => !baseKeys.has(canonicalStringify(t)));
  for (const o of oursAdded) for (const t of theirsAdded) {
    if (o.target && o.target === t.target && canonicalStringify(o) !== canonicalStringify(t)) {
      const [o0, o1] = trackRange(o), [t0, t1] = trackRange(t);
      if (o0 <= t1 && t0 <= o1) {
        conflicts.push({ code: "overlapping-time", path: `/tracks/${o.target}`, ours: o, theirs: t, detail: `Both sides added overlapping tracks on "${o.target}" (${o0.toFixed(1)}-${o1.toFixed(1)}s vs ${t0.toFixed(1)}-${t1.toFixed(1)}s); kept ours.` });
      }
    }
  }
  return { merged, conflicts };
}

export interface ReviewComment {
  id: string;
  time: number;
  node?: string;
  text: string;
  status: "open" | "resolved";
  suggestedPatch?: PatchOp[];
}
export function parseComments(json: string): ReviewComment[] {
  const raw = JSON.parse(json) as ReviewComment[];
  if (!Array.isArray(raw)) throw new Error("Comments sidecar must be a JSON array.");
  return raw.map((c, i) => ({ ...c, id: c.id ?? `c${i}`, status: c.status ?? "open" }));
}
export function resolveComment(comments: ReviewComment[], id: string): ReviewComment[] {
  return comments.map((c) => c.id === id ? { ...c, status: "resolved" as const } : c);
}
export function commentPatches(comments: ReviewComment[]): PatchOp[] {
  return comments.filter((c) => c.status === "open").flatMap((c) => c.suggestedPatch ?? []);
}
export interface ApprovalGateResult { approved: boolean; reasons: string[] }
export function approvalGate(issues: Array<{ severity: string }>, score: number, thresholds: { minScore: number; maxErrors: number }): ApprovalGateResult {
  const reasons: string[] = [];
  const errors = issues.filter((i) => i.severity === "error").length;
  if (score < thresholds.minScore) reasons.push(`score ${Math.round(score)} < required ${thresholds.minScore}`);
  if (errors > thresholds.maxErrors) reasons.push(`${errors} QA errors > allowed ${thresholds.maxErrors}`);
  return { approved: reasons.length === 0, reasons };
}
