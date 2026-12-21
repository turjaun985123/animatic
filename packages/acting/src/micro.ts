/**
 * Micro-performance (v4 P4): seeded, additive "idle life" layer that makes a
 * held pose feel performed rather than frozen — lognormal blinks, breath-sway
 * of torso/head/hips, lagged arm/hand settle, gentle gaze drift (or a locked
 * gaze target), optional emotion hold, and thought beats during dialogue
 * pauses. Bone tracks resolve through the character's rig *roles* so renamed
 * bones (autorig, Part-Kit builds) are targeted correctly instead of the
 * standard `upperArm_L.rot`-style names. Bone-rotation tracks are additive
 * with zero-valued endpoints, so they layer over authored actions and never
 * leave a held offset after the window. Fully deterministic per seed.
 */
import { Mulberry32, SimplexNoise, deg, scalarTrack, type SceneDocument, type Track } from "@animatic/core";
import { gazeTracks } from "@animatic/motion";
import { blinkTracks3 } from "./blink.js";
import { emotionTracks3, thoughtBeats, type PauseWindow, type Subtext } from "./face3.js";

export type { PauseWindow };

export interface MicroBones {
  torso?: string; hips?: string; head?: string;
  upperArm_L?: string; upperArm_R?: string; forearm_L?: string; forearm_R?: string;
  hand_L?: string; hand_R?: string;
}

const DEFAULT_BONES: Required<MicroBones> = {
  torso: "torso", hips: "hips", head: "head",
  upperArm_L: "upperArm_L", upperArm_R: "upperArm_R",
  forearm_L: "forearm_L", forearm_R: "forearm_R", hand_L: "hand_L", hand_R: "hand_R",
};

/**
 * Resolve role names to actual bone names. When the character supplies a role
 * map, a missing role means the rig has no such bone (skipped); the standard
 * names are only used for role-less calls (tests / ad-hoc generation).
 */
export function resolveMicroBones(roles: Record<string, string | undefined> = {}): MicroBones {
  const empty = !Object.values(roles).some((v) => typeof v === "string" && v.length > 0);
  const pick = (key: string, fallback: string): string | undefined =>
    roles[key] ?? (empty ? fallback : undefined);
  return {
    torso: roles["torso"] ?? roles["spine"] ?? roles["chest"] ?? (empty ? DEFAULT_BONES.torso : undefined),
    hips: pick("hips", DEFAULT_BONES.hips),
    head: roles["head"] ?? roles["neck"] ?? (empty ? DEFAULT_BONES.head : undefined),
    upperArm_L: pick("upperArm_L", DEFAULT_BONES.upperArm_L),
    upperArm_R: pick("upperArm_R", DEFAULT_BONES.upperArm_R),
    forearm_L: pick("forearm_L", DEFAULT_BONES.forearm_L),
    forearm_R: pick("forearm_R", DEFAULT_BONES.forearm_R),
    hand_L: pick("hand_L", DEFAULT_BONES.hand_L),
    hand_R: pick("hand_R", DEFAULT_BONES.hand_R),
  };
}

/** Dialogue gaps (>= minGap) for one character inside [from, to], as pause windows for thought beats. */
export function dialoguePauses(
  scene: Pick<SceneDocument, "dialogue">,
  charId: string,
  range: { from?: number; to?: number; minGap?: number } = {},
): PauseWindow[] {
  const from = range.from ?? 0;
  const to = range.to ?? Number.POSITIVE_INFINITY;
  const minGap = range.minGap ?? 0.8;
  const lines = scene.dialogue
    .filter((d) => d.character === charId)
    .map((d) => ({ start: d.start, end: d.end ?? d.start }))
    .sort((a, b) => a.start - b.start);
  const pauses: PauseWindow[] = [];
  let cursor = from;
  for (const line of lines) {
    const s = Math.max(from, line.start);
    const e = Math.min(to, line.end);
    if (s < e) {
      if (s - cursor >= minGap) pauses.push({ t: cursor, duration: s - cursor });
      cursor = Math.max(cursor, e);
    }
  }
  if (Number.isFinite(to) && to - cursor >= minGap) pauses.push({ t: cursor, duration: to - cursor });
  return pauses;
}

export interface MicroPerformanceOptions {
  at?: number;
  duration?: number;
  fps?: number;
  seed?: number | string;
  /** Overall micro-motion amplitude (0..2, default 1). */
  intensity?: number;
  /** Optional emotion hold (any EMOTIONS16 name) applied across the window. */
  emotion?: string;
  subtext?: Subtext;
  /** Normalized gaze keys (absolute times); takes precedence over drift. */
  gazeTargets?: Array<{ t: number; x: number; y: number }>;
  /** "drift" (default) seeds gentle gaze wander; "none" leaves gaze untouched. */
  gazeMode?: "drift" | "none";
  /** Absolute dialogue-pause windows that receive thought beats. */
  pauses?: PauseWindow[];
  includeBlink?: boolean;
}

function smoothstep(a: number, b: number, x: number): number {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

export function microPerformanceTracks(
  charId: string,
  roles: Record<string, string | undefined> = {},
  opts: MicroPerformanceOptions = {},
): Track[] {
  const at = Math.max(0, opts.at ?? 0);
  const duration = Math.max(0.1, opts.duration ?? 4);
  const end = at + duration;
  const fps = Math.max(1, opts.fps ?? 30);
  const intensity = Math.max(0, Math.min(2, opts.intensity ?? 1));
  const seed = opts.seed ?? 1;
  const bones = resolveMicroBones(roles);
  const noise = new SimplexNoise(seed);
  const tracks: Track[] = [];

  // --- additive bone life: breath, sway and lagged settle (zero at both ends) ---
  const env = (t: number): number => {
    const u = (t - at) / duration;
    return smoothstep(0, 0.08, u) * smoothstep(1, 0.92, u);
  };
  const breathPhase = (t: number) => 2 * Math.PI * 0.22 * (t - at);
  const boneSpecs: Array<{ bone?: string; amp: number; fn: (t: number) => number }> = [
    { bone: bones.torso, amp: 1.15, fn: (t) => Math.sin(breathPhase(t)) },
    { bone: bones.head, amp: 0.7, fn: (t) => Math.sin(breathPhase(t) - 0.35) + 0.5 * noise.noise1D(t * 0.35, 51) },
    { bone: bones.hips, amp: 0.7, fn: (t) => Math.sin(2 * Math.PI * 0.09 * (t - at) + 1.3) },
    { bone: bones.upperArm_L, amp: 0.9, fn: (t) => Math.sin(2 * Math.PI * 0.11 * (t - at)) + 0.45 * noise.noise1D(t * 0.3, 11) },
    { bone: bones.upperArm_R, amp: 0.9, fn: (t) => Math.sin(2 * Math.PI * 0.11 * (t - at) + 0.7) + 0.45 * noise.noise1D(t * 0.3, 23) },
    { bone: bones.forearm_L, amp: 0.45, fn: (t) => Math.sin(2 * Math.PI * 0.11 * (t - at) + 0.45) },
    { bone: bones.forearm_R, amp: 0.45, fn: (t) => Math.sin(2 * Math.PI * 0.11 * (t - at) + 1.15) },
    { bone: bones.hand_L, amp: 1.6, fn: (t) => Math.sin(2 * Math.PI * 0.13 * (t - at) + 0.9) },
    { bone: bones.hand_R, amp: 1.6, fn: (t) => Math.sin(2 * Math.PI * 0.13 * (t - at) + 1.6) },
  ];
  const n = Math.max(2, Math.min(4000, Math.round(duration * fps)));
  for (const spec of boneSpecs) {
    if (!spec.bone) continue;
    const keys: Array<{ t: number; v: number }> = [];
    for (let i = 0; i <= n; i++) {
      const t = at + (duration * i) / n;
      keys.push({ t, v: deg(spec.amp) * intensity * env(t) * spec.fn(t) });
    }
    tracks.push(scalarTrack(`${charId}.${spec.bone}.rot`, keys, { blend: "additive" }) as unknown as Track);
  }

  // --- blinks (lognormal model, shifted into the window) ---
  if (opts.includeBlink !== false) {
    for (const tr of blinkTracks3(charId, duration, seed, { fps })) {
      tracks.push({
        ...tr,
        keys: (tr.keys as Array<{ t: number; v: number }>).map((k) => ({ ...k, t: k.t + at })),
      } as Track);
    }
  }

  // --- optional emotion hold across the window ---
  if (opts.emotion) {
    tracks.push(...emotionTracks3(charId, opts.emotion, {
      at, duration, intensity,
      ...(opts.subtext ? { subtext: opts.subtext } : {}),
    }));
  }

  // --- gaze: explicit targets win, else seeded drift ---
  if (opts.gazeTargets?.length) {
    tracks.push(...gazeTracks(charId, opts.gazeTargets));
  } else if (opts.gazeMode !== "none" && intensity > 0) {
    const rand = new Mulberry32(`${seed}:micro-gaze`);
    const targets: Array<{ t: number; x: number; y: number }> = [{ t: at, x: 0, y: 0 }];
    let gt = at + 0.6;
    while (gt < end) {
      targets.push({
        t: gt,
        x: Math.max(-1, Math.min(1, rand.range(-0.8, 0.8) * intensity)),
        y: Math.max(-1, Math.min(1, rand.range(-0.35, 0.35) * intensity)),
      });
      gt += rand.range(0.7, 2.2);
    }
    tracks.push(...gazeTracks(charId, targets));
  }

  // --- thought beats during pauses (appended last so they win inside pauses) ---
  const pauses = (opts.pauses ?? []).filter((p) => p.t + p.duration > at && p.t < end);
  if (pauses.length) {
    for (const tr of thoughtBeats(charId, pauses)) {
      const keys = tr.keys as Array<{ t: number; v: number }>;
      // Guard the sampled-channel "upcoming holds initial" rule: start at 0.
      const fixed = keys.length && keys[0]!.t > at ? [{ t: at, v: 0 }, ...keys] : keys;
      tracks.push({ ...tr, keys: fixed } as Track);
    }
  }

  return tracks;
}
