import { renderFrame, worldToScreenRect, sceneEnd, type SceneDocument, type PatchOp } from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { findNodePath } from "./perceive.js";
import type { LipSyncQAReport } from "@animatic/lipsync";

export type QASeverity = "error" | "warning" | "info";
export interface QAIssue {
  code: string; severity: QASeverity; message: string;
  timeRange?: { start: number; end: number }; node?: string;
  suggestedPatch?: PatchOp[]; hint: string;
}
export interface LintOptions { fps?: number; audioDurations?: Record<string, number>; mouthReports?: Record<string, LipSyncQAReport> }
interface Span { start: number; end: number }
function mergeSpans(spans: Span[], gap = 0.25): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) { const last = out[out.length - 1]; if (last && s.start - last.end <= gap) last.end = Math.max(last.end, s.end); else out.push({ ...s }); }
  return out;
}
export function lintScene(scene: SceneDocument, opts: LintOptions = {}): QAIssue[] {
  const fps = opts.fps ?? scene.settings.fps;
  const duration = Math.max(0.1, sceneEnd(scene));
  const issues: QAIssue[] = [];
  // Sample on the scene frame grid (baked keys are exact at frame times);
  // stride if the clip is long so at most ~900 samples are evaluated.
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const step = Math.max(1, Math.ceil(totalFrames / 900));
  const sampleTimes: number[] = [];
  for (let f = 0; f <= totalFrames; f += step) sampleTimes.push(f / fps);
  if (sampleTimes[sampleTimes.length - 1]! < duration) sampleTimes.push(duration);
  const frames = sampleTimes.map((t) => renderFrame(scene, t));
  const W = scene.settings.width, H = scene.settings.height;
  // per-character sampled data
  const charIds = new Set<string>();
  for (const f of frames) for (const n of f.nodes) if (n.type === "character") charIds.add(n.id);
  const offscreenSpans = new Map<string, Span[]>();
  const overlapSpans: Span[] = [];
  const prevRoot = new Map<string, { t: number; x: number; y: number; vx: number; vy: number }>();
  const jitterSpans = new Map<string, Span[]>();
  const fastSpans = new Map<string, Span[]>();
  interface FootSample { t: number; x: number; y: number }
  const footSeries = new Map<string, FootSample[]>();
  const straightSpans = new Map<string, Span[]>();
  const frameOnScreen: Array<Set<string>> = [];
  for (let fi = 0; fi < frames.length; fi++) {
    const f = frames[fi]!, t = sampleTimes[fi]!;
    const chars: Array<{ id: string; sb: { x: number; y: number; w: number; h: number }; node: (typeof f.nodes)[number] }> = [];
    const onScreenHere = new Set<string>();
    for (const n of f.nodes) {
      if (n.type !== "character" || !n.visible) continue;
      const sb = worldToScreenRect(f, n.bbox);
      chars.push({ id: n.id, sb, node: n });
      const outsideArea = (() => {
        const ix0 = Math.max(sb.x, 0), iy0 = Math.max(sb.y, 0), ix1 = Math.min(sb.x + sb.w, W), iy1 = Math.min(sb.y + sb.h, H);
        const inside = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
        return 1 - inside / Math.max(1, sb.w * sb.h);
      })();
      if (outsideArea <= 0.6) onScreenHere.add(n.id);
      if (outsideArea > 0.6) { const a = offscreenSpans.get(n.id) ?? []; a.push({ start: t, end: t }); offscreenSpans.set(n.id, a); }
      if (n.character) {
        const root = n.character.root;
        const prev = prevRoot.get(n.id);
        if (prev && t > prev.t) {
          const dt = t - prev.t;
          const vx = (root.x - prev.x) / dt, vy = (root.y - prev.y) / dt;
          const speed = Math.hypot(vx, vy);
          if (speed > 1600) fastSpans.set(n.id, [...(fastSpans.get(n.id) ?? []), { start: t, end: t }]);
          const ax = (vx - prev.vx) / dt;
          if (Math.abs(ax) > 9000 && fi > 1) jitterSpans.set(n.id, [...(jitterSpans.get(n.id) ?? []), { start: t, end: t }]);
          prevRoot.set(n.id, { t, x: root.x, y: root.y, vx, vy });
        } else prevRoot.set(n.id, { t, x: root.x, y: root.y, vx: 0, vy: 0 });
        for (const footName of ["foot_L", "foot_R"]) {
          const fb = n.character.bones[n.character.roles[footName] ?? footName];
          if (fb) { const key = `${n.id}.${footName}`; footSeries.set(key, [...(footSeries.get(key) ?? []), { t, x: fb.origin.x, y: fb.origin.y }]); }
        }
        // limb straightness (hyperextension/lock)
        for (const [joint, aName, bName, cName] of [["shin_L", "thigh_L", "shin_L", "foot_L"], ["shin_R", "thigh_R", "shin_R", "foot_R"], ["forearm_L", "upperArm_L", "forearm_L", "hand_L"], ["forearm_R", "upperArm_R", "forearm_R", "hand_R"]] as const) {
          void joint;
          const A = n.character.bones[n.character.roles[aName] ?? aName], B = n.character.bones[n.character.roles[bName] ?? bName];
          if (!A || !B) continue;
          const dot = (A.tip.x - A.origin.x) * (B.tip.x - B.origin.x) + (A.tip.y - A.origin.y) * (B.tip.y - B.origin.y);
          const la = Math.hypot(A.tip.x - A.origin.x, A.tip.y - A.origin.y), lb = Math.hypot(B.tip.x - B.origin.x, B.tip.y - B.origin.y);
          const cos = dot / Math.max(1e-9, la * lb);
          if (cos > 0.9995) straightSpans.set(n.id, [...(straightSpans.get(n.id) ?? []), { start: t, end: t }]);
        }
      }
    }
    frameOnScreen.push(onScreenHere);
    for (let i = 0; i < chars.length; i++) for (let j = i + 1; j < chars.length; j++) {
      const a = chars[i]!.sb, b = chars[j]!.sb;
      const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      const pct = (ix * iy) / Math.max(1, Math.min(a.w * a.h, b.w * b.h));
      if (pct > 0.3) overlapSpans.push({ start: t, end: t });
    }
  }
  for (const [id, spans] of offscreenSpans) {
    for (const s of mergeSpans(spans)) {
      if (s.end - s.start < 0.2) continue;
      const p = findNodePath(scene, id);
      // Entrances/exits that touch the timeline boundary are intentional staging,
      // not framing errors (the character crosses the edge at start/end of clip).
      const atBoundary = (s.start <= 0.1 || s.end >= duration - 0.1) && s.end - s.start < duration * 0.45;
      // Cutaway framing: another character is in frame for most of this span
      // (camera is deliberately on the other speaker) — not a framing error.
      let cutawayFrames = 0, totalFrames = 0;
      for (let fi = 0; fi < sampleTimes.length; fi++) {
        const tt = sampleTimes[fi]!;
        if (tt < s.start || tt > s.end) continue;
        totalFrames++;
        const others = [...(frameOnScreen[fi] ?? [])].filter((x) => x !== id);
        if (others.length) cutawayFrames++;
      }
      const cutaway = totalFrames > 0 && cutawayFrames / totalFrames > 0.5;
      issues.push({
        code: "offscreen-character", severity: atBoundary || cutaway ? "info" : "error", node: id,
        message: `Character "${id}" is mostly off-screen from ${s.start.toFixed(1)}s to ${s.end.toFixed(1)}s${atBoundary ? " (entrance/exit at timeline boundary)" : cutaway ? " (out of frame during closeup/cutaway on another character)" : ""}`,
        timeRange: s,
        suggestedPatch: p ? [{ op: "replace", path: `${p}/transform/x`, value: 0 }, { op: "replace", path: `${p}/transform/y`, value: 0 }] : undefined,
        hint: "Move the character node into frame or widen the camera (set_camera zoom < 1). The suggested patch resets its local transform; adjust offsets to taste.",
      });
    }
  }
  for (const s of mergeSpans(overlapSpans)) {
    if (s.end - s.start < 0.25) continue;
    issues.push({
      code: "character-overlap", severity: "warning",
      message: `Characters overlap substantially from ${s.start.toFixed(1)}s to ${s.end.toFixed(1)}s`,
      timeRange: s,
      hint: "If unintentional, separate the characters with move_character. Intentional contact (hugs, fights) can be ignored (warning only).",
    });
  }
  for (const [id, spans] of jitterSpans) for (const s of mergeSpans(spans)) {
    issues.push({ code: "motion-jitter", severity: "error", node: id, message: `Velocity discontinuity (pop/jitter) on "${id}" near ${s.start.toFixed(2)}s`, timeRange: s, hint: "Blend the offending tracks (add anticipation/follow-through) or check for overlapping root.x keys from multiple actions at the same time." });
  }
  for (const [id, spans] of fastSpans) for (const s of mergeSpans(spans)) {
    issues.push({ code: "motion-too-fast", severity: "warning", node: id, message: `"${id}" moves implausibly fast near ${s.start.toFixed(1)}s`, timeRange: s, hint: "Reduce speed/intensity of the action or lengthen its duration." });
  }
  for (const [id, spans] of straightSpans) for (const s of mergeSpans(spans)) {
    if (s.end - s.start < 0.4) continue;
    issues.push({ code: "limb-lock", severity: "info", node: id, message: `Limb fully straight (possible lock/hyperextension look) on "${id}" ${s.start.toFixed(1)}-${s.end.toFixed(1)}s`, timeRange: s, hint: "Bend the joint slightly via pose offsets, or ignore if a straight limb is intended (standing)." });
  }
  // foot sliding: net displacement rate during contiguous planted intervals
  for (const [key, series] of footSeries) {
    if (series.length < 4) continue;
    const ys = series.map((s) => s.y).sort((a, b) => a - b);
    const groundY = ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.9))]!;
    let runStart = 0;
    const flush = (endIdx: number) => {
      // trim one sample at each end (swing approach/departure bleed)
      const s2 = runStart + 1, e2 = endIdx - 1;
      if (e2 - s2 < 3) return;
      const a = series[s2]!, b = series[e2]!;
      const dur = b.t - a.t;
      if (dur < 0.15) return;
      const slide = Math.abs(b.x - a.x) / dur;
      if (slide > 1) {
        const charId = key.split(".")[0]!;
        issues.push({
          code: "foot-slide", severity: "error", node: charId,
          message: `Foot slide ${slide.toFixed(1)}px/s on ${key} (${a.t.toFixed(1)}-${b.t.toFixed(1)}s) exceeds 1px/s`,
          timeRange: { start: a.t, end: b.t },
          hint: "Re-bake locomotion: feet must plant by distance phase. Use add_action walk/run with a strideLength matched to speed, or move_character.",
        });
      }
    };
    for (let i = 0; i < series.length; i++) {
      // Planted = at ground level AND vertically still (excludes landing approach,
      // liftoff and start/stop shuffle steps where the foot is travelling through air).
      const vy = i > 0 && i < series.length - 1
        ? Math.abs(series[i + 1]!.y - series[i - 1]!.y) / Math.max(1e-6, series[i + 1]!.t - series[i - 1]!.t)
        : 0;
      const planted = series[i]!.y >= groundY - 2.5 && vy <= 30;
      if (!planted) { flush(i - 1); runStart = i + 1; }
    }
    flush(series.length - 1);
  }
  // dialogue overlaps (same character = error; different = warning, supported intentionally)
  const sortedDialogue = [...scene.dialogue].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sortedDialogue.length; i++) for (let j = i + 1; j < sortedDialogue.length; j++) {
    const a = sortedDialogue[i]!, b = sortedDialogue[j]!;
    const aEnd = a.end ?? a.start + 2, bEnd = b.end ?? b.start + 2;
    if (b.start < aEnd) {
      const same = a.character === b.character;
      issues.push({
        code: "dialogue-overlap", severity: same ? "error" : "warning", node: a.character,
        message: `Dialogue overlap between "${a.character}" and "${b.character}" at ${b.start.toFixed(1)}s`,
        timeRange: { start: b.start, end: Math.min(aEnd, bEnd) },
        hint: same ? "Same character cannot speak twice at once; shift the later line with sync_to_marker or a later `at`." : "Overlapping speech is supported; keep only if intentional (interruption/crosstalk).",
      });
    }
  }
  // AV length mismatch
  if (scene.duration > 0 && sceneDurationShort(scene)) {
    issues.push({ code: "av-length-mismatch", severity: "error", message: `Scene duration (${scene.duration.toFixed(2)}s) is shorter than tracks/dialogue (ends ${duration.toFixed(2)}s)`, suggestedPatch: [{ op: "replace", path: "/duration", value: Math.ceil(duration * 10) / 10 }], hint: "Extend scene duration to cover all tracks and audio." });
  }
  if (opts.audioDurations) {
    for (const d of scene.dialogue) {
      if (!d.audio) continue;
      const ad = opts.audioDurations[d.audio];
      if (ad === undefined) continue;
      const end = d.start + (d.offset ?? 0) + ad;
      if (end > duration + 0.05 && scene.duration > 0) {
        issues.push({ code: "av-length-mismatch", severity: "warning", node: d.character, message: `Audio for "${d.character}" ends at ${end.toFixed(2)}s, after scene end ${duration.toFixed(2)}s`, timeRange: { start: d.start, end }, hint: "Extend duration or move the line earlier." });
      }
    }
  }
  // mouth QA from lipsync reports
  if (opts.mouthReports) {
    for (const [charId, report] of Object.entries(opts.mouthReports)) {
      if (!report.passed) {
        issues.push({
          code: "mouth-qa", severity: "error", node: charId,
          message: `Lip-sync QA failed for "${charId}": offset ${report.offsetMs.toFixed(0)}ms, closed-on-speech ${report.closedOnSpeechPct.toFixed(0)}%, flicker ${report.flickerPerSec.toFixed(1)}/s`,
          hint: `Auto-tune: ${report.issues.map((i) => i.hint).join(" ")}`,
        });
      }
    }
  }
  // text safe area + readability
  for (const f of [frames[Math.floor(frames.length / 2)]!]) {
    for (const n of f.nodes) {
      if (n.type !== "text") continue;
      if ((n.fontSize ?? 24) < 12) issues.push({ code: "text-too-small", severity: "warning", node: n.id, message: `Text "${n.id}" fontSize ${n.fontSize} is below readable 12`, hint: "Increase fontSize." });
    }
  }
  const midFrame = frames[Math.floor(frames.length / 2)]!;
  for (const n of midFrame.nodes) {
    if (n.type !== "text" || !n.visible || n.screenSpace) continue;
    const sb = worldToScreenRect(midFrame, n.bbox);
    const margin = 0.05;
    if (sb.x < W * margin || sb.y < H * margin || sb.x + sb.w > W * (1 - margin) || sb.y + sb.h > H * (1 - margin)) {
      issues.push({ code: "text-safe-area", severity: "warning", node: n.id, message: `Text "${n.id}" breaches the 5% safe area at mid-clip`, hint: "Move the text node inside the safe-area guides." });
    }
  }
  return issues;
}
function sceneDurationShort(scene: SceneDocument): boolean {
  if (!scene.duration) return false;
  let end = 0;
  for (const tr of scene.tracks) for (const k of tr.keys as Array<{ t: number }>) end = Math.max(end, k.t);
  for (const d of scene.dialogue) end = Math.max(end, d.end ?? d.start);
  return end > scene.duration + 0.05;
}
export function summarizeIssues(issues: QAIssue[]): { errors: number; warnings: number; infos: number; passed: boolean } {
  const errors = issues.filter((i) => i.severity === "error").length;
  return { errors, warnings: issues.filter((i) => i.severity === "warning").length, infos: issues.filter((i) => i.severity === "info").length, passed: errors === 0 };
}
export type { PatchOp };

export interface FlashSample { t: number; lum: number; red: number }
/**
 * Photosensitivity lint (WCAG 2.3.1 / Harding-style thresholds, documented):
 * - a "flash" is a luminance swing >= 0.25 (of 0..1) that reverses within 0.5s
 * - ERROR if > 3 flashes occur in any 1-second window
 * - ERROR if > 2 saturated-red flashes (red-ratio swing >= 0.30 with
 *   luminance swing >= 0.15) occur in any 1-second window
 */
export function flashLintFromSamples(samples: FlashSample[]): QAIssue[] {
  const issues: QAIssue[] = [];
  if (samples.length < 3) return issues;
  const findFlashes = (series: number[], threshold: number, lumThreshold: number): number[] => {
    const times: number[] = [];
    for (let i = 1; i < samples.length; i++) {
      const d = series[i]! - series[i - 1]!;
      if (Math.abs(d) < threshold) continue;
      if (Math.abs(samples[i]!.lum - samples[i - 1]!.lum) < lumThreshold) continue;
      const from = series[i - 1]!;
      // reversal: series returns near `from` within 0.5s
      for (let j = i + 1; j < samples.length && samples[j]!.t - samples[i]!.t <= 0.5; j++) {
        if (Math.abs(series[j]! - from) <= threshold * 0.4) { times.push(samples[i]!.t); break; }
      }
    }
    return times;
  };
  const maxInWindow = (times: number[], windowSec: number): { count: number; start: number } => {
    let best = { count: 0, start: 0 };
    for (let i = 0; i < times.length; i++) {
      let c = 0;
      for (let j = i; j < times.length && times[j]! - times[i]! <= windowSec; j++) c++;
      if (c > best.count) best = { count: c, start: times[i]! };
    }
    return best;
  };
  const lumFlashes = findFlashes(samples.map((x) => x.lum), 0.25, 0.25);
  const lumWindow = maxInWindow(lumFlashes, 1.0);
  if (lumWindow.count > 3) {
    issues.push({
      code: "photosensitive-flash", severity: "error",
      message: `${lumWindow.count} luminance flashes in 1s starting at ${lumWindow.start.toFixed(1)}s (limit: >3/s)`,
      timeRange: { start: lumWindow.start, end: lumWindow.start + 1 },
      hint: "Reduce strobing: limit full-screen luminance swings to <=3 per second, soften overlay flashes (opacity <0.5), or slow the pulse rate.",
    });
  }
  const redFlashes = findFlashes(samples.map((x) => x.red), 0.3, 0.15);
  const redWindow = maxInWindow(redFlashes, 1.0);
  if (redWindow.count > 2) {
    issues.push({
      code: "photosensitive-red-flash", severity: "error",
      message: `${redWindow.count} saturated-red flashes in 1s starting at ${redWindow.start.toFixed(1)}s (limit: >2/s)`,
      timeRange: { start: redWindow.start, end: redWindow.start + 1 },
      hint: "Avoid saturated red full-screen flashing; desaturate or slow the effect to <=2 flashes per second.",
    });
  }
  return issues;
}
export function flashLintScene(scene: SceneDocument, opts: { fps?: number; width?: number; height?: number; maxSamples?: number } = {}): QAIssue[] {
  const fps = opts.fps ?? scene.settings.fps;
  const width = opts.width ?? Math.min(320, scene.settings.width);
  const height = opts.height ?? Math.min(320, scene.settings.height);
  const duration = Math.max(0.1, sceneEnd(scene));
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const step = Math.max(1, Math.ceil(totalFrames / (opts.maxSamples ?? 600)));
  const samples: FlashSample[] = [];
  for (let f = 0; f <= totalFrames; f += step) {
    const t = f / fps;
    const fs = renderFrame(scene, t);
    const raw = canvasToRaw(renderFrameToCanvas(fs, { width, height }));
    let lumSum = 0, redSum = 0, n = 0;
    for (let i = 0; i < raw.length; i += 4 * 16) {
      const r = raw[i]! / 255, g = raw[i + 1]! / 255, b = raw[i + 2]! / 255;
      lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      redSum += r;
      n++;
    }
    samples.push({ t, lum: n ? lumSum / n : 0, red: n ? redSum / n : 0 });
  }
  return flashLintFromSamples(samples);
}
