// Per-shot audio mix: Kokoro dialogue, procedural score, ambience and SFX.
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { generateMusic, wind, rain, roomTone, synthSfx, footstepSfx, mixdown, measureLoudness, type MixTrack, type MusicMood } from "@animatic/audio";
import { decodeAudioFile, encodeWav } from "@animatic/lipsync";

export interface WordTiming { w: string; s: number; e: number }
export interface LineTiming {
  id: string; shot: string; who: string; text: string; emotion: string; voiceOver: boolean;
  file: string; speed: number; start: number; end: number; duration: number;
  words: WordTiming[]; alignSource: string;
}
export interface TimingFile {
  engine: { voice: string; alignment: string };
  lines: Record<string, LineTiming>;
  shots: Record<string, { duration: number; dialogueEnd: number }>;
  problems: string[];
}

type ShotSound = {
  ambience?: string[]; musicGainDb?: number; silence?: [number, number];
  sfx?: Array<{ kind: string; at?: number; gainDb?: number; freq?: number; surface?: string; seed?: string }>;
};

export function shotDialogue(timing: TimingFile, shotId: string): LineTiming[] {
  return Object.values(timing.lines).filter((l) => l.shot === shotId).sort((a, b) => a.start - b.start);
}

function ambience(kind: string, dur: number, seed: string, shotDur: number): MixTrack[] {
  const d = dur + 0.6;
  const fadeOut = Math.min(0.9, shotDur * 0.3);
  const mk = (id: string, audio: ReturnType<typeof wind>, gainDb: number, eq?: MixTrack["eq"]): MixTrack => ({
    id, audio, start: 0, gainDb, fadeIn: 0.12, fadeOut, ...(eq ? { eq } : {}),
  });
  switch (kind) {
    case "wind": return [mk("wind", wind({ duration: d, strength: 0.55, seed }), -19)];
    case "waves": return [mk("waves", wind({ duration: d, strength: 0.35, seed }), -16, [{ type: "lowpass", freq: 750 }])];
    case "rain": return [mk("rain", rain({ duration: d, seed }), -19)];
    case "room": return [mk("room", roomTone({ duration: d, seed }), -27)];
    case "machine": return [
      mk("room", roomTone({ duration: d, seed }), -28),
      mk("hum", wind({ duration: d, strength: 0.5, seed: seed + "h" }), -22, [{ type: "lowpass", freq: 170 }]),
      { id: "humTone", audio: synthSfx("impact", { freq: 46, seed: seed + "t" }), start: 0, gainDb: -46, fadeOut: 0.4 },
    ];
    case "underwater": return [
      mk("uw", wind({ duration: d, strength: 0.55, seed }), -16, [{ type: "lowpass", freq: 280 }]),
      mk("uwRoom", roomTone({ duration: d, seed: seed + "r" }), -27),
    ];
    case "rushing": return [mk("rush", wind({ duration: d, strength: 1.0, seed }), -16, [{ type: "lowpass", freq: 1200 }])];
    case "storm": return [
      mk("stormWind", wind({ duration: d, strength: 1.1, seed }), -13),
      mk("stormRain", rain({ duration: d, seed: seed + "r" }), -18),
    ];
    case "calm-sea": return [mk("calm", wind({ duration: d, strength: 0.22, seed }), -22, [{ type: "lowpass", freq: 900 }])];
    default: return [];
  }
}

export async function buildShotAudio(
  projectDir: string, outDir: string, shot: { id: string; duration: number; sound?: ShotSound; music?: MusicMood; bpm?: number },
  sceneMusic: MusicMood | undefined, bpm: number | undefined, timing: TimingFile,
): Promise<{ path: string; rel: string; lufs: number; lines: number }> {
  const sd: ShotSound = shot.sound ?? {};
  const dur = shot.duration;
  const tracks: MixTrack[] = [];

  // Dialogue (Kokoro WAVs scheduled by tools/voice.py).
  const lines = shotDialogue(timing, shot.id);
  const dlgTracks: MixTrack[] = [];
  for (const ln of lines) {
    const audio = await decodeAudioFile(resolve(projectDir, ln.file));
    dlgTracks.push({ id: ln.id, audio, start: ln.start, gainDb: ln.who === "elias" ? -1.5 : -2.0, pan: ln.who === "elias" ? 0.08 : -0.05, fadeIn: 0.01, fadeOut: 0.03 });
  }
  tracks.push(...dlgTracks);
  let sidechain: MixTrack["duck"];
  if (dlgTracks.length) {
    const dlgMix = mixdown(dlgTracks);
    sidechain = { sidechain: { samples: dlgMix.samples, sampleRate: dlgMix.sampleRate, channelCount: 1, duration: dlgMix.duration }, sidechainStart: 0, thresholdDb: -32, ratio: 7, attackMs: 12, releaseMs: 180, maxReductionDb: 10 };
  }

  // Procedural score.
  const mood = (shot.music ?? sceneMusic) as MusicMood | undefined;
  if (mood && sd.musicGainDb !== undefined) {
    const m = generateMusic({ mood, bpm: shot.bpm ?? bpm ?? 88, duration: dur + 0.8, seed: `${shot.id}-${mood}`, key: "D", drums: mood === "tense" || mood === "excited" || mood === "happy" });
    const base = sd.musicGainDb;
    const auto: Array<{ t: number; gainDb: number }> = [];
    if (sd.silence) {
      const [s0, s1] = sd.silence;
      auto.push({ t: 0, gainDb: base }, { t: Math.max(0, s0 - 0.08), gainDb: base }, { t: s0, gainDb: -70 }, { t: s1, gainDb: -70 }, { t: s1 + 0.25, gainDb: base });
    }
    // Gentle fade-out at the shot end so cuts do not click.
    auto.push({ t: Math.max(0.1, dur - 0.7), gainDb: base }, { t: dur, gainDb: base - 5 });
    tracks.push({
      id: "music", audio: m.audio, start: 0, gainDb: base, fadeIn: 0.18, fadeOut: Math.min(0.8, dur * 0.25),
      automation: auto.length ? auto : undefined, ...(sidechain ? { duck: { ...sidechain, maxReductionDb: sd.silence ? 0.01 : 6 } } : {}),
    });
  }

  // Ambience layers.
  for (const kind of sd.ambience ?? []) tracks.push(...ambience(kind, dur, `${shot.id}-${kind}`, dur));

  // SFX hits.
  let si = 0;
  for (const s of sd.sfx ?? []) {
    const audio = s.kind === "footstep"
      ? footstepSfx((s.surface ?? "stone") as never, { seed: s.seed ?? `${shot.id}-f${si}` })
      : synthSfx(s.kind as never, { seed: s.seed ?? `${shot.id}-${si}`, freq: s.freq });
    tracks.push({ id: `sfx${si}`, audio, start: s.at ?? 0, gainDb: s.gainDb ?? -12, fadeIn: 0.005, fadeOut: 0.05 });
    si++;
  }

  // Silence block (hard mute everything except sfx) for the one-second beat in 08B.
  if (sd.silence) {
    const [s0, s1] = sd.silence;
    for (const tr of tracks) {
      if (tr.id.startsWith("sfx") || tr.id.startsWith("L")) continue;
      if (!tr.automation) {
        const g = tr.gainDb ?? 0;
        tr.automation = [{ t: 0, gainDb: g }, { t: Math.max(0, s0 - 0.08), gainDb: g }, { t: s0, gainDb: -90 }, { t: s1, gainDb: -90 }, { t: s1 + 0.2, gainDb: g }];
      }
    }
  }

  if (!tracks.length) {
    // Silent shot: still write a tiny silent WAV so the mux step is uniform.
    const sr = 44100;
    const silent = new Float32Array(Math.max(1, Math.round(dur * sr)));
    const rel = `out/audio/${shot.id}.wav`;
    await mkdir(join(outDir, "audio"), { recursive: true });
    await writeFile(join(projectDir, rel), encodeWav({ samples: silent, sampleRate: sr }));
    return { path: join(projectDir, rel), rel, lufs: -Infinity, lines: lines.length };
  }

  const mixed = mixdown(tracks);
  const want = Math.round(dur * mixed.sampleRate);
  const samples = new Float32Array(want);
  samples.set(mixed.samples.subarray(0, Math.min(want, mixed.samples.length)));
  // Trim to shot duration with tiny edge fades.
  const edge = Math.round(0.02 * mixed.sampleRate);
  for (let i = 0; i < edge && i < samples.length; i++) {
    samples[i]! *= i / edge;
    samples[samples.length - 1 - i]! *= i / edge;
  }
  const report = measureLoudness(samples, mixed.sampleRate);
  const rel = `out/audio/${shot.id}.wav`;
  await mkdir(join(outDir, "audio"), { recursive: true });
  await writeFile(join(projectDir, rel), encodeWav({ samples, sampleRate: mixed.sampleRate }));
  return { path: join(projectDir, rel), rel, lufs: report.integratedLufs, lines: lines.length };
}
