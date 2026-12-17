/**
 * Acting critic: text-computable quality metrics over a scene —
 * silhouette distinctness, emotion clarity, staging, eyeline, spacing,
 * arc quality, overlap phase, repetition — plus a transactional repair
 * that re-emits emotion/gaze tracks and re-scores. All metrics derive from
 * tracks + sampled frames (pure functions of the scene JSON).
 */
import { renderFrame, sampleChannels, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { emotionTracks, gazeTracks } from "@animatic/motion";
import { EMOTIONS16, AU3, type AuMap3 } from "./face3.js";

export interface ActingSpec {
  characterId: string;
  emotion?: string;
  gazeTarget?: { x: number; y: number };
  actionBeats?: boolean;
  times?: number[];
}
export interface ActingIssue { code: string; severity: "error" | "warning" | "info"; message: string; fix: string }
export interface ActingReport {
  score: number;
  metrics: { silhouette: number; emotionClarity: number; staging: number; eyeline: number; spacing: number; arcs: number; overlap: number; repetition: number };
  issues: ActingIssue[];
  keyTimes: number[];
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

function cloneScene(scene: SceneDocument): SceneDocument { return JSON.parse(JSON.stringify(scene)) as SceneDocument; }
function findCharacterDef(scene: SceneDocument, charId: string): SceneDocument["nodes"][number] | undefined {
  const walk = (nodes: SceneDocument["nodes"]): SceneDocument["nodes"][number] | undefined => {
    for (const n of nodes) {
      if (n.type === "character" && n.id === charId) return n;
      if (n.type === "group") { const f = walk(n.children); if (f) return f; }
    }
    return undefined;
  };
  return walk(scene.nodes);
}
function characterBones(scene: SceneDocument, charId: string): Record<string, string> {
  const node = findCharacterDef(scene, charId) as unknown as { character?: { roles?: Record<string, string> } } | undefined;
  return node?.character?.roles ?? {};
}
function keyTimesOf(scene: SceneDocument, spec: ActingSpec): number[] {
  if (spec.times?.length) return [...spec.times].sort((a, b) => a - b).slice(0, 8);
  const times = scene.dialogue.filter((d) => d.character === spec.characterId).map((d) => d.start + 0.3);
  times.push(0.2, scene.duration * 0.5);
  return [...new Set(times.map((t) => Math.round(t * 100) / 100))].filter((t) => t >= 0 && t <= scene.duration).sort((a, b) => a - b).slice(0, 8);
}
function soloScene(scene: SceneDocument, charId: string): SceneDocument {
  const clone = cloneScene(scene);
  const keep = (nodes: SceneDocument["nodes"]): SceneDocument["nodes"] => {
    const out: SceneDocument["nodes"] = [];
    for (const n of nodes) {
      if (n.type === "camera") out.push(n);
      else if (n.type === "character" && n.id === charId) out.push(n);
      else if (n.type === "group") { const kids = keep(n.children); if (kids.length) out.push({ ...n, children: kids }); }
    }
    return out;
  };
  clone.nodes = keep(clone.nodes);
  return clone;
}
function frameCharacter(scene: SceneDocument, t: number, charId: string): { bbox?: { x: number; y: number; w: number; h: number }; bones?: Record<string, { origin: { x: number; y: number } }> } | undefined {
  const frame = renderFrame(scene, t) as unknown as { nodes: Array<Record<string, unknown>> };
  const find = (nodes: Array<Record<string, unknown>>): Record<string, unknown> | undefined => {
    for (const n of nodes) {
      if (n["id"] === charId && n["type"] === "character") return n;
      const kids = n["children"] as Array<Record<string, unknown>> | undefined;
      if (kids) { const f = find(kids); if (f) return f; }
    }
    return undefined;
  };
  const node = find(frame.nodes);
  if (!node) return undefined;
  const character = node["character"] as { bones?: Record<string, { origin: { x: number; y: number } }> } | undefined;
  return { bbox: node["bbox"] as { x: number; y: number; w: number; h: number } | undefined, bones: character?.bones };
}
function sampledChannel(scene: SceneDocument, t: number, target: string): number {
  const v = sampleChannels(scene, t).get(target);
  return typeof v === "number" ? v : 0;
}
function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 4) return 0;
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { const ax = xs[i]! - mx, ay = ys[i]! - my; num += ax * ay; dx += ax * ax; dy += ay * ay; }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

export function scoreActing(scene: SceneDocument, spec: ActingSpec, opts: { width?: number; height?: number } = {}): ActingReport {
  const W = opts.width ?? scene.settings.width;
  const H = opts.height ?? scene.settings.height;
  const times = keyTimesOf(scene, spec);
  const issues: ActingIssue[] = [];
  // --- silhouette distinctness (adjacent key poses, alpha IoU) ---
  let silhouette = 75;
  if (spec.actionBeats && times.length > 1) {
    const solo = soloScene(scene, spec.characterId);
    const masks: Uint8Array[] = times.map((t) => {
      const raw = canvasToRaw(renderFrameToCanvas(renderFrame(solo, t), { width: 320, height: 180, transparentBg: true }));
      const m = new Uint8Array(320 * 180);
      for (let i = 0; i < 320 * 180; i++) if ((raw[i * 4 + 3] ?? 0) > 8) m[i] = 1;
      return m;
    });
    // Mean adjacent IoU: full-body silhouettes share the torso, so a single
    // worst pair saturates; mean distinctness over the beat set is the
    // discriminating signal (static scene = 1.0, expressive action < 0.9).
    let iouSum = 0;
    for (let i = 1; i < masks.length; i++) {
      let inter = 0, union = 0;
      for (let px = 0; px < masks[i]!.length; px++) { if (masks[i]![px] && masks[i - 1]![px]) inter++; if (masks[i]![px] || masks[i - 1]![px]) union++; }
      iouSum += union ? inter / union : 0;
    }
    const meanIou = masks.length > 1 ? iouSum / (masks.length - 1) : 1;
    silhouette = clamp100(((1 - meanIou) / 0.3) * 100);
    if (meanIou > 0.92) issues.push({ code: "AC001", severity: "warning", message: `Key poses barely change (mean silhouette IoU ${meanIou.toFixed(2)}).`, fix: "Make action beats visibly distinct poses (change body/arm configuration between beats)." });
  }
  // --- emotion clarity ---
  let emotionClarity = 80;
  if (spec.emotion) {
    const target = EMOTIONS16[spec.emotion.toLowerCase()]?.au ?? {};
    let distSum = 0;
    for (const t of times) {
      let d2 = 0;
      for (const au of AU3) {
        const want = target[au] ?? 0;
        const got = sampledChannel(scene, t, `${spec.characterId}.${au}`);
        d2 += (got - want) * (got - want);
      }
      distSum += Math.sqrt(d2 / AU3.length);
    }
    const dist = distSum / Math.max(1, times.length);
    emotionClarity = clamp100((1 - dist * 1.6) * 100);
    if (emotionClarity < 60) issues.push({ code: "AC002", severity: "warning", message: `Emotion "${spec.emotion}" reads weakly (clarity ${Math.round(emotionClarity)}).`, fix: `Apply emotionTracks("${spec.characterId}", "${spec.emotion}") at the key beats or repairActing().` });
  }
  // --- staging: bbox share + rank ---
  let staging = 70;
  {
    const shares = times.map((t) => {
      const f = renderFrame(scene, t) as unknown as { nodes: Array<Record<string, unknown>> };
      const chars: Array<{ id: string; area: number }> = [];
      const collect = (nodes: Array<Record<string, unknown>>) => {
        for (const n of nodes) {
          if (n["type"] === "character") {
            const bb = n["bbox"] as { w: number; h: number } | undefined;
            chars.push({ id: String(n["id"]), area: bb ? bb.w * bb.h : 0 });
          }
          const kids = n["children"] as Array<Record<string, unknown>> | undefined;
          if (kids) collect(kids);
        }
      };
      collect(f.nodes);
      chars.sort((a, b) => b.area - a.area);
      const mine = chars.find((c) => c.id === spec.characterId);
      const rank = chars.findIndex((c) => c.id === spec.characterId);
      return { share: mine ? mine.area / (W * H) : 0, rank };
    });
    const avgShare = shares.reduce((s, x) => s + x.share, 0) / Math.max(1, shares.length);
    const avgRank = shares.reduce((s, x) => s + (x.rank < 0 ? 9 : x.rank), 0) / Math.max(1, shares.length);
    staging = avgRank <= 1 ? clamp100(55 + avgShare * 450) : clamp100(avgShare * 600);
    if (avgRank > 1) issues.push({ code: "AC003", severity: "warning", message: `Speaker is not among the two most prominent figures (avg rank ${(avgRank + 1).toFixed(1)}).`, fix: "Move camera closer to the speaker at dialogue beats (set_camera / camera tracks) or enlarge staging share." });
    void frameCharacter;
  }
  // --- eyeline ---
  let eyeline = 80;
  if (spec.gazeTarget) {
    let bad = 0;
    let n = 0;
    for (let i = 0; i <= 10; i++) {
      const t = (scene.duration * i) / 10;
      const f = frameCharacter(scene, t, spec.characterId);
      const bb = f?.bbox;
      if (!bb) continue;
      const hx = bb.x + bb.w / 2, hy = bb.y + bb.h * 0.22;
      const ex = Math.max(-1, Math.min(1, (spec.gazeTarget.x - hx) / 240));
      const ey = Math.max(-1, Math.min(1, (spec.gazeTarget.y - hy) / 240));
      const gx = sampledChannel(scene, t, `${spec.characterId}.gazeX`);
      const gy = sampledChannel(scene, t, `${spec.characterId}.gazeY`);
      n++;
      if (Math.abs(gx - ex) + Math.abs(gy - ey) > 0.9) bad++;
    }
    eyeline = n ? clamp100((1 - bad / n) * 100) : 80;
    if (eyeline < 60) issues.push({ code: "AC004", severity: "warning", message: "Gaze misses its target for extended stretches.", fix: `Add gazeTracks("${spec.characterId}", ...) aimed at the target during dialogue beats.` });
  }
  // --- spacing: uniform-velocity runs on root.x ---
  let spacing = 85;
  {
    const tr = scene.tracks.find((x) => x.target === `${spec.characterId}.root.x`);
    if (tr) {
      const keys = tr.keys as Array<{ t: number; v: number }>;
      let uniformTime = 0;
      let runStart = 0;
      for (let i = 2; i < keys.length; i++) {
        const v1 = (keys[i - 1]!.v - keys[i - 2]!.v) / Math.max(1e-6, keys[i - 1]!.t - keys[i - 2]!.t);
        const v2 = (keys[i]!.v - keys[i - 1]!.v) / Math.max(1e-6, keys[i]!.t - keys[i - 1]!.t);
        const uniform = Math.abs(v1) > 1 && Math.abs(v2 - v1) <= Math.max(1, Math.abs(v1) * 0.06);
        if (!uniform) {
          if (keys[i - 1]!.t - runStart > 0.4) uniformTime += keys[i - 1]!.t - runStart;
          runStart = keys[i - 1]!.t;
        }
      }
      const total = Math.max(0.1, keys[keys.length - 1]!.t - (keys[0]?.t ?? 0));
      spacing = clamp100((1 - uniformTime / total) * 100);
      if (spacing < 60) issues.push({ code: "AC005", severity: "info", message: "Long uniform-velocity root runs (mechanical timing).", fix: "Ease locomotion with distance profiles / anticipation instead of linear root keys." });
    }
  }
  // --- arcs: hand-path kinks ---
  let arcs = 90;
  {
    const roles = characterBones(scene, spec.characterId);
    const handName = roles["hand_R"] ?? "hand_R";
    const pts = Array.from({ length: 13 }, (_, i) => {
      const t = (scene.duration * i) / 12;
      return frameCharacter(scene, t, spec.characterId)?.bones?.[handName]?.origin;
    }).filter((p) => p !== undefined) as Array<{ x: number; y: number }>;
    let kinks = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const ax = pts[i]!.x - pts[i - 1]!.x, ay = pts[i]!.y - pts[i - 1]!.y;
      const bx = pts[i + 1]!.x - pts[i]!.x, by = pts[i + 1]!.y - pts[i]!.y;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 3 || lb < 3) continue;
      const cos = (ax * bx + ay * by) / (la * lb);
      if (cos < -0.7) kinks++;
    }
    arcs = clamp100(100 - kinks * 18);
    if (kinks > 0) issues.push({ code: "AC006", severity: "info", message: `${kinks} sharp hand-path kink(s) without impact.`, fix: "Smooth extremity arcs (applyPrinciples follow-through / arc pass) keeping contacts." });
  }
  // --- overlap: torso/head phase lock ---
  let overlap = 92;
  {
    const roles = characterBones(scene, spec.characterId);
    const torsoName = roles["torso"] ?? "torso";
    const headName = roles["head"] ?? "head";
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = (scene.duration * i) / 30;
      xs.push(sampledChannel(scene, t, `${spec.characterId}.${torsoName}.rot`));
      ys.push(sampledChannel(scene, t, `${spec.characterId}.${headName}.rot`));
    }
    const headStd = Math.sqrt(ys.reduce((s, v) => s + v * v, 0) / Math.max(1, ys.length) - (ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length)) ** 2);
    if (Math.abs(pearson(xs, ys)) > 0.97 && headStd > 0.03) {
      overlap = 55;
      issues.push({ code: "AC007", severity: "info", message: "Head is phase-locked to torso (rigid overlap).", fix: "Delay head response (follow-through offset ~80-150ms) via layered track offsets." });
    }
  }
  // --- repetition: repeated 0.5s jaw windows ---
  let repetition = 92;
  {
    const vals: number[] = [];
    const steps = Math.max(4, Math.round(scene.duration * 10));
    for (let i = 0; i < steps; i++) vals.push(Math.round(sampledChannel(scene, (scene.duration * i) / steps, `${spec.characterId}.jaw`) * 20));
    const seen = new Map<string, number>();
    let repeats = 0;
    for (let i = 0; i + 5 <= vals.length; i++) {
      const key = vals.slice(i, i + 5).join(",");
      const c = (seen.get(key) ?? 0) + 1;
      seen.set(key, c);
      if (c === 3) repeats++;
    }
    if (repeats > 0) {
      repetition = clamp100(92 - repeats * 14);
      issues.push({ code: "AC008", severity: "info", message: `${repeats} repeated jaw-motion window(s).`, fix: "Vary gesture timing/emphasis so mouth/brow patterns do not loop identically." });
    }
  }
  const metrics = { silhouette, emotionClarity, staging, eyeline, spacing, arcs, overlap, repetition };
  const score = clamp100(
    0.2 * silhouette + 0.25 * emotionClarity + 0.15 * staging + 0.15 * eyeline +
    0.1 * spacing + 0.05 * arcs + 0.05 * overlap + 0.05 * repetition,
  );
  return { score, metrics, issues, keyTimes: times };
}

export interface ActingRepairResult { scene: SceneDocument; fixes: string[]; before: ActingReport; after: ActingReport }
/** Transactional repair: append stronger emotion + corrected gaze tracks, re-score. */
export function repairActing(scene: SceneDocument, spec: ActingSpec): ActingRepairResult {
  const before = scoreActing(scene, spec);
  const repaired = cloneScene(scene);
  const fixes: string[] = [];
  if (spec.emotion) {
    // Per-key-time emotion windows so sampled keyframes sit near full target.
    for (const t of before.keyTimes) {
      repaired.tracks.push(...emotionTracks(spec.characterId, spec.emotion as never, { at: Math.max(0, t - 0.4), duration: 1.2, intensity: 1.15 }));
    }
    fixes.push(`re-emitted emotion "${spec.emotion}" tracks at ${before.keyTimes.length} key beats (intensity 1.15)`);
  }
  if (spec.gazeTarget) {
    const f = frameCharacter(repaired, 0, spec.characterId);
    const bb = f?.bbox;
    const hx = bb ? bb.x + bb.w / 2 : repaired.settings.width / 2;
    const hy = bb ? bb.y + bb.h * 0.22 : repaired.settings.height / 2;
    const ex = Math.max(-1, Math.min(1, (spec.gazeTarget.x - hx) / 240));
    const ey = Math.max(-1, Math.min(1, (spec.gazeTarget.y - hy) / 240));
    const end = Math.max(0.1, repaired.duration);
    repaired.tracks.push(...gazeTracks(spec.characterId, [
      { t: 0, x: ex, y: ey },
      { t: end, x: ex, y: ey },
    ], { duration: end }));
    fixes.push(`gaze locked to target (${spec.gazeTarget.x}, ${spec.gazeTarget.y}) via normalized (${ex.toFixed(2)}, ${ey.toFixed(2)})`);
  }
  const after = scoreActing(repaired, spec);
  return { scene: repaired, fixes, before, after };
}
export type { AuMap3 };
