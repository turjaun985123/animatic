import type { ActionClip, ActionType, EmotionType, SceneDocument } from './types';

export interface CompiledClause {
  raw: string;
  actorId: string;
  actorName: string;
  verb: string;
  action: ActionType;
  manner?: string;
  emotion?: EmotionType;
  connector: 'start' | 'then' | 'while';
  start: number;
  duration: number;
}

export interface MotionPlanResult {
  prompt: string;
  clauses: CompiledClause[];
  newActions: ActionClip[];
  qaClean: boolean;
  warnings: string[];
  matchedVerbs: number;
  tokens: Array<{ word: string; kind: 'actor' | 'verb' | 'manner' | 'connector' | 'other' }>;
}

const VERB_MAP: Record<string, ActionType> = {
  wave: 'wave', waves: 'wave', waving: 'wave', greet: 'wave', greets: 'wave', hello: 'wave',
  walk: 'walk', walks: 'walk', strolling: 'walk', march: 'walk', stroll: 'walk',
  run: 'run', runs: 'run', sprint: 'run', sprints: 'run', dash: 'run',
  sneak: 'sneak', sneaks: 'sneak', tiptoe: 'sneak', creep: 'sneak',
  hop: 'hop', hops: 'hop', skip: 'hop', bounce: 'hop', bounces: 'hop',
  jump: 'jump', jumps: 'jump', leap: 'jump', leaps: 'jump',
  nod: 'nod', nods: 'nod', agree: 'nod', agrees: 'nod',
  shake: 'headShake', disagrees: 'headShake', no: 'headShake',
  shrug: 'shrug', shrugs: 'shrug', dunno: 'shrug',
  point: 'point', points: 'point', indicate: 'point', show: 'point',
  clap: 'clap', claps: 'clap', applaud: 'clap', applauds: 'clap', cheer: 'clap',
  dance: 'dance', dances: 'dance', groove: 'dance', boogie: 'dance', celebrate: 'dance',
  surprise: 'surprisePop', gasp: 'surprisePop', startled: 'surprisePop', pop: 'surprisePop',
  tremble: 'fearShake', shiver: 'fearShake', shakefear: 'fearShake', scare: 'fearShake',
  sit: 'sit', sits: 'sit', crouch: 'sit', rest: 'sit',
  turn: 'turnInPlace', turns: 'turnInPlace', spin: 'turnInPlace', flip: 'turnInPlace',
};

const MANNER_MAP: Record<string, { durMul: number; emotion?: EmotionType }> = {
  happily: { durMul: 1.0, emotion: 'happy' },
  excitedly: { durMul: 0.85, emotion: 'excited' },
  joyfully: { durMul: 0.9, emotion: 'excited' },
  slowly: { durMul: 1.45, emotion: 'neutral' },
  quickly: { durMul: 0.72, emotion: 'excited' },
  nervously: { durMul: 1.1, emotion: 'surprised' },
  proudly: { durMul: 1.15, emotion: 'proud' },
  curiously: { durMul: 1.1, emotion: 'curious' },
  sadly: { durMul: 1.35, emotion: 'sad' },
  angrily: { durMul: 0.85, emotion: 'angry' },
  energetically: { durMul: 0.82, emotion: 'excited' },
  gently: { durMul: 1.25, emotion: 'happy' },
};

export function compileMotionNL(prompt: string, scene: SceneDocument): MotionPlanResult {
  const clean = prompt.trim();
  if (!clean) {
    return { prompt: '', clauses: [], newActions: [], qaClean: true, warnings: [], matchedVerbs: 0, tokens: [] };
  }

  // Split by sequencing connectors while retaining connector kind
  const parts = clean.split(/\s+(then|while|and)\s+/i);
  const rawClauses: Array<{ connector: 'start' | 'then' | 'while'; text: string }> = [];
  for (let i = 0; i < parts.length; i += 2) {
    const connRaw = i === 0 ? 'start' : parts[i - 1].toLowerCase();
    const connector: 'start' | 'then' | 'while' = connRaw === 'while' || connRaw === 'and' ? 'while' : i === 0 ? 'start' : 'then';
    if (parts[i]?.trim()) rawClauses.push({ connector, text: parts[i].trim() });
  }

  const tokens: MotionPlanResult['tokens'] = [];
  const clauses: CompiledClause[] = [];
  const newActions: ActionClip[] = [];
  const warnings: string[] = [];

  let cursor = 0.2;
  let lastStart = 0.2;

  rawClauses.forEach((rc, idx) => {
    if (idx > 0) {
      tokens.push({ word: rc.connector, kind: 'connector' });
    }
    const words = rc.text.replace(/[.,!?;]/g, '').split(/\s+/);
    let actor = scene.characters[idx % scene.characters.length];
    let action: ActionType | null = null;
    let verb = '';
    let manner: string | undefined;
    let emotion: EmotionType | undefined;
    let durMul = 1;

    for (const w of words) {
      const lw = w.toLowerCase();
      const charHit = scene.characters.find(
        (c) => c.id.toLowerCase() === lw || c.name.toLowerCase().split(' ')[0] === lw
      );
      if (charHit) {
        actor = charHit;
        tokens.push({ word: w, kind: 'actor' });
      } else if (VERB_MAP[lw]) {
        action = VERB_MAP[lw];
        verb = lw;
        tokens.push({ word: w, kind: 'verb' });
      } else if (MANNER_MAP[lw]) {
        manner = lw;
        durMul = MANNER_MAP[lw].durMul;
        emotion = MANNER_MAP[lw].emotion;
        tokens.push({ word: w, kind: 'manner' });
      } else {
        tokens.push({ word: w, kind: 'other' });
      }
    }

    if (!action) {
      action = 'nod';
      verb = '(default:nod)';
      warnings.push(`Clause "${rc.text}" had no explicit verb; defaulted to "nod".`);
    }

    const baseDur = action === 'dance' ? 2.4 : action === 'walk' || action === 'run' ? 2.0 : action === 'hop' ? 1.5 : 1.8;
    const duration = Number((baseDur * durMul).toFixed(2));
    const start = rc.connector === 'while' ? lastStart : Number(cursor.toFixed(2));
    lastStart = start;
    cursor = Math.max(cursor, start + duration + 0.15);

    if (actor) {
      clauses.push({
        raw: rc.text,
        actorId: actor.id,
        actorName: actor.name,
        verb,
        action,
        manner,
        emotion,
        connector: rc.connector,
        start,
        duration,
      });
      newActions.push({
        id: `nl-${Date.now()}-${idx}`,
        characterId: actor.id,
        action,
        start,
        duration,
        manner,
      });
    }
  });

  if (cursor > scene.duration) {
    warnings.push(`Compiled sequence ends at ${cursor.toFixed(1)}s (extends past current ${scene.duration.toFixed(1)}s timeline).`);
  }

  return {
    prompt: clean,
    clauses,
    newActions,
    qaClean: warnings.length === 0,
    warnings,
    matchedVerbs: clauses.filter((c) => !c.verb.startsWith('(')).length,
    tokens,
  };
}
