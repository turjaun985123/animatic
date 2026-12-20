/**
 * Studio Grade Score (SGS) — deterministic, explainable 0–100 quality score
 * per shot / film / character. Nine weighted subscores combine measurable
 * code metrics with an optional critic panel overlay; weights sum to 100.
 * Pure function of scene JSON + options (no wall clock, no randomness).
 */
import {
  renderFrame, sceneEnd, parseScene, type SceneDocument, type CharacterDef,
} from "@animatic/core";
import { lintScene, type QAIssue } from "./qa.js";

export const SGS_WEIGHTS = {
  characterAppealConsistency: 15,
  actingPerformance: 15,
  motionCraft: 15,
  visualFinish: 15,
  lipsyncVoice: 10,
  cinematographyEditing: 10,
  storyComedyPacing: 10,
  sound: 5,
  technical: 5,
} as const;
export type SgsDimension = keyof typeof SGS_WEIGHTS;
export const SGS_DIMENSIONS = Object.keys(SGS_WEIGHTS) as SgsDimension[];

export interface SgsSuggestion { dimension: SgsDimension; tool: string; input: Record<string, unknown>; reason: string }
export interface SgsSubscore {
  id: SgsDimension; label: string; weight: number;
  score: number | null; codeScore: number | null;
  source: "code" | "critic" | "blend" | "n/a";
  metrics: Record<string, number>;
  notes: string[];
}
export interface SgsCriticOverlay {
  source: string;
  scores: Partial<Record<SgsDimension, number>>;
}
export interface SgsOptions {
  critic?: SgsCriticOverlay;
  times?: number[];
  lint?: boolean;
}
export interface SgsReport {
  version: 1;
  generatedBy: "animatic-sgs-v1";
  overall: number;
  subscores: SgsSubscore[];
  breakdown: Record<SgsDimension, number | null>;
  certification: { filmEligible: boolean; heroReady: boolean; reasons: string[] };
  qa: { score: number; errors: number; warnings: number; infos: number; issueCodes: string[] };
  determinism: { checked: boolean; stable: boolean; sampleTimes: number[]; frameHash: string };
  critic: { source: string; applied: SgsDimension[] } | null;
  notes: string[];
  suggestions: SgsSuggestion[];
  frameRanges: Array<{ start: number; end: number; reason: string }>;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const clamp100 = (v: number) => Math.max(0, Math.min(100, v));
const frac = (num: number, den: number) => (den > 0 ? Math.max(0, Math.min(1, num / den)) : 0);

interface CharEntry { id: string; character: CharacterDef; x: number; y: number }
function collectCharacters(scene: SceneDocument): CharEntry[] {
  const out: CharEntry[] = [];
  const walk = (nodes: SceneDocument["nodes"]): void => {
    for (const n of nodes) {
      if (n.type === "character") out.push({ id: n.id, character: n.character, x: n.transform?.x ?? 0, y: n.transform?.y ?? 0 });
      else if (n.type === "group") walk(n.children);
    }
  };
  walk(scene.nodes);
  return out;
}
function trackSpan(tr: SceneDocument["tracks"][number]): { start: number; end: number } | null {
  const keys = tr.keys as Array<{ t: number }>;
  if (!keys.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const k of keys) { if (k.t < lo) lo = k.t; if (k.t > hi) hi = k.t; }
  return { start: lo, end: hi };
}
function scalarChanged(tr: SceneDocument["tracks"][number]): boolean {
  if (tr.kind !== "scalar") return false;
  const keys = tr.keys as Array<{ v: number }>;
  if (keys.length < 2) return false;
  let lo = Infinity, hi = -Infinity;
  for (const k of keys) { const v = Number(k.v); if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  return hi - lo > 1e-4;
}
function trackStats(scene: SceneDocument) {
  const moving = scene.tracks.filter(scalarChanged);
  const targets = new Set(moving.map((t) => t.target));
  let easingNonLinear = 0, totalKeys = 0, reversals = 0, holdKeys = 0;
  const eases = new Set<string>();
  const peakTime = new Map<string, number>();
  for (const tr of scene.tracks) {
    const keys = tr.keys as Array<{ t: number; v: unknown; ease?: unknown; hold?: boolean }>;
    if (!keys.length) continue;
    let prevSign = 0;
    let bestT = keys[0]!.t, bestV = -Infinity;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      totalKeys++;
      if (k.hold) holdKeys++;
      if (k.ease !== undefined) {
        easingNonLinear++;
        eases.add(typeof k.ease === "string" ? k.ease : JSON.stringify(k.ease));
      }
      if (tr.kind === "scalar") {
        const v = Number(k.v);
        if (Number.isFinite(v)) {
          if (v > bestV) { bestV = v; bestT = k.t; }
          if (i > 0) {
            const dv = v - Number(keys[i - 1]!.v);
            const sign = Math.sign(dv);
            if (sign !== 0 && prevSign !== 0 && sign !== prevSign) reversals++;
            if (sign !== 0) prevSign = sign;
          }
        }
      }
    }
    if (tr.kind === "scalar") peakTime.set(tr.target, bestT);
  }
  const distinctEases = eases.size;
  return {
    moving, targets, totalTracks: scene.tracks.length, totalKeys, easingNonLinear,
    easingRatio: frac(easingNonLinear, Math.max(1, totalKeys - scene.tracks.length)),
    reversals, reversalsPerTrack: frac(reversals, Math.max(1, moving.length)),
    holdKeys, distinctEases, peakTime,
  };
}
function phaseOffset(peakTime: Map<string, number>, a: string, b: string): number {
  const ta = peakTime.get(a), tb = peakTime.get(b);
  if (ta === undefined || tb === undefined) return 0;
  return Math.abs(ta - tb);
}
function styleFeatureCount(scene: SceneDocument): { count: number; names: string[] } {
  const style = scene.style as Record<string, unknown>;
  const names: string[] = [];
  if (typeof style["grade"] === "string" && style["grade"]) names.push("grade");
  if (typeof style["grain"] === "number" && (style["grain"] as number) > 0) names.push("grain");
  if (Array.isArray(style["postfx"]) && (style["postfx"] as unknown[]).length) names.push("postfx");
  if (typeof style["stylePack"] === "string" && style["stylePack"]) names.push("stylePack");
  if (style["texture"] && typeof style["texture"] === "object") names.push("texture");
  if (style["lines"] && typeof style["lines"] === "object") names.push("lines");
  if (style["overlap"] && typeof style["overlap"] === "object") names.push("overlap");
  return { count: names.length, names };
}
function nodeFeatureCount(scene: SceneDocument): { features: number; shapes: number; texts: number; particles: number; v3Nodes: number; colors: number } {
  let shapes = 0, texts = 0, particles = 0, v3Nodes = 0;
  const colors = new Set<string>();
  const walk = (nodes: SceneDocument["nodes"]): void => {
    for (const n of nodes) {
      if (n.type === "shape") {
        shapes++;
        const s = n.shape;
        if (s.fill && typeof s.fill === "string") colors.add(s.fill);
        if (s.stroke && typeof s.stroke === "string") colors.add(s.stroke);
        const raw = n as unknown as Record<string, unknown>;
        if (raw["fillGradient"] || raw["filter"] || raw["mask"] || (raw["blendMode"] && raw["blendMode"] !== "normal")) v3Nodes++;
      } else if (n.type === "text") texts++;
      else if (n.type === "particles") particles++;
      else if ((n as { type: string }).type === "light") v3Nodes++;
      else if (n.type === "group") walk(n.children);
      const raw = n as unknown as Record<string, unknown>;
      if (raw["filter"] || raw["mask"] || (raw["blendMode"] && raw["blendMode"] !== "normal")) v3Nodes++;
    }
  };
  walk(scene.nodes);
  return { features: v3Nodes, shapes, texts, particles, v3Nodes, colors: colors.size };
}
function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function characterScore(scene: SceneDocument, chars: CharEntry[], ts: ReturnType<typeof trackStats>): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  if (!chars.length) return { score: null, metrics: {}, notes: ["No characters in scene; dimension not applicable."] };
  const notes: string[] = [];
  const per: number[] = [];
  for (const ch of chars) {
    const def = ch.character;
    const params = def.params as Record<string, unknown>;
    const boneCount = def.rig.bones.length;
    const roleCount = Object.keys(def.roles).length;
    const colorCount = Object.keys(def.colors).length;
    const styleKeys = ["outfit", "hairStyle", "mustache", "glasses", "ageLines", "accessory", "faceShape", "outfitColor"];
    const styled = styleKeys.filter((k) => params[k] !== undefined && params[k] !== false && params[k] !== "").length;
    const animated = [...ts.targets].filter((t) => t.startsWith(`${ch.id}.`)).length;
    const faceAnimated = [...ts.targets].filter((t) => t.startsWith(`${ch.id}.`) && /brow|eye|lid|mouth|jaw|gaze|smile|cheek|lip/.test(t.slice(ch.id.length + 1))).length;
    const secondary = def.springs?.length ?? 0;
    let s = 18;
    s += Math.min(14, boneCount >= 16 ? 14 : boneCount * 0.8);
    s += Math.min(10, roleCount >= 16 ? 10 : roleCount * 0.6);
    s += Math.min(10, colorCount * 1.4);
    s += Math.min(14, styled * 5);
    s += def.kind === "humanoid" ? 8 : def.kind === "blob" ? 5 : 2;
    s += def.eyeStyle && def.eyeStyle !== "dot" ? 3 : 0;
    s += def.mouthSet && def.mouthSet !== "vis9" ? 3 : 0;
    s += Math.min(12, secondary * 6);
    s += Math.min(14, animated * 1.2);
    s += Math.min(8, faceAnimated * 1.6);
    per.push(clamp100(s));
  }
  const score = per.reduce((a, b) => a + b, 0) / per.length;
  const avgBones = chars.reduce((s, c) => s + c.character.rig.bones.length, 0) / chars.length;
  const styledCount = chars.filter((c) => {
    const p = c.character.params as Record<string, unknown>;
    return ["outfit", "hairStyle", "mustache", "glasses", "ageLines", "accessory", "faceShape"].some((k) => p[k] !== undefined && p[k] !== false);
  }).length;
  const metrics = {
    characters: chars.length, avgBones: round1(avgBones), styledCharacters: styledCount,
    animatedChannels: chars.reduce((s, c) => s + [...ts.targets].filter((t) => t.startsWith(`${c.id}.`)).length, 0),
  };
  if (styledCount < chars.length) notes.push(`${chars.length - styledCount} character(s) use default styling (no outfit/hair/accessory params).`);
  if (avgBones < 18) notes.push(`Average rig has ${round1(avgBones)} bones; hero rigs target ≥18 with hair/cloth springs.`);
  if (score < 70) notes.push("Character appeal/consistency is below the studio bar — enrich silhouette, styling and animated face channels.");
  return { score: round1(score), metrics, notes };
}

function actingScore(scene: SceneDocument, chars: CharEntry[], ts: ReturnType<typeof trackStats>): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  if (!chars.length) return { score: null, metrics: {}, notes: ["No characters in scene."] };
  const notes: string[] = [];
  const charIds = chars.map((c) => c.id);
  const faceRegex = /\.(brow|browInner|browOuter|browLower|browAngle|lidOpen|lidTighten|lowerLidRaise|squint|eyeWide|cheekRaise|noseWrinkle|upperLipRaise|mouthCorner|lipCorner|lipPress|lipStretch|lipPucker|dimple|jaw|mouth|gazeX|gazeY|blink|smile|frown|cheek|tongue|chin)(\.|$)/;
  let faceAnimated = 0, gazeAnimated = 0, blinkKeys = 0, gestureChannels = 0;
  for (const t of ts.targets) {
    if (!charIds.some((id) => t.startsWith(`${id}.`))) continue;
    if (faceRegex.test(t)) faceAnimated++;
    if (t.endsWith(".gazeX") || t.endsWith(".gazeY")) gazeAnimated++;
    if (t.endsWith(".blink")) blinkKeys++;
    if (/\.(upperArm|forearm|hand|thigh|shin|torso|head)\./.test(t)) gestureChannels++;
  }
  const dialogueLines = scene.dialogue.length;
  const emotiveDialogue = scene.dialogue.filter((d) => d.emotion).length;
  const holdFraction = frac(ts.holdKeys, Math.max(1, ts.totalKeys));
  const faceCoverage = frac(faceAnimated, chars.length * 8);
  const gestureCoverage = frac(gestureChannels, chars.length * 8);
  const emotionCoverage = dialogueLines ? frac(emotiveDialogue, dialogueLines) : gazeAnimated > 0 ? 0.6 : 0;
  const blinkCredit = blinkKeys > 0 ? 1 : 0;
  const holds = holdFraction >= 0.01 && holdFraction <= 0.35 ? 1 : holdFraction > 0 ? 0.5 : 0.4;
  const score = clamp100(
    12 + faceCoverage * 24 + gestureCoverage * 20 + emotionCoverage * 16 + gazeAnimated * 3 + blinkCredit * 6 + holds * 8 + Math.min(8, (ts.reversalsPerTrack ?? 0) * 6),
  );
  const metrics = {
    faceChannelsAnimated: faceAnimated, gestureChannelsAnimated: gestureChannels, gazeChannels: gazeAnimated,
    blinkChannels: blinkKeys, emotionLines: emotiveDialogue, dialogueLines, holdKeyFraction: round1(holdFraction * 100) / 100,
  };
  if (faceCoverage < 0.35) notes.push("Face performance is sparse: animate brow/eye/mouth AU channels (use add_dialogue with emotion or score_acting to locate weak beats).");
  if (gazeAnimated === 0) notes.push("No gaze tracks: add eyeline looks toward the scene partner/target for acting clarity.");
  if (blinkKeys === 0) notes.push("No blink channel found — idle life lacks blinks.");
  if (score < 70) notes.push("Acting performance reads flat (low face/gesture/emotion coverage).");
  return { score: round1(score), metrics, notes };
}

function motionScore(scene: SceneDocument, chars: CharEntry[], ts: ReturnType<typeof trackStats>): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  if (!scene.tracks.length) return { score: 0, metrics: { tracks: 0 }, notes: ["Scene has no animation tracks."] };
  const notes: string[] = [];
  const charIds = chars.map((c) => c.id);
  const bodyRegex = /\.(root|hips|torso|head|upperArm|forearm|hand|thigh|shin|foot)[._](x|y|rot|scaleX|scaleY)?$/;
  const movingTargets = [...ts.targets];
  const bodyAnimated = movingTargets.filter((t) => charIds.some((id) => t.startsWith(`${id}.`)) && bodyRegex.test(t)).length;
  const totalSlots = Math.max(1, chars.length * 12);
  const coverage = frac(bodyAnimated, totalSlots);
  const secondary = chars.some((c) => (c.character.springs?.length ?? 0) > 0) || movingTargets.some((t) => /hair|cloth|cape|tail/.test(t));
  const peakOffsets: number[] = [];
  for (const id of charIds) {
    const off = phaseOffset(ts.peakTime, `${id}.torso.rot`, `${id}.head.rot`);
    if (off > 0) peakOffsets.push(off);
  }
  const overlap = peakOffsets.length ? 1 : chars.length > 1 && movingTargets.length >= 6 ? 0.6 : 0.2;
  const easingCraft = Math.min(1, ts.easingRatio * 1.6 + Math.max(0, ts.distinctEases - 1) * 0.12);
  const reversalCraft = Math.min(1, (ts.reversalsPerTrack ?? 0) * 1.3);
  const keyCount = ts.totalKeys;
  const spacingCraft = keyCount >= 12 && keyCount <= 4000 ? 1 : keyCount >= 6 ? 0.6 : 0.25;
  const holdCraft = ts.holdKeys > 0 ? 1 : 0.55;
  const score = clamp100(100 * (
    0.14 + coverage * 0.24 + (secondary ? 0.10 : 0) + overlap * 0.12 + easingCraft * 0.14 + reversalCraft * 0.12 + spacingCraft * 0.07 + holdCraft * 0.07
  ));
  const metrics = {
    tracks: scene.tracks.length, movingTracks: ts.moving.length, bodyChannelsAnimated: bodyAnimated,
    coverage: round1(coverage * 100) / 100, reversals: ts.reversals, easingRatio: round1(ts.easingRatio * 100) / 100,
    distinctEases: ts.distinctEases, secondaryMotion: secondary ? 1 : 0, phaseOverlap: round1(overlap * 100) / 100,
  };
  if (coverage < 0.35) notes.push("Limited body coverage: fewer than a third of pose channels move over the clip.");
  if (!secondary) notes.push("No secondary motion (hair/cloth spring or overlap) detected.");
  if (ts.easingRatio < 0.15) notes.push("Mostly linear interpolation: add eased keys or animation principles (anticipation/follow-through).");
  if (score < 70) notes.push("Motion craft is mechanical — increase channel coverage, anticipation/overshoot and overlap.");
  return { score: round1(score), metrics, notes };
}

function visualScore(scene: SceneDocument, chars: CharEntry[]): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  const notes: string[] = [];
  const W = scene.settings.width, H = scene.settings.height;
  const longEdge = Math.max(W, H);
  const nf = nodeFeatureCount(scene);
  const sf = styleFeatureCount(scene);
  const bg = scene.settings.background as { gradientTo?: string };
  const resPts = longEdge >= 1920 ? 20 : longEdge >= 1280 ? 17 : longEdge >= 720 ? 13 : longEdge >= 480 ? 9 : 4;
  let s = 8 + resPts;
  if (bg.gradientTo) s += 8;
  s += Math.min(18, sf.count * 8);
  s += Math.min(20, nf.v3Nodes * 7);
  s += Math.min(10, frac(nf.shapes, 10) * 10);
  s += nf.texts > 0 ? 4 : 0;
  s += nf.particles > 0 ? 4 : 0;
  s += Math.min(10, frac(nf.colors, 8) * 10);
  s += Math.min(6, frac(chars.length, 2) * 6);
  const richChars = chars.filter((c) => c.character.kind === "humanoid" || c.character.params["outfit"] !== undefined).length;
  s += chars.length ? Math.min(6, frac(richChars, chars.length) * 6) : 0;
  const styleCount = sf.count;
  const v3Count = nf.v3Nodes;
  const metrics = {
    width: W, height: H, shapes: nf.shapes, texts: nf.texts, particles: nf.particles,
    styleFeatures: styleCount, lookFeatures: v3Count, distinctShapeColors: nf.colors,
    backgroundGradient: bg.gradientTo ? 1 : 0,
  };
  if (styleCount === 0) notes.push("No grade/grain/postfx style features enabled (apply_postfx / style pack).");
  if (v3Count === 0) notes.push("No v3 look nodes (gradients, lights, filters, blend modes, masks) in scene.");
  if (longEdge < 1080 && scene.duration > 0) notes.push(`Scene resolution ${W}×${H} is below 1080 delivery; render at 1080+ for final.`);
  if (nf.shapes < 6) notes.push("Few scene shapes/layers — staging/background detail is minimal.");
  const capped = clamp100(s);
  if (capped < 70) notes.push("Visual finish is simple — add layered backgrounds, gradient/light, grade and postfx.");
  return { score: round1(capped), metrics, notes };
}

function lipsyncScore(scene: SceneDocument): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  const mouthTracks = scene.tracks.filter((t) => t.target.endsWith(".mouth"));
  const jawTracks = scene.tracks.filter((t) => t.target.endsWith(".jaw"));
  const dialogue = scene.dialogue;
  const notes: string[] = [];
  if (!dialogue.length && !mouthTracks.length && !jawTracks.length) {
    return { score: null, metrics: {}, notes: ["No dialogue or mouth tracks; lip-sync dimension not applicable."] };
  }
  const mouthKeys = mouthTracks.flatMap((t) => t.keys as Array<{ t: number; v: unknown }>);
  const jawKeys = jawTracks.flatMap((t) => t.keys as Array<{ t: number; v: unknown }>);
  const visemes = new Set(mouthKeys.map((k) => String(k.v)));
  const audioLines = dialogue.filter((d) => Boolean(d.audio)).length;
  const textLines = dialogue.filter((d) => Boolean(d.text && d.text.length)).length;
  const covered = dialogue.length
    ? dialogue.filter((d) => {
      const end = d.end ?? d.start + 2;
      return mouthKeys.some((k) => k.t >= d.start - 0.05 && k.t <= end + 0.05);
    }).length
    : 0;
  const audioCoverage = dialogue.length ? frac(audioLines, dialogue.length) : 0.5;
  const textCoverage = dialogue.length ? frac(textLines, dialogue.length) : 0.5;
  const trackCoverage = dialogue.length ? frac(covered, dialogue.length) : 1;
  const jawCoverage = dialogue.length ? (jawTracks.length ? 1 : 0) : jawTracks.length ? 1 : 0;
  const visemeVariety = Math.min(1, visemes.size / 5);
  const keysEnough = mouthKeys.length >= Math.max(2, dialogue.length * 2) ? 1 : mouthKeys.length ? 0.5 : 0;
  let raw = 100 * (audioCoverage * 0.22 + textCoverage * 0.10 + trackCoverage * 0.25 + jawCoverage * 0.15 + visemeVariety * 0.16 + keysEnough * 0.12);
  if (!dialogue.length) raw = Math.min(raw, 60);
  const metrics = {
    dialogueLines: dialogue.length, audioLines, mouthKeys: mouthKeys.length, jawKeys: jawKeys.length,
    distinctVisemes: visemes.size, linesWithMouthCoverage: covered,
  };
  if (dialogue.length && audioLines < dialogue.length) notes.push(`${dialogue.length - audioLines} dialogue line(s) have no audio source.`);
  if (dialogue.length && covered < dialogue.length) notes.push(`${dialogue.length - covered} dialogue line(s) lack overlapping mouth keyframes.`);
  if (mouthKeys.length && visemes.size < 4) notes.push("Viseme variety is low (fewer than 4 distinct mouth shapes).");
  if (raw < 70) notes.push("Lip-sync/voice coverage is below bar: add dialogue with audio/emotion so mouth+jaw tracks are generated, then run_lipsync_qa.");
  return { score: round1(clamp100(raw)), metrics, notes };
}

function cinematographyScore(scene: SceneDocument, chars: CharEntry[], ts: ReturnType<typeof trackStats>): { score: number | null; metrics: Record<string, number>; notes: string[]; ranges: Array<{ start: number; end: number; reason: string }> } {
  const notes: string[] = [];
  const ranges: Array<{ start: number; end: number; reason: string }> = [];
  let camPts = 0;
  const camNodes = scene.nodes.filter((n) => n.type === "camera");
  const hasCamera = camNodes.length > 0 || scene.tracks.some((t) => t.target.endsWith(".zoom"));
  let zoomRange = 0, panRange = 0;
  const camAnimated = { x: false, y: false, zoom: false, rot: false };
  for (const tr of scene.tracks) {
    if (!/\b(camera|cam\d*|cam)\.(x|y|zoom|rot)$/.test(tr.target)) continue;
    const keys = tr.keys as Array<{ v: number }>;
    const vals = keys.map((k) => Number(k.v)).filter(Number.isFinite);
    if (vals.length < 2) continue;
    const range = Math.max(...vals) - Math.min(...vals);
    if (tr.target.endsWith(".zoom") && range > 0.05) { camAnimated.zoom = true; zoomRange = Math.max(zoomRange, range); }
    if (tr.target.endsWith(".x") && range > 10) { camAnimated.x = true; panRange = Math.max(panRange, range); }
    if (tr.target.endsWith(".y") && range > 10) { camAnimated.y = true; panRange = Math.max(panRange, range); }
    if (tr.target.endsWith(".rot") && range > 0.01) camAnimated.rot = true;
  }
  const camKinds = Object.values(camAnimated).filter(Boolean).length;
  if (hasCamera) camPts += 10;
  if (camAnimated.zoom) camPts += zoomRange >= 0.35 ? 16 : 8;
  if (camAnimated.x || camAnimated.y) camPts += panRange >= 40 ? 12 : 5;
  if (camKinds >= 2) camPts += 8;
  if (camAnimated.rot) camPts += 2;
  const markers = scene.markers.length;
  const clips = scene.clips.length;
  const shotCount = Math.max(1, clips, markers);
  let editPts = 0;
  if (markers >= 1) editPts += 6;
  if (clips >= 1) editPts += 8;
  if (shotCount >= 2) editPts += 8;
  if (shotCount >= 4) editPts += 6;
  const overlayAnimated = ts.moving.some((t) => t.target.startsWith("overlay.") || t.target === "transition");
  if (overlayAnimated) editPts += 8;
  // framing: character visibility across samples (bounding box in frame)
  const duration = Math.max(0.1, sceneEnd(scene));
  const sampleTimes = [0, 0.25, 0.5, 0.75, 1].map((f) => f * duration);
  let onScreen = 0, checks = 0;
  let lastBadStart: number | null = null;
  if (chars.length) {
    for (const t of sampleTimes) {
      try {
        const fs = renderFrame(scene, t);
        const W = scene.settings.width, H = scene.settings.height;
        for (const c of chars) {
          const node = fs.nodes.find((n) => n.id === c.id);
          if (!node || !node.visible) continue;
          checks++;
          const bb = node.bbox;
          const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
          const sb = worldToScreenScalar(fs, cx, cy);
          const inside = sb.x >= -0.05 * W && sb.x <= 1.05 * W && sb.y >= -0.05 * H && sb.y <= 1.05 * H;
          if (inside) onScreen++;
          else if (lastBadStart === null) lastBadStart = t;
        }
      } catch { /* framing is best-effort; metrics still compute */ }
    }
  }
  const framing = checks ? frac(onScreen, checks) : 0.5;
  const framingPts = Math.round(framing * 12);
  if (framing < 0.9 && chars.length) {
    notes.push("Characters drift off-screen during sampled camera moves.");
    ranges.push({ start: lastBadStart ?? 0, end: duration, reason: "character framing outside safe canvas during camera move" });
  }
  const raw = clamp100(camPts + editPts + framingPts + 10);
  const metrics = {
    hasCamera: hasCamera ? 1 : 0, cameraKindsAnimated: camKinds, zoomRange: round1(zoomRange * 100) / 100,
    panRangePx: round1(panRange), shots: shotCount, clips, markers, overlayAnimated: overlayAnimated ? 1 : 0,
    framingVisible: round1(framing * 100) / 100,
  };
  if (!camAnimated.zoom && !camAnimated.x && !camAnimated.y) notes.push("Camera is static across the scene — add a pan/zoom/push-in or cuts for cinematic coverage.");
  if (shotCount < 2) notes.push("Single continuous shot: add markers/clips (shots) or transitions for editing rhythm.");
  if (raw < 70) notes.push("Cinematography/editing is basic: add motivated camera moves, framing and shot changes.");
  return { score: round1(raw), metrics, notes, ranges };
}
/** Project a world point through the current frame view matrix (returns canvas-space xy). */
function worldToScreenScalar(fs: ReturnType<typeof renderFrame>, x: number, y: number): { x: number; y: number } {
  const v = fs.view;
  const px = v[0] * x + v[2] * y + v[4];
  const py = v[1] * x + v[3] * y + v[5];
  return { x: px, y: py };
}

function storyScore(scene: SceneDocument, chars: CharEntry[], ts: ReturnType<typeof trackStats>): { score: number | null; metrics: Record<string, number>; notes: string[]; ranges: Array<{ start: number; end: number; reason: string }> } {
  const duration = Math.max(0.1, sceneEnd(scene));
  const notes: string[] = [];
  const ranges: Array<{ start: number; end: number; reason: string }> = [];
  // activity coverage over timeline (tracks/dialogue/audio)
  const intervals: Array<[number, number]> = [];
  for (const tr of scene.tracks) {
    const sp = trackSpan(tr);
    if (sp && sp.end > sp.start) intervals.push([sp.start, sp.end]);
  }
  for (const d of scene.dialogue) intervals.push([d.start, d.end ?? d.start + 1.5]);
  for (const a of scene.audioTracks) intervals.push([a.start, duration]);
  intervals.sort((a, b) => a[0] - b[0]);
  let covered = 0, curStart = -1, curEnd = -1;
  for (const [s, e] of intervals) {
    const ss = Math.max(0, s), ee = Math.min(duration, e);
    if (ee <= ss) continue;
    if (curEnd < ss - 0.15) {
      if (curEnd > curStart) covered += curEnd - curStart;
      curStart = ss; curEnd = ee;
    } else curEnd = Math.max(curEnd, ee);
  }
  if (curEnd > curStart) covered += curEnd - curStart;
  const activity = frac(covered, duration);
  const gapThreshold = Math.max(0.8, duration * 0.2);
  let gapStart: number | null = null;
  for (let t = 0; t <= duration; t += 0.25) {
    const active = intervals.some(([s, e]) => t >= s - 0.05 && t <= e + 0.05);
    if (!active && gapStart === null) gapStart = t;
    if (active && gapStart !== null) {
      if (t - gapStart >= gapThreshold) ranges.push({ start: round1(gapStart), end: round1(t), reason: "dead air: no motion, dialogue or audio" });
      gapStart = null;
    }
  }
  if (gapStart !== null && duration - gapStart >= gapThreshold) ranges.push({ start: round1(gapStart), end: round1(duration), reason: "dead air at scene end" });
  const deadAir = ranges.reduce((s, r) => s + (r.end - r.start), 0);
  const alive = frac(duration - deadAir, duration);
  const hasStructure = scene.clips.length + scene.markers.length >= 2;
  const hasDialogue = scene.dialogue.length > 0;
  const hasInteraction = chars.length >= 2;
  const actionTargets = ts.moving.filter((t) => /\.(root|hand|forearm|upperArm|torso|head)\./.test(t.target)).length;
  const durationPts = duration >= 2 && duration <= 120 ? 12 : duration > 0 ? 6 : 0;
  const structurePts = Math.min(14, (scene.clips.length + scene.markers.length) * 3);
  const dialoguePts = hasDialogue ? Math.min(12, 6 + scene.dialogue.filter((d) => d.text).length) : 0;
  const interactPts = hasInteraction ? 8 : 0;
  const actionPts = Math.min(12, actionTargets * 1.2);
  const raw = clamp100(18 + durationPts + structurePts + dialoguePts + interactPts + actionPts + alive * 20);
  const metrics = {
    durationSec: round1(duration), activityCoverage: round1(activity * 100) / 100, aliveFraction: round1(alive * 100) / 100,
    deadAirSec: round1(deadAir), dialogueLines: scene.dialogue.length, characters: chars.length,
    clips: scene.clips.length, markers: scene.markers.length, actionBeats: ts.moving.length,
  };
  if (deadAir > 0) notes.push(`${round1(deadAir)}s of dead air detected (no motion/dialogue/audio).`);
  if (!hasStructure) notes.push("No beat structure: add markers/clips to articulate story beats.");
  if (!hasDialogue && !hasInteraction) notes.push("Solo silent scene: consider a second character, dialogue, or title beat for story context.");
  if (raw < 70) notes.push("Story/pacing is thin — add beats, dialogue or interaction and remove dead air.");
  return { score: round1(raw), metrics, notes, ranges };
}

function soundScore(scene: SceneDocument): { score: number | null; metrics: Record<string, number>; notes: string[] } {
  const tracks = scene.audioTracks;
  const dialogueAudio = scene.dialogue.filter((d) => d.audio).length;
  const total = tracks.length + dialogueAudio;
  if (!total) return { score: null, metrics: {}, notes: ["No audio tracks or dialogue audio; sound dimension not applicable."] };
  const notes: string[] = [];
  const withGain = tracks.filter((t) => t.gain !== undefined).length;
  const duckTracks = scene.tracks.filter((t) => /duck|music.*gain|master/.test(t.target)).length;
  const starts = new Set(tracks.map((t) => Math.round(t.start * 10) / 10));
  let raw = 34;
  raw += total >= 2 ? 16 : 0;
  raw += total >= 3 ? 12 : 0;
  raw += withGain > 0 ? 8 : 0;
  raw += duckTracks > 0 ? 8 : 0;
  raw += starts.size >= 2 ? 8 : 0;
  raw += dialogueAudio > 0 ? 6 : 0;
  raw = clamp100(raw);
  const metrics = { audioTracks: tracks.length, dialogueAudio, withGain, duckTracks: duckTracks, startEvents: starts.size };
  if (tracks.length === 0) notes.push("Only dialogue audio: add music/ambience and SFX via add_music/add_sfx.");
  if (withGain === 0 && tracks.length > 0) notes.push("No explicit gain automation/ducking on audio tracks.");
  if (raw < 70) notes.push("Sound design is sparse — layer ambience/music/SFX and duck music under dialogue.");
  return { score: round1(raw), metrics, notes };
}

function technicalScore(scene: SceneDocument, opts: SgsOptions, duration: number): {
  score: number | null; metrics: Record<string, number>; notes: string[];
  qa: SgsReport["qa"]; determinism: SgsReport["determinism"];
} {
  const notes: string[] = [];
  const W = scene.settings.width, H = scene.settings.height, fps = scene.settings.fps;
  const issues: QAIssue[] = opts.lint === false ? [] : lintScene(scene);
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const infos = issues.filter((i) => i.severity === "info").length;
  const issueCodes = [...new Set(issues.map((i) => i.code))];
  const sampleTimes = opts.times?.length ? [...opts.times] : [0, duration * 0.33, duration * 0.66].map((t) => Math.round(t * 1000) / 1000);
  let stable = true;
  let hashAccum = "";
  let nanFree = true;
  for (const t of sampleTimes) {
    try {
      const a = JSON.stringify(renderFrame(scene, t));
      const b = JSON.stringify(renderFrame(scene, t));
      if (a !== b) stable = false;
      if (a.includes("null") && /\bNaN\b|Infinity/.test(a)) nanFree = false;
      hashAccum += a;
    } catch { stable = false; }
  }
  let h = 2166136261;
  for (let i = 0; i < hashAccum.length; i++) { h ^= hashAccum.charCodeAt(i); h = Math.imul(h, 16777619); }
  const frameHash = (h >>> 0).toString(16).padStart(8, "0");
  const validSettings = W > 0 && H > 0 && fps > 0 && fps <= 120;
  const base = validSettings ? 22 : 0;
  const qaScore = clamp100(100 - errors * 30 - warnings * 6 - infos * 1);
  const techRaw = clamp100((base + qaScore * 0.55 + (stable ? 18 : 0) + (nanFree ? 5 : 0)) * (validSettings ? 1 : 0.3));
  const metrics = { errors, warnings, infos, qaIssues: issues.length, stable: stable ? 1 : 0, validSettings: validSettings ? 1 : 0, sampleCount: sampleTimes.length };
  if (errors > 0) notes.push(`${errors} QA error(s): ${issueCodes.slice(0, 8).join(", ")}.`);
  if (!stable) notes.push("Determinism check failed: renderFrame output differed across identical calls.");
  if (!validSettings) notes.push("Invalid scene settings (width/height/fps).");
  const qa = { score: round1(qaScore), errors, warnings, infos, issueCodes };
  const determinism = { checked: true, stable, sampleTimes, frameHash };
  return { score: round1(techRaw), metrics, notes, qa, determinism };
}

function buildSuggestions(report: SgsReport, scene: SceneDocument, chars: CharEntry[]): SgsSuggestion[] {
  const out: SgsSuggestion[] = [];
  const dim = (id: SgsDimension): SgsSubscore | undefined => report.subscores.find((s) => s.id === id);
  const charId = chars[0]?.id ?? "hero";
  const duration = Math.max(0.1, sceneEnd(scene));
  const push = (dimension: SgsDimension, tool: string, input: Record<string, unknown>, reason: string) => out.push({ dimension, tool, input, reason });
  const c = dim("characterAppealConsistency");
  if (c && c.score !== null && c.score < 75) {
    if (!chars.length) push("characterAppealConsistency", "add_character", { id: "hero", kind: "humanoid", x: Math.round(scene.settings.width * 0.4), y: Math.round(scene.settings.height * 0.82), preset: "haripada-babu" }, c.notes[0] ?? "Add a styled character.");
    else push("characterAppealConsistency", "describe_scene", {}, "Inspect character styling; enrich outfit/face channels or use a preset.");
  }
  const a = dim("actingPerformance");
  if (a && a.score !== null && a.score < 75) {
    push("actingPerformance", "score_acting", { character: charId }, "Locate weak acting beats (eyeline, emotion clarity, silhouette).");
    if (chars.length) push("actingPerformance", "add_action", { character: charId, action: "idle", at: 0, params: { duration: Math.min(4, duration), seed: 7 } }, "Idle life adds breathing, blinks and gaze micro-motion.");
  }
  const m = dim("motionCraft");
  if (m && m.score !== null && m.score < 75) {
    if (chars.length) push("motionCraft", "add_action", { character: charId, action: "wave", at: Math.min(0.5, duration * 0.2), params: { duration: Math.min(1.5, duration * 0.5), exaggeration: 1.2, seed: 3 } }, m.notes[0] ?? "Add expressive eased action with anticipation.");
    else push("motionCraft", "plan_motion", { text: "hero walks in and waves", apply: true }, "Describe motion in natural language to get a crafted plan.");
  }
  const v = dim("visualFinish");
  if (v && v.score !== null && v.score < 75) {
    push("visualFinish", "apply_postfx", { stack: [{ effect: "bloom", threshold: 0.6, strength: 0.4, radius: 4 }], grade: "cinema", grain: 0.05 }, v.notes[0] ?? "Add grade + subtle grain for finish.");
    push("visualFinish", "set_background", { kind: "outdoors" }, "Rich layered background preset.");
  }
  const l = dim("lipsyncVoice");
  if (l && l.score !== null && l.score < 75) {
    push("lipsyncVoice", "add_dialogue", { character: charId, text: "Every great take starts with one honest line.", emotion: "happy", at: 0.2 }, l.notes[0] ?? "Add voiced dialogue for mouth/jaw tracks.");
    push("lipsyncVoice", "run_lipsync_qa", { character: charId }, "Measure onset/closure/flicker per dialogue line.");
  }
  const ci = dim("cinematographyEditing");
  if (ci && ci.score !== null && ci.score < 75) {
    push("cinematographyEditing", "set_camera", { x: Math.round(scene.settings.width / 2), y: Math.round(scene.settings.height * 0.45), zoom: 1.25, at: 0.2, duration: Math.min(1.5, duration * 0.6) }, ci.notes[0] ?? "Add motivated camera move.");
    push("cinematographyEditing", "add_marker", { name: "beat-2", t: Math.min(duration * 0.6, 2) }, "Articulate an edit beat.");
  }
  const st = dim("storyComedyPacing");
  if (st && st.score !== null && st.score < 75) {
    push("storyComedyPacing", "add_marker", { name: "setup", t: 0 }, st.notes[0] ?? "Mark story beats and remove dead air.");
    if (chars.length) push("storyComedyPacing", "add_dialogue", { character: charId, text: "Wait — let me explain.", emotion: "surprised", at: 0.3 }, "Dialogue gives the beat narrative intent.");
  }
  const so = dim("sound");
  if (so && so.score !== null && so.score < 75) {
    push("sound", "add_music", { mood: "happy", bpm: 100, duration: Math.min(12, Math.max(2, Math.ceil(duration))), gainDb: -16, seed: 5 }, so.notes[0] ?? "Layer music/ambience under dialogue.");
    push("sound", "add_sfx", { kind: "whoosh", at: Math.min(1, duration * 0.4), gainDb: -10 }, "Accent motion beats with SFX.");
  }
  const t = dim("technical");
  if (t && t.score !== null && t.score < 90) {
    push("technical", "lint_scene", {}, t.notes[0] ?? "Fix lint issues before final render.");
  }
  return out;
}

/** Score a scene with SGS. Pure & deterministic for a given scene + options. */
export function scoreStudioGrade(sceneInput: SceneDocument | unknown, opts: SgsOptions = {}): SgsReport {
  const scene = parseScene(sceneInput);
  const duration = Math.max(0.1, sceneEnd(scene));
  const chars = collectCharacters(scene);
  const ts = trackStats(scene);
  const tech = technicalScore(scene, opts, duration);
  const ch = characterScore(scene, chars, ts);
  const act = actingScore(scene, chars, ts);
  const mot = motionScore(scene, chars, ts);
  const vis = visualScore(scene, chars);
  const lip = lipsyncScore(scene);
  const cine = cinematographyScore(scene, chars, ts);
  const story = storyScore(scene, chars, ts);
  const snd = soundScore(scene);
  const raw: Record<SgsDimension, { score: number | null; metrics: Record<string, number>; notes: string[] }> = {
    characterAppealConsistency: ch, actingPerformance: act, motionCraft: mot, visualFinish: vis,
    lipsyncVoice: lip, cinematographyEditing: cine, storyComedyPacing: story, sound: snd, technical: tech,
  };
  const labels: Record<SgsDimension, string> = {
    characterAppealConsistency: "Character appeal & consistency", actingPerformance: "Acting & performance",
    motionCraft: "Motion craft", visualFinish: "Visual finish", lipsyncVoice: "Lip-sync & voice",
    cinematographyEditing: "Cinematography & editing", storyComedyPacing: "Story, comedy & pacing",
    sound: "Sound design", technical: "Technical QA & determinism",
  };
  const criticScores = opts.critic?.scores ?? {};
  const criticSource = opts.critic?.source ?? "";
  const criticApplied: SgsDimension[] = [];
  const subscores: SgsSubscore[] = SGS_DIMENSIONS.map((id) => {
    const base = raw[id];
    const codeScore = base.score;
    let score = codeScore;
    let source: SgsSubscore["source"] = codeScore === null ? "n/a" : "code";
    const cs = criticScores[id];
    if (criticSource && typeof cs === "number" && Number.isFinite(cs) && cs >= 0 && cs <= 100) {
      criticApplied.push(id);
      const clamped = Math.max(0, Math.min(100, cs));
      score = codeScore === null ? round1(clamped) : round1(codeScore * 0.6 + clamped * 0.4);
      source = codeScore === null ? "critic" : "blend";
    }
    return { id, label: labels[id], weight: SGS_WEIGHTS[id], score, codeScore, source, metrics: base.metrics, notes: base.notes };
  });
  const breakdown = Object.fromEntries(subscores.map((s) => [s.id, s.score])) as Record<SgsDimension, number | null>;
  let wSum = 0, sSum = 0;
  for (const s of subscores) {
    if (s.score === null) continue;
    wSum += s.weight; sSum += s.weight * s.score;
  }
  const overall = round1(wSum > 0 ? sSum / wSum : 0);
  const reasons: string[] = [];
  if (overall < 85) reasons.push(`overall ${overall} < 85`);
  for (const s of subscores) {
    if (s.score !== null && s.score < 70) reasons.push(`${s.id} ${s.score} < 70`);
  }
  if (tech.qa.errors > 0) reasons.push(`${tech.qa.errors} QA error(s)`);
  if (!tech.determinism.stable) reasons.push("determinism check failed");
  const filmEligible = overall >= 85 && reasons.length === 0;
  const heroReady = filmEligible && overall >= 92;
  const report: SgsReport = {
    version: 1, generatedBy: "animatic-sgs-v1", overall, subscores, breakdown,
    certification: { filmEligible, heroReady, reasons },
    qa: tech.qa, determinism: tech.determinism,
    critic: opts.critic ? { source: opts.critic.source, applied: criticApplied } : null,
    notes: subscores.flatMap((s) => s.notes.map((n) => `[${s.id}] ${n}`)),
    suggestions: [], frameRanges: [
      ...cine.ranges,
      ...story.ranges,
      ...(tech.qa.errors + tech.qa.warnings > 0 ? [{ start: 0, end: round1(duration), reason: `QA: ${tech.qa.issueCodes.slice(0, 6).join(", ")}` }] : []),
    ].sort((a, b) => a.start - b.start),
  };
  report.suggestions = buildSuggestions(report, scene, chars);
  return report;
}

/** Blend an SGS report with an external critic panel (weights: 60% code, 40% critic) — pure. */
export function withCriticPanel(report: SgsReport, critic: SgsCriticOverlay): SgsReport {
  const applied: SgsDimension[] = [];
  const subscores = report.subscores.map((s) => {
    const cs = critic.scores[s.id];
    if (typeof cs !== "number" || !Number.isFinite(cs) || cs < 0 || cs > 100) return s;
    applied.push(s.id);
    const code = s.codeScore;
    const score = code === null ? round1(cs) : round1(code * 0.6 + cs * 0.4);
    return { ...s, score, source: (code === null ? "critic" : "blend") as SgsSubscore["source"] };
  });
  let wSum = 0, sSum = 0;
  for (const s of subscores) { if (s.score === null) continue; wSum += s.weight; sSum += s.weight * s.score; }
  const overall = round1(wSum > 0 ? sSum / wSum : 0);
  const reasons: string[] = [];
  if (overall < 85) reasons.push(`overall ${overall} < 85`);
  for (const s of subscores) if (s.score !== null && s.score < 70) reasons.push(`${s.id} ${s.score} < 70`);
  if (report.qa.errors > 0) reasons.push(`${report.qa.errors} QA error(s)`);
  if (!report.determinism.stable) reasons.push("determinism check failed");
  return {
    ...report, subscores, overall,
    breakdown: Object.fromEntries(subscores.map((s) => [s.id, s.score])) as Record<SgsDimension, number | null>,
    certification: { filmEligible: overall >= 85 && reasons.length === 0, heroReady: overall >= 92 && reasons.length === 0, reasons },
    critic: { source: critic.source, applied },
  };
}
/** Linear calibration against human anchor ratings (clamped 0–100). */
export function applySgsCalibration(report: SgsReport, cal: { slope: number; intercept: number }): SgsReport {
  const adj = (v: number | null) => (v === null ? null : round1(clamp100(v * cal.slope + cal.intercept)));
  const subscores = report.subscores.map((s) => ({ ...s, score: adj(s.score) }));
  let wSum = 0, sSum = 0;
  for (const s of subscores) { if (s.score === null) continue; wSum += s.weight; sSum += s.weight * s.score; }
  return { ...report, overall: round1(wSum > 0 ? sSum / wSum : 0), subscores, breakdown: Object.fromEntries(subscores.map((s) => [s.id, s.score])) as Record<SgsDimension, number | null> };
}
/** Cohort summary helper (mean/median per dimension) for reels and eval reports. */
export function summarizeSgs(reports: SgsReport[]): { count: number; meanOverall: number; medianOverall: number; certified: number; dimensions: Record<SgsDimension, number | null> } {
  const overalls = reports.map((r) => r.overall);
  const dimensions = {} as Record<SgsDimension, number | null>;
  for (const id of SGS_DIMENSIONS) {
    const vals = reports.map((r) => r.breakdown[id]).filter((v): v is number => typeof v === "number");
    dimensions[id] = vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  }
  return {
    count: reports.length,
    meanOverall: overalls.length ? round1(overalls.reduce((a, b) => a + b, 0) / overalls.length) : 0,
    medianOverall: round1(median(overalls)),
    certified: reports.filter((r) => r.certification.filmEligible).length,
    dimensions,
  };
}
