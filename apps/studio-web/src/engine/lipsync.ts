import type { VisemeEvent, VisemeSetName } from './types';

interface MouthArtSpec {
  jawOpen: number;
  lipWidth: number;
  lipRound: number;
  teethShow: number;
  tongueShow: number;
}

export const VISEME_9_ART: Record<string, MouthArtSpec> = {
  REST: { jawOpen: 0.02, lipWidth: 0.52, lipRound: 0.05, teethShow: 0.0, tongueShow: 0.0 },
  MBP: { jawOpen: 0.0, lipWidth: 0.44, lipRound: 0.12, teethShow: 0.0, tongueShow: 0.0 },
  FV: { jawOpen: 0.16, lipWidth: 0.58, lipRound: 0.05, teethShow: 0.55, tongueShow: 0.0 },
  TH: { jawOpen: 0.24, lipWidth: 0.58, lipRound: 0.05, teethShow: 0.42, tongueShow: 0.65 },
  CDG: { jawOpen: 0.28, lipWidth: 0.62, lipRound: 0.08, teethShow: 0.5, tongueShow: 0.15 },
  L: { jawOpen: 0.34, lipWidth: 0.58, lipRound: 0.1, teethShow: 0.35, tongueShow: 0.72 },
  EE: { jawOpen: 0.26, lipWidth: 0.92, lipRound: 0.0, teethShow: 0.75, tongueShow: 0.12 },
  AA: { jawOpen: 0.85, lipWidth: 0.68, lipRound: 0.1, teethShow: 0.58, tongueShow: 0.35 },
  OH: { jawOpen: 0.62, lipWidth: 0.32, lipRound: 0.88, teethShow: 0.12, tongueShow: 0.05 },
  OO: { jawOpen: 0.34, lipWidth: 0.22, lipRound: 0.96, teethShow: 0.05, tongueShow: 0.0 },
};

export const VISEME_15_ART: Record<string, MouthArtSpec> = {
  ...VISEME_9_ART,
  PP: { jawOpen: 0.0, lipWidth: 0.4, lipRound: 0.15, teethShow: 0.0, tongueShow: 0.0 },
  FF: { jawOpen: 0.14, lipWidth: 0.56, lipRound: 0.05, teethShow: 0.62, tongueShow: 0.0 },
  SS: { jawOpen: 0.14, lipWidth: 0.72, lipRound: 0.02, teethShow: 0.84, tongueShow: 0.1 },
  DD: { jawOpen: 0.28, lipWidth: 0.6, lipRound: 0.06, teethShow: 0.45, tongueShow: 0.42 },
  KK: { jawOpen: 0.42, lipWidth: 0.58, lipRound: 0.12, teethShow: 0.28, tongueShow: 0.2 },
  CH: { jawOpen: 0.26, lipWidth: 0.42, lipRound: 0.62, teethShow: 0.62, tongueShow: 0.2 },
  NN: { jawOpen: 0.22, lipWidth: 0.58, lipRound: 0.05, teethShow: 0.32, tongueShow: 0.45 },
  RR: { jawOpen: 0.36, lipWidth: 0.42, lipRound: 0.58, teethShow: 0.22, tongueShow: 0.32 },
  UH: { jawOpen: 0.44, lipWidth: 0.52, lipRound: 0.38, teethShow: 0.2, tongueShow: 0.15 },
};

const BN_CHAR_MAP: Record<string, { ph: string; v9: string; v15: string; dur: number }> = {
  'অ': { ph: 'ɔ', v9: 'OH', v15: 'OH', dur: 0.11 },
  'আ': { ph: 'aː', v9: 'AA', v15: 'AA', dur: 0.13 },
  'া': { ph: 'a', v9: 'AA', v15: 'AA', dur: 0.12 },
  'ই': { ph: 'i', v9: 'EE', v15: 'EE', dur: 0.1 },
  'ি': { ph: 'i', v9: 'EE', v15: 'EE', dur: 0.09 },
  'ী': { ph: 'iː', v9: 'EE', v15: 'EE', dur: 0.11 },
  'উ': { ph: 'u', v9: 'OO', v15: 'OO', dur: 0.11 },
  'ু': { ph: 'u', v9: 'OO', v15: 'OO', dur: 0.1 },
  'ূ': { ph: 'uː', v9: 'OO', v15: 'OO', dur: 0.12 },
  'এ': { ph: 'e', v9: 'EE', v15: 'EE', dur: 0.1 },
  'ে': { ph: 'e', v9: 'EE', v15: 'EE', dur: 0.1 },
  'ও': { ph: 'o', v9: 'OH', v15: 'OH', dur: 0.12 },
  'ো': { ph: 'o', v9: 'OH', v15: 'OH', dur: 0.11 },
  'ক': { ph: 'k', v9: 'CDG', v15: 'KK', dur: 0.075 },
  'খ': { ph: 'kʰ', v9: 'CDG', v15: 'KK', dur: 0.085 },
  'গ': { ph: 'g', v9: 'CDG', v15: 'KK', dur: 0.075 },
  'চ': { ph: 'tʃ', v9: 'CDG', v15: 'CH', dur: 0.085 },
  'ছ': { ph: 'tʃʰ', v9: 'CDG', v15: 'CH', dur: 0.085 },
  'জ': { ph: 'dʒ', v9: 'CDG', v15: 'CH', dur: 0.08 },
  'ট': { ph: 'ʈ', v9: 'CDG', v15: 'DD', dur: 0.07 },
  'ড': { ph: 'ɖ', v9: 'CDG', v15: 'DD', dur: 0.075 },
  'ঢ': { ph: 'ɖʰ', v9: 'CDG', v15: 'DD', dur: 0.085 },
  'ত': { ph: 't̪', v9: 'TH', v15: 'DD', dur: 0.07 },
  'থ': { ph: 't̪ʰ', v9: 'TH', v15: 'TH', dur: 0.08 },
  'দ': { ph: 'd̪', v9: 'TH', v15: 'DD', dur: 0.075 },
  'ন': { ph: 'n', v9: 'L', v15: 'NN', dur: 0.07 },
  'প': { ph: 'p', v9: 'MBP', v15: 'PP', dur: 0.075 },
  'ফ': { ph: 'pʰ', v9: 'FV', v15: 'FF', dur: 0.085 },
  'ব': { ph: 'b', v9: 'MBP', v15: 'MBP', dur: 0.075 },
  'ভ': { ph: 'bʰ', v9: 'MBP', v15: 'MBP', dur: 0.085 },
  'ম': { ph: 'm', v9: 'MBP', v15: 'MBP', dur: 0.08 },
  'য': { ph: 'dʒ', v9: 'CDG', v15: 'CH', dur: 0.08 },
  'র': { ph: 'r', v9: 'L', v15: 'RR', dur: 0.065 },
  'ল': { ph: 'l', v9: 'L', v15: 'L', dur: 0.075 },
  'শ': { ph: 'ʃ', v9: 'CDG', v15: 'SS', dur: 0.085 },
  'স': { ph: 's', v9: 'CDG', v15: 'SS', dur: 0.08 },
  'হ': { ph: 'h', v9: 'AA', v15: 'UH', dur: 0.075 },
  'য়': { ph: 'j', v9: 'EE', v15: 'EE', dur: 0.07 },
};

function mapLatinChar(ch: string): { ph: string; v9: string; v15: string; dur: number } {
  const c = ch.toLowerCase();
  if (c === 'a') return { ph: 'æ', v9: 'AA', v15: 'AA', dur: 0.11 };
  if (c === 'e' || c === 'i' || c === 'y') return { ph: 'i', v9: 'EE', v15: 'EE', dur: 0.095 };
  if (c === 'o') return { ph: 'oʊ', v9: 'OH', v15: 'OH', dur: 0.11 };
  if (c === 'u' || c === 'w') return { ph: 'u', v9: 'OO', v15: 'OO', dur: 0.1 };
  if (c === 'm' || c === 'b' || c === 'p') return { ph: c, v9: 'MBP', v15: c === 'p' ? 'PP' : 'MBP', dur: 0.075 };
  if (c === 'f' || c === 'v') return { ph: c, v9: 'FV', v15: 'FF', dur: 0.075 };
  if (c === 'l' || c === 'r') return { ph: c, v9: 'L', v15: c === 'r' ? 'RR' : 'L', dur: 0.07 };
  if (c === 's' || c === 'z') return { ph: c, v9: 'CDG', v15: 'SS', dur: 0.075 };
  if (c === 'k' || c === 'g' || c === 'c') return { ph: c, v9: 'CDG', v15: 'KK', dur: 0.07 };
  if (c === 'n') return { ph: 'n', v9: 'L', v15: 'NN', dur: 0.065 };
  if (c === 't' || c === 'd') return { ph: c, v9: 'TH', v15: 'DD', dur: 0.065 };
  if (c === 'h') return { ph: 'h', v9: 'AA', v15: 'UH', dur: 0.065 };
  return { ph: 'ə', v9: 'UH', v15: 'UH', dur: 0.055 };
}

/** Deterministic G2P -> Phoneme -> Viseme timeline aligned locally with zero cloud deps. */
export function generateVisemeTimeline(
  text: string,
  start: number,
  visemeSet: VisemeSetName = 'vis9'
): { events: VisemeEvent[]; duration: number } {
  const artTable = visemeSet === 'vis15' ? VISEME_15_ART : VISEME_9_ART;
  const events: VisemeEvent[] = [];
  let cursor = start + 0.06;

  // Brief rest anticipation
  events.push({
    t: start,
    end: cursor,
    phoneme: 'sil',
    viseme: 'REST',
    ...artTable.REST,
  });

  const chars = Array.from(text.trim());
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ' ' || ch === '\n') {
      const pause = 0.07;
      events.push({ t: cursor, end: cursor + pause, phoneme: 'sp', viseme: 'REST', ...artTable.REST });
      cursor += pause;
      continue;
    }
    if (/[!?,.;।—-]/.test(ch)) {
      const pause = 0.14;
      events.push({ t: cursor, end: cursor + pause, phoneme: 'pau', viseme: 'REST', ...artTable.REST });
      cursor += pause;
      continue;
    }
    if (ch === '্' || ch === 'ঁ' || ch === 'ং' || ch === '়') continue;

    const spec = BN_CHAR_MAP[ch] ?? (/[a-zA-Z]/.test(ch) ? mapLatinChar(ch) : null);
    if (!spec) continue;
    const visName = visemeSet === 'vis15' ? spec.v15 : spec.v9;
    const art = artTable[visName] ?? artTable.REST;
    const prev = events[events.length - 1];
    // Simple coarticulation merge for identical adjacent visemes
    if (prev && prev.viseme === visName && visName !== 'REST') {
      prev.end += spec.dur * 0.65;
      cursor += spec.dur * 0.65;
    } else {
      events.push({
        t: cursor,
        end: cursor + spec.dur,
        phoneme: spec.ph,
        viseme: visName,
        ...art,
      });
      cursor += spec.dur;
    }
  }

  // Trailing rest close
  events.push({
    t: cursor,
    end: cursor + 0.12,
    phoneme: 'sil',
    viseme: 'REST',
    ...artTable.REST,
  });
  cursor += 0.12;

  return { events, duration: Math.max(0.75, cursor - start) };
}

export function mouthGeometry(viseme: string, setName: VisemeSetName = 'vis9') {
  const table = setName === 'vis15' ? VISEME_15_ART : VISEME_9_ART;
  const art = table[viseme] ?? table.REST;
  return {
    openH: art.jawOpen,
    widthMul: 0.35 + art.lipWidth * 0.65,
    round: art.lipRound,
    teeth: art.teethShow,
    tongue: art.tongueShow,
    closed: viseme === 'REST' || viseme === 'MBP' || viseme === 'PP',
  };
}

let sharedAudioCtx: AudioContext | null = null;

/** Local Web Audio formant synthesizer — mirrors Animatic's offline Bangla/English formant synth! */
export function playFormantLine(events: VisemeEvent[], basePitch = 150, startOffset = 0): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.02;
    const baseT = events[0]?.t ?? 0;

    for (const ev of events) {
      if (ev.viseme === 'REST' || ev.end <= ev.t) continue;
      const relStart = ev.t - baseT - startOffset;
      if (relStart < -0.05) continue;
      const t0 = now + Math.max(0, relStart);
      const dur = Math.max(0.035, ev.end - ev.t);

      // Formant frequencies approximated from viseme class
      const f1 = ev.viseme === 'AA' ? 760 : ev.viseme === 'OH' ? 500 : ev.viseme === 'OO' ? 320 : ev.viseme === 'EE' ? 290 : 420;
      const f2 = ev.viseme === 'AA' ? 1220 : ev.viseme === 'OH' ? 910 : ev.viseme === 'OO' ? 780 : ev.viseme === 'EE' ? 2250 : 1500;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const intonation = 1 + 0.08 * Math.sin(relStart * 4.5);
      osc.frequency.setValueAtTime(basePitch * intonation, t0);

      const filter1 = ctx.createBiquadFilter();
      filter1.type = 'bandpass';
      filter1.frequency.setValueAtTime(f1, t0);
      filter1.Q.value = 4.2;

      const filter2 = ctx.createBiquadFilter();
      filter2.type = 'bandpass';
      filter2.frequency.setValueAtTime(f2, t0);
      filter2.Q.value = 5.5;

      const gain = ctx.createGain();
      const peak = ev.viseme === 'MBP' || ev.viseme === 'PP' ? 0.015 : 0.055 * (0.4 + ev.jawOpen * 0.8);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(filter1);
      osc.connect(filter2);
      filter1.connect(gain);
      filter2.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
  } catch {
    // Audio playback silently ignored when browser blocks autoplay
  }
}
