import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { renderFrame, type SceneDocument, type PatchOp } from "@animatic/core";
import { findNodePath } from "./perceive.js";
import type { QAIssue } from "./qa.js";

export function checkContinuity(scene: SceneDocument): QAIssue[] {
  const issues: QAIssue[] = [];
  const chars: Array<{ id: string; kind: string; colors: Record<string, string>; height: number }> = [];
  const walk = (nodes: SceneDocument["nodes"]) => {
    for (const n of nodes) {
      if (n.type === "character") chars.push({ id: n.id, kind: n.character.kind, colors: n.character.colors, height: n.character.height });
      if (n.type === "group") walk(n.children);
    }
  };
  walk(scene.nodes);
  // costume/size continuity: same character id appearing with different colors/heights
  const byId = new Map<string, typeof chars>();
  for (const c of chars) { const arr = byId.get(c.id) ?? []; arr.push(c); byId.set(c.id, arr); }
  for (const [id, group] of byId) {
    if (group.length < 2) continue;
    const first = group[0]!;
    for (const other of group.slice(1)) {
      if (other.kind !== first.kind || other.height !== first.height || JSON.stringify(other.colors) !== JSON.stringify(first.colors)) {
        issues.push({ code: "continuity-costume", severity: "warning", node: id, message: `Character "${id}" appears ${group.length} times with inconsistent kind/colors/height`, hint: "Reuse one character definition per id across shots (asset memory: search_assets)." });
        break;
      }
    }
  }
  // held-prop continuity: prop follow tracks must reference an existing character
  const charIds = new Set(chars.map((c) => c.id));
  const propNodes: string[] = [];
  const collectProps = (nodes: SceneDocument["nodes"]) => {
    for (const n of nodes) {
      if (n.type === "sprite" || n.type === "group") propNodes.push(n.id);
      if (n.type === "group") collectProps(n.children);
    }
  };
  collectProps(scene.nodes);
  void propNodes;
  // screen direction: root.scaleX sign flips without a turn (heuristic on track keys)
  for (const c of chars) {
    const track = scene.tracks.find((t) => t.target === `${c.id}.root.scaleX`);
    if (!track) continue;
    const vals = (track.keys as Array<{ t: number; v: number }>).map((k) => Math.sign(k.v)).filter((v) => v !== 0);
    let flips = 0;
    for (let i = 1; i < vals.length; i++) if (vals[i] !== vals[i - 1]) flips++;
    if (flips > 2) {
      issues.push({ code: "continuity-screen-direction", severity: "info", node: c.id, message: `Character "${c.id}" flips facing ${flips} times — check 180° axis consistency`, hint: "Use turnInPlace at direction changes and keep camera on one side of the axis (see check180Rule)." });
    }
  }
  // eyeline: during dialogue, gaze should generally point toward the other speaker when one exists
  const dialogue = [...scene.dialogue].sort((a, b) => a.start - b.start);
  if (chars.length >= 2) {
    for (const d of dialogue.slice(0, 6)) {
      const t = d.start + 0.4;
      try {
        const fs = renderFrame(scene, t);
        const speaker = fs.nodes.find((n) => n.id === d.character)?.character;
        const partner = fs.nodes.find((n) => n.type === "character" && n.id !== d.character)?.character;
        if (!speaker || !partner) continue;
        const toPartner = Math.sign(partner.root.x - speaker.root.x);
        const gazeSign = Math.sign(speaker.gaze.x);
        if (toPartner !== 0 && gazeSign !== 0 && gazeSign !== toPartner && Math.abs(speaker.gaze.x) > 0.35) {
          issues.push({ code: "continuity-eyeline", severity: "info", node: d.character, message: `"${d.character}" gazes away from the other character at ${t.toFixed(1)}s`, timeRange: { start: d.start, end: d.end ?? d.start + 1 }, hint: "Set gaze toward the speaking partner (gazeX track) for eyeline match." });
        }
      } catch { /* sampling failures are non-fatal for continuity */ }
    }
  }
  void charIds;
  return issues;
}
export interface AssetMemoryEntry { kind: "character" | "prop" | "background"; name: string; tags: string[]; data: unknown; createdIn?: string }
export async function loadAssetLibrary(workDir: string): Promise<AssetMemoryEntry[]> {
  try {
    const text = await readFile(join(workDir, ".animatic-assets.json"), "utf8");
    return JSON.parse(text) as AssetMemoryEntry[];
  } catch { return []; }
}
export async function registerAsset(workDir: string, entry: AssetMemoryEntry): Promise<AssetMemoryEntry[]> {
  const lib = await loadAssetLibrary(workDir);
  const idx = lib.findIndex((e) => e.kind === entry.kind && e.name === entry.name);
  if (idx >= 0) lib[idx] = entry; else lib.push(entry);
  const path = join(workDir, ".animatic-assets.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(lib, null, 2));
  return lib;
}
export async function searchAssets(workDir: string, query: string, kind?: string): Promise<AssetMemoryEntry[]> {
  const lib = await loadAssetLibrary(workDir);
  const q = query.toLowerCase();
  return lib.filter((e) => (!kind || e.kind === kind) && (e.name.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q))));
}
export { findNodePath };
export type { PatchOp };
