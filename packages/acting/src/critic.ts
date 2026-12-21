/**
 * Acting critic (v2, 16 metrics): text-computable quality over a scene —
 * silhouette distinctness, emotion clarity, staging, eyeline, spacing,
 * arc quality, overlap phase, repetition, blink naturalness, breath life,
 * gaze life, AU coverage, gesture coverage, expression dynamics, head life
 * and mouth activity — plus a transactional repair that re-emits emotion
 * (16-emotion aware), gaze and optional micro-performance tracks and
 * re-scores. All metrics derive from tracks + sampled frames (pure
 * functions of the scene JSON).
 */
import { renderFrame, sampleChannels, type SceneDocument } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { gazeTracks } from "@animatic/motion";
import { EMOTIONS16, AU3, emotionTracks3, type AuMap3 } from "./face3.js";
import { dialoguePauses, microPerformanceTracks } from "./micro.js";

export interface ActingSpec {
  characterId: string;
  emotion?: string;
  gazeTarget?: { x: number; y: number };
  actionBeats?: boolean;
  times?: number[];
  /** Append seeded micro-performance tracks during repair (blink/breath/gaze/head life). */
  microPerformance?: boolean;
  microIntensity?: number;
  seed?: number | string;
}
export interface ActingIssue { code: string; severity: "error" | "warning" | "info"; message: string; fix: string }
export interface ActingMetrics {
  silhouette: number; emotionClarity: number; staging: number; eyeline: number;
  spacing: number; arcs: number; overlap: number; repetition: number;
  blinkNaturalness: number; breathLife: number; gazeLife: number; auCoverage: number;
  gestureCoverage: number; expressionDynamics: number; headLife: number; mouthLife: number;
}
export interface ActingReport {
  score: number;
  metrics: ActingMetrics;
  issues: ActingIssue[];
  keyTimes: number[];
}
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

function stdOf(vals: number[]): number {
  if (vals.length < 2) return 0;
  const m = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(Math.max(0, vals.reduce((s, v) => s + (v - m) * (v - m), 0) / vals.length));
}
function medianOf(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
/** Log-scale closeness to an ideal magnitude: 100 at ideal, decaying by |log ratio|. */
function logCloseness(value: number, ideal: number, perLog = 30, maxPenalty = 60): number {
  if (!(value > 0) || !(ideal > 0)) return 35;
  return clamp100(100 - Math.min(maxPenalty, Math.abs(Math.log(value / ideal)) * perLog));
}
function seriesAt(scene: SceneDocument, targets: string[], times: number[]): number[][] {
  const maps = times.map((t) => sampleChannels(scene, t));
  return targets.map((target) => maps.map((map) => { const v = map.get(target); return typeof v === "number" ? v : 0; }));
}
function hasTrack(scene: SceneDocument, target: string): boolean {
  return scene.tracks.some((t) => t.target === target);
}
/** Normalized gaze (-1..1) that aims the character's head centre at a world target (shared by repair + tools). */
export function gazeNormAt(scene: SceneDocument, charId: string, t: number, target: { x: number; y: number }): { x: number; y: number } {
  const bb = frameCharacter(scene, t, charId)?.bbox;
  const hx = bb ? bb.x + bb.w / 2 : scene.settings.width / 2;
  const hy = bb ? bb.y + bb.h * 0.22 : scene.settings.height / 2;
  return {
    x: Math.max(-1, Math.min(1, (target.x - hx) / 240)),
    y: Math.max(-1, Math.min(1, (target.y - hy) / 240)),
  };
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
  // --- v2 life metrics: blink / breath / gaze / AU / gesture / expression / head / mouth ---
  const dur = Math.max(0.1, scene.duration || 0);
  const roles = characterBones(scene, spec.characterId);
  const boneOf = (key: string, fallback?: string): string =>
    roles[key] ?? (fallback ? (roles[fallback] ?? key) : key);
  const MICRO_FIX = "add_micro_performance";
  // blinkNaturalness: lognormal inter-blink intervals (median ~3.2s, moderate CV)
  let blinkNaturalness = 80;
  {
    if (!hasTrack(scene, `${spec.characterId}.blink`)) {
      blinkNaturalness = 45;
      issues.push({ code: "AC009", severity: "warning", message: "No blink channel: the face reads frozen.", fix: `${MICRO_FIX} (or idleLife) adds lognormal blink tracks.` });
    } else {
      const steps = Math.max(16, Math.round(dur * 10));
      const ts = Array.from({ length: steps + 1 }, (_, i) => (dur * i) / steps);
      const vals = seriesAt(scene, [`${spec.characterId}.blink`], ts)[0]!;
      const peaks: number[] = [];
      for (let i = 1; i < vals.length; i++) if (vals[i - 1]! < 0.5 && vals[i]! >= 0.5) peaks.push(ts[i]!);
      if (!peaks.length) blinkNaturalness = 50;
      else if (peaks.length < 2) blinkNaturalness = 78;
      else {
        const intervals = peaks.slice(1).map((t, i) => t - peaks[i]!);
        let s = clamp100(100 - Math.min(55, Math.abs(Math.log(medianOf(intervals) / 3.2)) * 38));
        if (intervals.length >= 3) {
          const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
          const cv = mean > 0 ? stdOf(intervals) / mean : 0;
          if (cv < 0.08 || cv > 1.1) s = clamp100(s - 12);
        }
        blinkNaturalness = s;
        if (s < 60) issues.push({ code: "AC009", severity: "info", message: `Blink rhythm is off (median interval ${medianOf(intervals).toFixed(1)}s, natural ~3.2s).`, fix: `${MICRO_FIX} uses the lognormal blink model (median 3.2s).` });
      }
    }
  }
  // breathLife: small-amplitude torso sway (breathing) without frozen/wild torso
  let breathLife = 80;
  {
    const torso = boneOf("torso", "spine") === "torso" && roles["chest"] ? roles["chest"]! : boneOf("torso", "spine");
    const target = `${spec.characterId}.${torso}.rot`;
    if (!hasTrack(scene, target)) {
      breathLife = 45;
      issues.push({ code: "AC010", severity: "info", message: "No torso micro-motion: no breath/silhouette life in held poses.", fix: `${MICRO_FIX} layers additive breath sway on the torso.` });
    } else {
      const ts = Array.from({ length: 25 }, (_, i) => (dur * i) / 24);
      const sd = stdOf(seriesAt(scene, [target], ts)[0]!);
      breathLife = logCloseness(sd, 0.02, 30, 60);
      if (breathLife < 60) issues.push({ code: "AC010", severity: "info", message: `Torso motion amplitude is ${sd < 0.001 ? "flat (frozen)" : "unbounded for held poses"} (breath std ~0.02 rad).`, fix: "Layer a small breath sine (~1.1deg, 0.22Hz) additively via add_micro_performance." });
    }
  }
  // gazeLife: gaze path length over the scene (locked dialogue gaze is exempt when eyeline is good)
  let gazeLife = 80;
  {
    if (!hasTrack(scene, `${spec.characterId}.gazeX`) && !hasTrack(scene, `${spec.characterId}.gazeY`)) {
      gazeLife = 45;
      issues.push({ code: "AC011", severity: "warning", message: "No gaze tracks: eyes are pinned to neutral.", fix: "Add gazeTracks toward partners/targets, or add_micro_performance drift for idle scenes." });
    } else {
      const ts = Array.from({ length: 25 }, (_, i) => (dur * i) / 24);
      const [gx, gy] = seriesAt(scene, [`${spec.characterId}.gazeX`, `${spec.characterId}.gazeY`], ts);
      let path = 0;
      for (let i = 1; i < ts.length; i++) path += Math.abs(gx![i]! - gx![i - 1]!) + Math.abs(gy![i]! - gy![i - 1]!);
      gazeLife = clamp100(28 + 72 * (1 - Math.exp(-path / 0.9)));
      if (spec.gazeTarget && eyeline >= 75) gazeLife = Math.max(gazeLife, 75);
      if (gazeLife < 60) issues.push({ code: "AC011", severity: "info", message: "Gaze is static for the whole scene (no saccades/drift).", fix: "Between locked dialogue looks, add short drift saccades (add_micro_performance) so the eyes stay alive." });
    }
  }
  // auCoverage + expressionDynamics share sampled AU vectors
  let auCoverage = 80;
  let expressionDynamics = 80;
  {
    const sampleTimes = [...new Set([...times, ...Array.from({ length: 13 }, (_, i) => (dur * i) / 12)])]
      .filter((t) => t >= 0 && t <= dur).sort((a, b) => a - b);
    const vecs: number[][] = sampleTimes.map((t) => {
      const map = sampleChannels(scene, t);
      return AU3.map((au) => { const v = map.get(`${spec.characterId}.${au}`); return typeof v === "number" ? v : 0; });
    });
    let expressive = 0, animated = 0;
    AU3.forEach((_, ci) => {
      const col = vecs.map((v) => v[ci]!);
      const range = Math.max(...col) - Math.min(...col);
      if (Math.max(...col.map(Math.abs)) > 0.05) animated++;
      if (range > 0.08) expressive++;
    });
    if (!animated) {
      auCoverage = 25;
      issues.push({ code: "AC012", severity: "warning", message: "No action-unit animation: the face never changes.", fix: `Apply emotion tracks (add_dialogue emotion / set_emotion) or ${MICRO_FIX} with an emotion hold.` });
    } else {
      auCoverage = clamp100(45 + expressive * 5);
      if (auCoverage < 60) issues.push({ code: "AC012", severity: "info", message: `Only ${expressive} AU channel(s) move expressively; the face reads flat.`, fix: "Use a full 16-emotion preset (EMOTIONS16) so brows/lids/cheeks/mouth move together." });
    }
    let deltaSum = 0;
    for (let i = 1; i < vecs.length; i++) {
      let d2 = 0;
      for (let ci = 0; ci < AU3.length; ci++) { const d = vecs[i]![ci]! - vecs[i - 1]![ci]!; d2 += d * d; }
      deltaSum += Math.sqrt(d2 / AU3.length);
    }
    const meanDelta = vecs.length > 1 ? deltaSum / (vecs.length - 1) : 0;
    expressionDynamics = meanDelta < 1e-6 ? 35 : logCloseness(meanDelta, 0.12, 32, 60);
    if (meanDelta < 1e-6) issues.push({ code: "AC014", severity: "info", message: "Facial expression is completely frozen across the scene.", fix: "Animate AU channels through beats (emotion transitions, micro-expressions, thought beats)." });
    else if (expressionDynamics < 55) issues.push({ code: "AC014", severity: "info", message: "Expression changes too abruptly (flickering face) or barely at all.", fix: "Ease AU transitions (~0.4-1.2s) and avoid per-frame AU key noise." });
  }
  // gestureCoverage: share of key gesture bones carrying a rotation track
  let gestureCoverage = 80;
  {
    const keys = ["head", "torso", "upperArm_L", "upperArm_R", "forearm_L", "forearm_R", "hand_L", "hand_R"];
    const names = [...new Set(keys.map((k) => (k === "torso" ? boneOf("torso", "spine") : boneOf(k))))];
    const present = names.filter((n) => hasTrack(scene, `${spec.characterId}.${n}.rot`)).length;
    gestureCoverage = clamp100(30 + 70 * (present / Math.max(1, names.length)));
    if (present <= 2) issues.push({ code: "AC013", severity: "warning", message: `Only ${present} gesture bone(s) are animated; body language is minimal.`, fix: "Animate head/torso/arms/hands (actions, beat gestures, or add_micro_performance settle)." });
  }
  // headLife: head rotation amplitude in a natural band, without jitter
  let headLife = 80;
  {
    const head = boneOf("head", "neck");
    const target = `${spec.characterId}.${head}.rot`;
    if (!hasTrack(scene, target)) {
      headLife = 42;
      issues.push({ code: "AC015", severity: "info", message: "Head is never rotated: no head life in performance.", fix: `${MICRO_FIX} adds lagged head sway; actions/nods add authored head motion.` });
    } else {
      const ts = Array.from({ length: 25 }, (_, i) => (dur * i) / 24);
      const vals = seriesAt(scene, [target], ts)[0]!;
      const sd = stdOf(vals);
      headLife = sd < 1e-4 ? 35 : logCloseness(sd, 0.07, 28, 55);
      let reversals = 0, diffs = 0;
      for (let i = 2; i < vals.length; i++) {
        const d1 = vals[i - 1]! - vals[i - 2]!, d2 = vals[i]! - vals[i - 1]!;
        if (Math.abs(d1) > 1e-4 && Math.abs(d2) > 1e-4) { diffs++; if (Math.sign(d1) !== Math.sign(d2)) reversals++; }
      }
      if (diffs >= 8 && reversals / diffs > 0.45) headLife = clamp100(headLife - 15);
      if (headLife < 55) issues.push({ code: "AC015", severity: "info", message: "Head motion is frozen or jittery.", fix: "Smooth head keys (sine/noise at ~0.3Hz) and delay head response after torso moves (follow-through)." });
    }
  }
  // mouthLife: jaw activity inside dialogue windows (or overall when silent)
  let mouthLife = 80;
  {
    const jawTarget = `${spec.characterId}.jaw`;
    const hasJaw = hasTrack(scene, jawTarget);
    const windows = scene.dialogue.filter((d) => d.character === spec.characterId)
      .map((d) => ({ s: d.start, e: d.end ?? d.start })).filter((w) => w.e > w.s);
    if (!hasJaw) {
      mouthLife = windows.length ? 35 : 50;
      if (windows.length) issues.push({ code: "AC016", severity: "warning", message: "Dialogue has no jaw/mouth animation channel.", fix: "Voice lines through add_dialogue (lip-sync emits jaw + viseme tracks) and check run_lipsync_qa." });
    } else {
      let ts: number[];
      if (windows.length) {
        ts = [];
        const per = Math.max(3, Math.floor(24 / windows.length));
        for (const w of windows) for (let i = 0; i < per; i++) ts.push(w.s + ((w.e - w.s) * i) / Math.max(1, per - 1));
      } else ts = Array.from({ length: 17 }, (_, i) => (dur * i) / 16);
      const sd = stdOf(seriesAt(scene, [jawTarget], ts)[0]!);
      mouthLife = sd < 1e-4 ? 30 : logCloseness(sd, 0.18, 30, 60);
      if (windows.length && mouthLife < 55) issues.push({ code: "AC016", severity: "info", message: "Jaw barely moves during dialogue (mumbled/ventriloquist read).", fix: "Re-align dialogue (add_dialogue / lipsync tools) so jaw opens on vowels and closes on bilabials." });
    }
  }
  const metrics: ActingMetrics = {
    silhouette, emotionClarity, staging, eyeline, spacing, arcs, overlap, repetition,
    blinkNaturalness, breathLife, gazeLife, auCoverage, gestureCoverage, expressionDynamics, headLife, mouthLife,
  };
  const score = clamp100(
    0.12 * silhouette + 0.18 * emotionClarity + 0.09 * staging + 0.11 * eyeline +
    0.06 * spacing + 0.04 * arcs + 0.04 * overlap + 0.04 * repetition +
    0.04 * blinkNaturalness + 0.04 * breathLife + 0.04 * gazeLife + 0.06 * auCoverage +
    0.05 * gestureCoverage + 0.03 * expressionDynamics + 0.03 * headLife + 0.03 * mouthLife,
  );
  return { score, metrics, issues, keyTimes: times };
}

export interface ActingRepairResult { scene: SceneDocument; fixes: string[]; before: ActingReport; after: ActingReport }
/** Transactional repair: append stronger emotion (16-emotion aware) + corrected gaze tracks and optional micro-performance, re-score. */
export function repairActing(scene: SceneDocument, spec: ActingSpec): ActingRepairResult {
  const before = scoreActing(scene, spec);
  const repaired = cloneScene(scene);
  const fixes: string[] = [];
  if (spec.microPerformance) {
    const roles = characterBones(repaired, spec.characterId);
    const dur = Math.max(0.1, repaired.duration || 0);
    const hasGaze = hasTrack(repaired, `${spec.characterId}.gazeX`);
    const micro = microPerformanceTracks(spec.characterId, roles, {
      at: 0,
      duration: dur,
      fps: repaired.settings.fps || 30,
      seed: spec.seed ?? repaired.seed ?? 1,
      intensity: spec.microIntensity ?? 1,
      // A locked repair gaze (below) or an existing authored gaze wins over drift.
      gazeMode: spec.gazeTarget || hasGaze ? "none" : "drift",
      pauses: dialoguePauses(repaired, spec.characterId, { from: 0, to: dur }),
    });
    repaired.tracks.push(...micro);
    fixes.push(`added micro-performance layer (${micro.length} tracks: blink/breath/gaze/head/arm settle${spec.gazeTarget || hasGaze ? ", gaze kept" : ", gaze drift"})`);
  }
  if (spec.emotion) {
    // Per-key-time emotion windows so sampled keyframes sit near full target.
    // emotionTracks3 covers all 16 emotions (the motion-layer helper only
    // knows the base 12 and throws on proud/mischievous/serious/calm).
    for (const t of before.keyTimes) {
      repaired.tracks.push(...emotionTracks3(spec.characterId, spec.emotion, { at: Math.max(0, t - 0.4), duration: 1.2, intensity: 1.15 }));
    }
    fixes.push(`re-emitted emotion "${spec.emotion}" tracks at ${before.keyTimes.length} key beats (intensity 1.15)`);
  }
  if (spec.gazeTarget) {
    const { x: ex, y: ey } = gazeNormAt(repaired, spec.characterId, 0, spec.gazeTarget);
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
