/**
 * Brand kits + series continuity (spec 3.7): constraint linter with BR0xx
 * codes over scene JSON, and a series bible registry that tracks recurring
 * characters/assets across episodes.
 */
import { z } from "zod";
import type { SceneDocument } from "@animatic/core";

export const BrandKitSchema = z.object({
  id: z.string(),
  name: z.string(),
  palette: z.array(z.string()).default([]),
  fonts: z.array(z.string()).default([]),
  logoNodeId: z.string().optional(),
  captionStyle: z.object({ fontSize: z.number().optional(), color: z.string().optional() }).optional(),
  safeMarginFrac: z.number().min(0).max(0.3).default(0.05),
  voicePrefs: z.record(z.string(), z.string()).default({}),
  musicPrefs: z.string().optional(),
  forbiddenWords: z.array(z.string()).default([]),
  forbiddenAssets: z.array(z.string()).default([]),
});
export type BrandKit = z.infer<typeof BrandKitSchema>;
export interface BrandIssue { code: string; severity: "error" | "warning"; message: string; fix: string; node?: string }

const NEUTRALS = new Set(["#ffffff", "#000000"]);
function normColor(c: string): string {
  const m = c.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(m)) return `#${m.slice(1).split("").map((x) => x + x).join("")}`;
  return m;
}
interface WalkedNode { id: string; type: string; node: Record<string, unknown>; path: string }
function walkNodes(scene: SceneDocument): WalkedNode[] {
  const out: WalkedNode[] = [];
  const walk = (nodes: SceneDocument["nodes"], prefix: string) => nodes.forEach((n, i) => {
    const path = `${prefix}/${i}`;
    out.push({ id: n.id, type: n.type, node: n as unknown as Record<string, unknown>, path });
    if (n.type === "group") walk(n.children, `${path}/children`);
  });
  walk(scene.nodes, "/nodes");
  return out;
}

export function lintBrand(scene: SceneDocument, kitIn: BrandKit): BrandIssue[] {
  const kit = BrandKitSchema.parse(kitIn);
  const issues: BrandIssue[] = [];
  const palette = new Set(kit.palette.map(normColor));
  const W = scene.settings.width, H = scene.settings.height;
  const marginX = W * kit.safeMarginFrac;
  const forbidden = kit.forbiddenWords.map((w) => w.toLowerCase());
  let hasLogo = false;
  for (const { id, type, node } of walkNodes(scene)) {
    if (kit.logoNodeId && id === kit.logoNodeId) hasLogo = true;
    if (kit.forbiddenAssets.includes(id)) issues.push({ code: "BR006", severity: "error", node: id, message: `Forbidden asset "${id}" present.`, fix: `Remove node "${id}" (brand forbiddenAssets).` });
    const shape = node["shape"] as { fill?: string; stroke?: string } | undefined;
    for (const c of [shape?.fill, shape?.stroke]) {
      if (c && !NEUTRALS.has(normColor(c)) && !palette.has(normColor(c))) {
        issues.push({ code: "BR001", severity: "error", node: id, message: `Color ${c} on "${id}" is outside brand palette.`, fix: `Recolor "${id}" to a palette color (${kit.palette.join(", ") || "none defined"}).` });
      }
    }
    if (type === "text") {
      const fill = node["fill"] as string | undefined;
      if (fill && !NEUTRALS.has(normColor(fill)) && palette.size && !palette.has(normColor(fill))) {
        issues.push({ code: "BR001", severity: "error", node: id, message: `Text color ${fill} on "${id}" is outside brand palette.`, fix: `Use a palette text color (${kit.palette.join(", ")}).` });
      }
      const fontFamily = node["fontFamily"] as string | undefined;
      if (fontFamily && kit.fonts.length && !kit.fonts.includes(fontFamily)) {
        issues.push({ code: "BR005", severity: "warning", node: id, message: `Font "${fontFamily}" on "${id}" is not in brand fonts (${kit.fonts.join(", ")}).`, fix: `Set fontFamily to a brand font on "${id}".` });
      }
      const tr = node["transform"] as { x?: number; y?: number } | undefined;
      if (tr && typeof tr.x === "number" && (tr.x < marginX || tr.x > W - marginX)) {
        issues.push({ code: "BR002", severity: "error", node: id, message: `Text "${id}" sits inside the ${Math.round(kit.safeMarginFrac * 100)}% safe margin (x=${Math.round(tr.x)}).`, fix: `Move "${id}" inside the safe area (x between ${Math.round(marginX)} and ${Math.round(W - marginX)}).` });
      }
      const text = String(node["text"] ?? "");
      for (const w of forbidden) if (text.toLowerCase().includes(w)) issues.push({ code: "BR004", severity: "error", node: id, message: `Forbidden word "${w}" in text of "${id}".`, fix: `Reword "${id}" to remove "${w}".` });
    }
  }
  if (kit.logoNodeId && !hasLogo) issues.push({ code: "BR003", severity: "error", message: `Brand logo node "${kit.logoNodeId}" is missing from the scene.`, fix: `Add the logo node with id "${kit.logoNodeId}" (see series assets).` });
  for (const d of scene.dialogue) {
    for (const w of forbidden) {
      if ((d.text ?? "").toLowerCase().includes(w)) issues.push({ code: "BR004", severity: "error", node: d.id, message: `Forbidden word "${w}" in dialogue line "${d.text?.slice(0, 40)}…".`, fix: `Reword or remove the line containing "${w}".` });
    }
  }
  void H;
  return issues;
}

export interface SeriesCharacter { id: string; fingerprint: string; palette: string[] }
export interface SeriesBible {
  id: string;
  title: string;
  characters: SeriesCharacter[];
  settings: string[];
  runningGags: string[];
  catchphrases: string[];
}
export interface ContinuityRegistry { usedAssets: Set<string>; episodes: number; seenCatchphrases: Set<string> }
export function createRegistry(): ContinuityRegistry {
  return { usedAssets: new Set(), episodes: 0, seenCatchphrases: new Set() };
}
export interface SeriesIssue { code: string; severity: "error" | "warning"; message: string; fix: string; node?: string }
/** Register an episode scene against the bible; returns continuity issues. */
export function registerEpisode(scene: SceneDocument, bible: SeriesBible, registry: ContinuityRegistry): SeriesIssue[] {
  const issues: SeriesIssue[] = [];
  const bibleById = new Map(bible.characters.map((c) => [c.id, c]));
  for (const { id, type, node } of walkNodes(scene)) {
    if (type !== "character") continue;
    const entry = bibleById.get(id);
    if (!entry) continue;
    const colors = ((node["character"] as { colors?: Record<string, string> })?.colors ?? {});
    for (const [key, hex] of Object.entries(colors)) {
      if (entry.palette.length && !entry.palette.map(normColor).includes(normColor(hex))) {
        issues.push({ code: "SERIES_CHARACTER_DRIFT", severity: "warning", node: id, message: `Character "${id}" color ${key}=${hex} drifts from series palette.`, fix: `Restore "${id}" ${key} to a bible palette color, or update the series bible deliberately.` });
      }
    }
  }
  // Track asset reuse (content-addressed ids) across episodes.
  for (const { id } of walkNodes(scene)) registry.usedAssets.add(id);
  for (const line of scene.dialogue) {
    for (const cp of bible.catchphrases) {
      if ((line.text ?? "").toLowerCase().includes(cp.toLowerCase())) registry.seenCatchphrases.add(cp);
    }
  }
  registry.episodes++;
  return issues;
}
export function unusedCatchphrases(bible: SeriesBible, registry: ContinuityRegistry): string[] {
  return bible.catchphrases.filter((c) => !registry.seenCatchphrases.has(c));
}
