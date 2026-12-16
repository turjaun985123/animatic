import type { SceneDocument } from "@animatic/core";

export interface SceneDiff {
  nodesAdded: string[]; nodesRemoved: string[]; nodesChanged: Array<{ id: string; fields: string[] }>;
  tracksAdded: number; tracksRemoved: number;
  dialogueAdded: string[]; dialogueRemoved: string[]; dialogueChanged: string[];
  durationBefore: number; durationAfter: number;
  summary: string;
}
function collectNodes(scene: SceneDocument): Map<string, SceneDocument["nodes"][number]> {
  const out = new Map<string, SceneDocument["nodes"][number]>();
  const walk = (nodes: SceneDocument["nodes"]) => {
    for (const n of nodes) {
      out.set(n.id, n);
      if (n.type === "group") walk(n.children);
    }
  };
  walk(scene.nodes);
  return out;
}
export function diffScenes(a: SceneDocument, b: SceneDocument): SceneDiff {
  const na = collectNodes(a), nb = collectNodes(b);
  const nodesAdded = [...nb.keys()].filter((id) => !na.has(id));
  const nodesRemoved = [...na.keys()].filter((id) => !nb.has(id));
  const nodesChanged: SceneDiff["nodesChanged"] = [];
  for (const [id, nodeB] of nb) {
    const nodeA = na.get(id);
    if (!nodeA) continue;
    const fields: string[] = [];
    const keys = new Set([...Object.keys(nodeA), ...Object.keys(nodeB)]);
    for (const k of keys) {
      if (JSON.stringify((nodeA as unknown as Record<string, unknown>)[k]) !== JSON.stringify((nodeB as unknown as Record<string, unknown>)[k])) fields.push(k);
    }
    if (fields.length) nodesChanged.push({ id, fields });
  }
  const trackKey = (t: SceneDocument["tracks"][number]) => `${t.target}:${t.kind}`;
  const ta = new Map(a.tracks.map((t) => [trackKey(t), t]));
  const tb = new Map(b.tracks.map((t) => [trackKey(t), t]));
  const tracksAdded = [...tb.keys()].filter((k) => !ta.has(k)).length;
  const tracksRemoved = [...ta.keys()].filter((k) => !tb.has(k)).length;
  const da = new Map(a.dialogue.map((d) => [d.id, d]));
  const db = new Map(b.dialogue.map((d) => [d.id, d]));
  const dialogueAdded = [...db.keys()].filter((id) => !da.has(id));
  const dialogueRemoved = [...da.keys()].filter((id) => !db.has(id));
  const dialogueChanged = [...db.entries()].filter(([id, d]) => da.has(id) && JSON.stringify(da.get(id)) !== JSON.stringify(d)).map(([id]) => id);
  const durationBefore = a.duration, durationAfter = b.duration;
  const parts: string[] = [];
  if (nodesAdded.length) parts.push(`+nodes ${nodesAdded.join(",")}`);
  if (nodesRemoved.length) parts.push(`-nodes ${nodesRemoved.join(",")}`);
  if (nodesChanged.length) parts.push(`~nodes ${nodesChanged.map((c) => `${c.id}(${c.fields.join(",")})`).join(" ")}`);
  if (tracksAdded || tracksRemoved) parts.push(`tracks +${tracksAdded}/-${tracksRemoved}`);
  if (dialogueAdded.length) parts.push(`+dialogue ${dialogueAdded.join(",")}`);
  if (dialogueRemoved.length) parts.push(`-dialogue ${dialogueRemoved.join(",")}`);
  if (dialogueChanged.length) parts.push(`~dialogue ${dialogueChanged.join(",")}`);
  if (durationBefore !== durationAfter) parts.push(`duration ${durationBefore.toFixed(1)}s->${durationAfter.toFixed(1)}s`);
  return {
    nodesAdded, nodesRemoved, nodesChanged, tracksAdded, tracksRemoved,
    dialogueAdded, dialogueRemoved, dialogueChanged,
    durationBefore, durationAfter,
    summary: parts.length ? parts.join("; ") : "no changes",
  };
}
