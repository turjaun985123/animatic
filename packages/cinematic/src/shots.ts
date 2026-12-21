/**
 * Shot grammar + animatic gate (v4 P6).
 *
 * `planShots` turns a scene skeleton (subjects with ground positions/heights,
 * dialogue lines, optional beats, frame size, duration) into a deterministic
 * shot list with camera keys and cut markers, following a small explicit
 * grammar:
 *  - cuts at dialogue boundaries and beats; segments shorter than
 *    `minShotSec` are coalesced into their neighbours;
 *  - a speaking subject gets a `medium`; a long take (>= 3.2 s) pushes into a
 *    `close-up` at 55% of the segment; a short line immediately answering a
 *    different speaker is a `close-up` reaction;
 *  - line-free stretches are `wide` (>= 3 subjects) or `two-shot` (2);
 *    explicit insert beats become `insert` shots on the beat subject/prop.
 * Camera framing is computed from subject heights (zoom scales the subject
 * to a fixed fraction of frame height per shot kind) with hard cuts (keys
 * one frame apart at boundaries).
 *
 * `evaluateAnimaticGate` checks a plan against the spec: dialogue coverage
 * (every line covered by a shot that frames its speaker), shot tiling,
 * minimum shot durations, framing and camera bounds. It is the gate a scene
 * must pass before an animatic is treated as shootable.
 */
import { scalarTrack, type Track } from "@animatic/core";

export type ShotKind = "wide" | "two-shot" | "medium" | "close-up" | "over-shoulder" | "insert";

export interface ShotSubjectSpec { id: string; x: number; y: number; height?: number }
export interface ShotLineSpec { id: string; character: string; start: number; end: number }
export interface ShotBeatSpec { t: number; kind?: "insert" | "wide" | "two-shot"; subjectId?: string }

export interface ShotPlanSpec {
  width: number;
  height: number;
  duration: number;
  fps?: number;
  cameraId?: string;
  subjects: ShotSubjectSpec[];
  lines?: ShotLineSpec[];
  beats?: ShotBeatSpec[];
  minShotSec?: number;
}

export interface PlannedShot {
  id: string;
  kind: ShotKind;
  start: number;
  end: number;
  subjectIds: string[];
  focalSubjectId?: string;
  camera: { x: number; y: number; zoom: number };
}

export interface ShotPlan {
  shots: PlannedShot[];
  tracks: Track[];
  markers: Array<{ name: string; t: number }>;
}

export interface AnimaticGateIssue { code: string; severity: "error" | "warning" | "info"; message: string; fix: string }
export interface AnimaticGateReport {
  pass: boolean;
  coveragePct: number;
  issues: AnimaticGateIssue[];
  shotCount: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

interface Segment { start: number; end: number; line?: ShotLineSpec; beat?: ShotBeatSpec }

function cameraFor(
  kind: ShotKind,
  focal: ShotSubjectSpec[],
  spec: ShotPlanSpec,
): { x: number; y: number; zoom: number } {
  const W = spec.width, H = spec.height;
  const defH = H * 0.45;
  const hs = focal.map((s) => s.height ?? defH);
  const maxH = Math.max(...hs, 1);
  const meanX = focal.reduce((sum, s) => sum + s.x, 0) / focal.length;
  const meanGroundY = focal.reduce((sum, s) => sum + s.y, 0) / focal.length;
  let zoom: number;
  let cy = meanGroundY - H * 0.3;
  if (kind === "close-up") {
    zoom = clamp((H * 0.95) / maxH, 0.8, 3.4);
    cy = meanGroundY - maxH * 0.78;
  } else if (kind === "medium" || kind === "over-shoulder") {
    zoom = clamp((H * 0.62) / maxH, 0.7, 3.2);
  } else if (kind === "insert") {
    zoom = 2.4;
    cy = meanGroundY - maxH * 0.5;
  } else if (kind === "two-shot") {
    zoom = clamp((H * 0.5) / maxH, 0.6, 2.2);
  } else {
    // wide: fit the spread of subjects across ~80% of frame width
    const xs = focal.map((s) => s.x);
    const span = Math.max(...xs) - Math.min(...xs) + maxH * 0.8;
    zoom = clamp((W * 0.8) / Math.max(span, 1), 0.55, 1.05);
  }
  return {
    x: round2(clamp(meanX, 0, W)),
    y: round2(clamp(cy, H * 0.15, H * 0.9)),
    zoom: round2(zoom),
  };
}

export function planShots(spec: ShotPlanSpec): ShotPlan {
  const duration = Math.max(0.1, spec.duration);
  const fps = Math.max(1, spec.fps ?? 30);
  const minShot = Math.max(0.2, spec.minShotSec ?? 1.0);
  const cameraId = spec.cameraId ?? "camera";
  const subjects = spec.subjects;
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const lines = (spec.lines ?? [])
    .map((l) => ({ ...l, start: clamp(l.start, 0, duration), end: clamp(l.end, 0, duration) }))
    .filter((l) => l.end > l.start)
    .sort((a, b) => a.start - b.start);
  const beats = (spec.beats ?? []).filter((b) => b.t >= 0 && b.t < duration).sort((a, b) => a.t - b.t);

  // 1) cut points at line boundaries and beats
  const cuts = new Set<number>([0, duration]);
  for (const l of lines) { cuts.add(l.start); cuts.add(l.end); }
  for (const b of beats) cuts.add(b.t);
  const sorted = [...cuts].sort((a, b) => a - b);

  // 2) coalesce segments shorter than minShotSec into a neighbour
  // (insert-beat segments are exempt: inserts may legitimately be short).
  const insertStarts = new Set(beats.filter((b) => b.kind === "insert").map((b) => b.t));
  const segments: Segment[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const start = sorted[i]!, end = sorted[i + 1]!;
    if (end - start > 0) segments.push({ start, end });
  }
  let merged = true;
  while (merged && segments.length > 1) {
    merged = false;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg.end - seg.start >= minShot || insertStarts.has(seg.start)) continue;
      if (i > 0) {
        segments[i - 1]!.end = seg.end;
        segments.splice(i, 1);
      } else {
        segments[1]!.start = seg.start;
        segments.splice(0, 1);
      }
      merged = true;
      break;
    }
  }
  if (!segments.length) segments.push({ start: 0, end: duration });

  // 3) classify each segment (and split long speaker takes)
  const raw: Array<{ start: number; end: number; kind: ShotKind; focalIds: string[]; focal?: string }> = [];
  let prevSpeaker: string | undefined;
  for (const seg of segments) {
    const mid = (seg.start + seg.end) / 2;
    const line = lines.find((l) => mid >= l.start && mid < l.end);
    const beat = beats.find((b) => b.t >= seg.start && b.t < seg.end && b.kind) ?? beats.find((b) => b.t === seg.start);
    const dur = seg.end - seg.start;
    if (beat?.kind === "insert" && beat.subjectId) {
      raw.push({ start: seg.start, end: seg.end, kind: "insert", focalIds: [beat.subjectId], focal: beat.subjectId });
      continue;
    }
    if (line && byId.has(line.character)) {
      const speaker = line.character;
      const isReaction = prevSpeaker !== undefined && prevSpeaker !== speaker && dur < 1.6;
      if (dur >= 3.2 && !isReaction) {
        const cut = seg.start + dur * 0.55;
        raw.push({ start: seg.start, end: cut, kind: "medium", focalIds: [speaker], focal: speaker });
        raw.push({ start: cut, end: seg.end, kind: "close-up", focalIds: [speaker], focal: speaker });
      } else {
        raw.push({
          start: seg.start, end: seg.end,
          kind: isReaction ? "close-up" : "medium",
          focalIds: [speaker], focal: speaker,
        });
      }
      prevSpeaker = speaker;
    } else if (beat?.kind === "wide" || beat?.kind === "two-shot") {
      const ids = subjects.map((s) => s.id);
      raw.push({ start: seg.start, end: seg.end, kind: beat.kind, focalIds: ids });
    } else if (subjects.length >= 3) {
      raw.push({ start: seg.start, end: seg.end, kind: "wide", focalIds: subjects.map((s) => s.id) });
    } else if (subjects.length === 2) {
      raw.push({ start: seg.start, end: seg.end, kind: "two-shot", focalIds: subjects.map((s) => s.id) });
    } else if (subjects.length === 1) {
      raw.push({ start: seg.start, end: seg.end, kind: "wide", focalIds: [subjects[0]!.id] });
    } else {
      raw.push({ start: seg.start, end: seg.end, kind: "wide", focalIds: [] });
    }
  }

  // 4) materialize shots with cameras; empty-subject shots park at frame centre
  const shots: PlannedShot[] = raw.map((r, i) => {
    const focalSpecs = r.focalIds.map((id) => byId.get(id)).filter((s): s is ShotSubjectSpec => !!s);
    const specs = focalSpecs.length ? focalSpecs : subjects;
    const camera = specs.length
      ? cameraFor(r.kind, specs, spec)
      : { x: round2(spec.width / 2), y: round2(spec.height / 2), zoom: 1 };
    return {
      id: `shot-${i + 1}`,
      kind: r.kind,
      start: round2(r.start),
      end: round2(r.end),
      subjectIds: r.focalIds,
      ...(r.focal ? { focalSubjectId: r.focal } : {}),
      camera,
    };
  });

  // 5) camera tracks with one-frame cuts at boundaries
  const frame = 1 / fps;
  const kx: Array<{ t: number; v: number }> = [];
  const ky: Array<{ t: number; v: number }> = [];
  const kz: Array<{ t: number; v: number }> = [];
  shots.forEach((shot, i) => {
    if (i > 0) {
      const prev = shots[i - 1]!.camera;
      kx.push({ t: round2(Math.max(0, shot.start - frame)), v: prev.x });
      ky.push({ t: round2(Math.max(0, shot.start - frame)), v: prev.y });
      kz.push({ t: round2(Math.max(0, shot.start - frame)), v: prev.zoom });
    }
    kx.push({ t: shot.start, v: shot.camera.x });
    ky.push({ t: shot.start, v: shot.camera.y });
    kz.push({ t: shot.start, v: shot.camera.zoom });
  });
  const last = shots[shots.length - 1];
  if (last) {
    kx.push({ t: round2(duration), v: last.camera.x });
    ky.push({ t: round2(duration), v: last.camera.y });
    kz.push({ t: round2(duration), v: last.camera.zoom });
  }
  const tracks: Track[] = shots.length
    ? [
        scalarTrack(`${cameraId}.x`, kx) as unknown as Track,
        scalarTrack(`${cameraId}.y`, ky) as unknown as Track,
        scalarTrack(`${cameraId}.zoom`, kz) as unknown as Track,
      ]
    : [];

  return {
    shots,
    tracks,
    markers: shots.map((s) => ({ name: `${s.id}-${s.kind}`, t: s.start })),
  };
}

export function evaluateAnimaticGate(spec: ShotPlanSpec, plan: ShotPlan): AnimaticGateReport {
  const issues: AnimaticGateIssue[] = [];
  const duration = spec.duration;
  const minShot = Math.max(0.2, spec.minShotSec ?? 1.0);
  const lines = (spec.lines ?? []).filter((l) => l.end > l.start);

  // SG003 tiling
  let cursor = 0;
  for (const shot of plan.shots) {
    if (Math.abs(shot.start - cursor) > 0.011) {
      issues.push({ code: "SG003", severity: "error", message: `Shot timeline does not tile: gap/overlap at ${cursor.toFixed(2)}s before ${shot.id}.`, fix: "Re-plan shots with planShots so shots partition the full duration." });
    }
    cursor = shot.end;
    const min = shot.kind === "insert" ? 0.4 : minShot;
    if (shot.end - shot.start < min - 1e-9) {
      issues.push({ code: "SG002", severity: "error", message: `${shot.id} (${shot.kind}) is only ${(shot.end - shot.start).toFixed(2)}s (< ${min.toFixed(2)}s minimum).`, fix: "Merge short shots into neighbours or lengthen the beat before applying." });
    }
    if (shot.camera.zoom < 0.55 || shot.camera.zoom > 3.4 || shot.camera.x < -spec.width * 0.1 || shot.camera.x > spec.width * 1.1) {
      issues.push({ code: "SG005", severity: "warning", message: `${shot.id} camera is out of bounds (zoom ${shot.camera.zoom}, x ${shot.camera.x}).`, fix: "Keep zoom within 0.55-3.4 and the camera centre near the frame." });
    }
    if (shot.end - shot.start > 8) {
      issues.push({ code: "SG006", severity: "info", message: `${shot.id} holds for ${(shot.end - shot.start).toFixed(1)}s without a cut.`, fix: "Consider a push-in (medium -> close-up) or a reaction cut inside long takes." });
    }
  }
  if (plan.shots.length && Math.abs(cursor - duration) > 0.011) {
    issues.push({ code: "SG003", severity: "error", message: `Shots end at ${cursor.toFixed(2)}s but scene duration is ${duration.toFixed(2)}s.`, fix: "Extend the final shot to the scene end." });
  }
  if (!plan.shots.length) {
    issues.push({ code: "SG003", severity: "error", message: "No shots planned.", fix: "planShots requires at least one subject or an explicit beat." });
  }

  // SG001 coverage (interval-based: a line may span a medium -> close-up
  // push-in, so coverage means speaker-framing shots tile the whole line)
  // + SG004 framing.
  let covered = 0;
  for (const line of lines) {
    const overlapping = plan.shots.filter((s) => s.end > line.start && s.start < line.end);
    let framedLen = 0;
    for (const s of plan.shots) {
      if (!s.subjectIds.includes(line.character)) continue;
      framedLen += Math.max(0, Math.min(line.end, s.end) - Math.max(line.start, s.start));
    }
    if (framedLen >= (line.end - line.start) - 0.011) {
      covered++;
    } else {
      issues.push({ code: "SG001", severity: "error", message: `Dialogue line "${line.id}" (${line.character}, ${line.start.toFixed(2)}-${line.end.toFixed(2)}s) is not covered by shots framing its speaker.`, fix: "Add cuts at line boundaries so each line sits inside shots that include its speaker." });
    }
    const wrongFocal = overlapping.find((s) => (s.kind === "medium" || s.kind === "close-up") && s.focalSubjectId && s.focalSubjectId !== line.character);
    if (wrongFocal) {
      issues.push({ code: "SG004", severity: "warning", message: `Line "${line.id}" (${line.character}) plays partly in ${wrongFocal.id} framed on ${wrongFocal.focalSubjectId}.`, fix: "Cut to a speaker shot (medium/close-up) or a group shot that includes the speaker." });
    }
  }
  const coveragePct = lines.length ? Math.round((covered / lines.length) * 1000) / 10 : 100;
  return {
    pass: !issues.some((i) => i.severity === "error"),
    coveragePct,
    issues,
    shotCount: plan.shots.length,
  };
}
