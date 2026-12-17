/**
 * Motion-library retrieval: ranks registry verbs by tag match, energy fit,
 * duration fit, rig compatibility and style fit (spec formula:
 * score = w1*tag + w2*energy + w3*duration + w4*rig + w5*style).
 */
import { VERB_REGISTRY, type VerbCategory } from "./registry.js";

export interface LibraryEntry {
  id: string;
  verb: string;
  category: VerbCategory;
  tags: string[];
  energy: number;
  duration: number;
  rigKinds: string[];
}
export function buildLibrary(): LibraryEntry[] {
  return VERB_REGISTRY.map((v) => ({
    id: v.verb,
    verb: v.verb,
    category: v.category,
    tags: [v.category, ...(v.styles ?? []), v.generator.split(":")[0]!],
    energy: v.energy,
    duration: v.defaultDuration,
    rigKinds: ["humanoid", "stickman", "blob"],
  }));
}
export interface RetrieveQuery { tags?: string[]; energy?: number; maxDuration?: number; rigKind?: string; style?: string }
export interface RetrieveWeights { tag: number; energy: number; duration: number; rig: number; style: number }
export const DEFAULT_WEIGHTS: RetrieveWeights = { tag: 0.4, energy: 0.2, duration: 0.2, rig: 0.1, style: 0.1 };
export interface RankedEntry { entry: LibraryEntry; score: number; breakdown: Record<string, number> }

export function retrieve(query: RetrieveQuery, opts: { weights?: RetrieveWeights; limit?: number } = {}): RankedEntry[] {
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  const wantTags = (query.tags ?? []).map((t) => t.toLowerCase());
  const ranked = buildLibrary().map((entry) => {
    const tagScore = wantTags.length ? wantTags.filter((t) => entry.tags.includes(t)).length / wantTags.length : 0.5;
    const energyScore = query.energy !== undefined ? Math.max(0, 1 - Math.abs(entry.energy - query.energy)) : 0.5;
    const durationScore = query.maxDuration !== undefined
      ? (entry.duration <= query.maxDuration ? 1 - (entry.duration / Math.max(0.1, query.maxDuration)) * 0.3 : Math.max(0, 1 - (entry.duration - query.maxDuration) / Math.max(0.1, query.maxDuration)))
      : 0.5;
    const rigScore = query.rigKind ? (entry.rigKinds.includes(query.rigKind) ? 1 : 0) : 0.5;
    const styleScore = query.style ? (entry.tags.includes(query.style.toLowerCase()) ? 1 : 0) : 0.5;
    const breakdown = { tag: tagScore, energy: energyScore, duration: durationScore, rig: rigScore, style: styleScore };
    const score = w.tag * tagScore + w.energy * energyScore + w.duration * durationScore + w.rig * rigScore + w.style * styleScore;
    return { entry, score, breakdown };
  });
  ranked.sort((a, b) => b.score - a.score || a.entry.verb.localeCompare(b.entry.verb));
  return ranked.slice(0, opts.limit ?? 10);
}
