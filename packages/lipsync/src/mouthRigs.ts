import { scalarTrack, discreteTrack, type Track } from "@animatic/core";
import type { VisemeSegment } from "./coarticulation.js";
import { getVisemeSet, type VisemeSetDef } from "./visemes.js";

export type MouthRigKind = "human" | "animal" | "blob" | "robot" | "puppet";
export const MOUTH_RIG_KINDS: MouthRigKind[] = ["human", "animal", "blob", "robot", "puppet"];
/**
 * Non-human/stylised mouth channel mappers. Input is the standard viseme
 * segment timeline (+ continuous jaw when available); output uses rig-specific
 * channels the renderer/art packs interpret:
 *  animal: beakOpen (snappy), muzzleFlap
 *  blob:   mouthStretch / mouthWidth (single-shape stretch)
 *  robot:  ledLevel + eq1..eq4 equalizer bars
 *  puppet: jawFlap (discrete open/closed)
 */
export function mouthRigTracks(charId: string, segments: VisemeSegment[], kind: MouthRigKind, opts: { fps?: number; duration?: number; jaw?: { times: number[]; jaw: number[] } } = {}): Track[] {
  const fps = opts.fps ?? 30;
  const duration = opts.duration ?? (segments.length ? segments[segments.length - 1]!.end : 0);
  const set = getVisemeSet("vis9");
  const artOf = (v: string) => set.art[v] ?? set.art["REST"]!;
  const jawAt = (t: number): number => {
    if (!opts.jaw?.times.length) {
      const seg = segments.find((s) => t >= s.start && t < s.end);
      return seg ? artOf(seg.viseme).jawOpen : 0;
    }
    let best = 0, bd = Infinity;
    opts.jaw.times.forEach((tt, i) => { const d = Math.abs(tt - t); if (d < bd) { bd = d; best = opts.jaw!.jaw[i]!; } });
    return best;
  };
  const visAt = (t: number): string => segments.find((s) => t >= s.start && t < s.end)?.viseme ?? "REST";
  const tracks: Track[] = [];
  if (kind === "human") return tracks; // standard mouth/jaw tracks come from coarticulation
  const n = Math.max(1, Math.round(duration * fps));
  const sampled = (fn: (t: number) => number) => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * duration; return { t, v: fn(t) }; });
  if (kind === "animal") {
    tracks.push(scalarTrack(`${charId}.beakOpen`, sampled((t) => jawAt(t))) as unknown as Track);
    tracks.push(scalarTrack(`${charId}.muzzleFlap`, sampled((t) => {
      const v = visAt(t);
      return v === "MBP" || v === "REST" ? 0 : 0.5 + jawAt(t) * 0.5;
    })) as unknown as Track);
  } else if (kind === "blob") {
    tracks.push(scalarTrack(`${charId}.mouthStretch`, sampled((t) => Math.min(1.6, 0.4 + jawAt(t) * 1.3))) as unknown as Track);
    tracks.push(scalarTrack(`${charId}.mouthWidth`, sampled((t) => artOf(visAt(t)).lipWidth)) as unknown as Track);
  } else if (kind === "robot") {
    tracks.push(scalarTrack(`${charId}.ledLevel`, sampled((t) => jawAt(t))) as unknown as Track);
    for (let bar = 0; bar < 4; bar++) {
      tracks.push(scalarTrack(`${charId}.eq${bar + 1}`, sampled((t) => {
        const energy = jawAt(t);
        return Math.max(0, Math.min(1, energy * (0.55 + 0.45 * Math.sin(t * (6 + bar * 2.3) + bar * 1.7))));
      })) as unknown as Track);
    }
  } else if (kind === "puppet") {
    const keys: Array<{ t: number; v: boolean }> = [{ t: 0, v: false }];
    let last = false;
    for (const s of segments) {
      const open = !(s.viseme === "REST" || s.viseme === "MBP");
      if (open !== last) { keys.push({ t: s.start, v: open }); last = open; }
    }
    tracks.push(discreteTrack(`${charId}.jawFlap`, keys) as unknown as Track);
  }
  return tracks;
}
export interface MouthArtSlot { name: string; width: number; height: number; roundness?: number }
export interface MouthAutoMapResult {
  mapping: Record<string, string>;
  unmapped: string[];
  suggestions: Record<string, string>;
}
/**
 * Auto-assign visemes to a character's mouth art slots by name heuristics +
 * shape-descriptor distance to canonical viseme art targets.
 */
export function autoMapMouthArt(slots: MouthArtSlot[], set: VisemeSetDef): MouthAutoMapResult {
  const mapping: Record<string, string> = {};
  const targets: Array<{ viseme: string; width: number; height: number }> = set.visemes.map((v) => {
    const a = set.art[v]!;
    return { viseme: v, width: 0.35 + a.lipWidth * 0.65, height: a.jawOpen };
  });
  const nameHints: Array<[RegExp, string]> = [
    [/closed|mbp|shut/i, "MBP"], [/rest|idle|neutral/i, "REST"],
    [/\bai\b|open|a_|_a/i, "AI"], [/\be\b|smile|grin/i, "E"], [/\bo\b|round/i, "O"],
    [/\bu\b|oo|pout/i, "U"], [/fv|teeth|f_|_f/i, "FV"], [/ell|l_|tongue/i, "L"],
  ];
  for (const slot of slots) {
    let assigned: string | null = null;
    for (const [re, vis] of nameHints) if (re.test(slot.name) && set.visemes.includes(vis)) { assigned = vis; break; }
    if (!assigned) {
      let bestD = Infinity;
      for (const t of targets) {
        const d = Math.hypot(slot.width - t.width, slot.height - t.height);
        if (d < bestD) { bestD = d; assigned = t.viseme; }
      }
      if (bestD > 0.85) assigned = null; // too far from every canonical shape: report unmapped
    }
    if (assigned) mapping[assigned] = slot.name;
  }
  const unmapped = set.visemes.filter((v) => !(v in mapping));
  const suggestions: Record<string, string> = {};
  for (const v of unmapped) {
    const art = set.art[v]!;
    const targetW = 0.35 + art.lipWidth * 0.65;
    suggestions[v] = `merge into ${Object.entries(set.art).filter(([ov]) => !unmapped.includes(ov)).sort((a, b) => Math.hypot(a[1].jawOpen - art.jawOpen, a[1].lipWidth - art.lipWidth) - Math.hypot(b[1].jawOpen - art.jawOpen, b[1].lipWidth - art.lipWidth))[0]?.[0] ?? "REST"} (nearest covered shape: width≈${targetW.toFixed(2)}, height≈${art.jawOpen.toFixed(2)})`;
  }
  return { mapping, unmapped, suggestions };
}
