/**
 * Verb registry for Motion-NL: every entry declares a generator binding the
 * compiler can execute deterministically. Canonical verbs cover locomotion,
 * posture, gesture, object, social, emotion-acts, action and look; surface
 * variants (directional compounds) are separate entries with their own
 * bindings so the parser can longest-match phrases like "walk backwards".
 */
export type VerbCategory = "locomotion" | "posture" | "gesture" | "object" | "social" | "emotion" | "action" | "look";
export interface VerbDef {
  verb: string;
  category: VerbCategory;
  /** Generator key resolved by the compiler, e.g. "loco:walk", "action:wave", "combat:punch", "gaze". */
  generator: string;
  /** Composite verbs expand to this ordered verb sequence instead of a single generator. */
  sequence?: string[];
  params: string[];
  defaultDuration: number;
  energy: number; // 0..1 baseline energy
  styles?: string[];
  note?: string;
}
type Row = [verb: string, generator: string, energy: number, dur: number, opts?: Partial<VerbDef>];
function defs(category: VerbCategory, rows: Row[]): VerbDef[] {
  return rows.map(([verb, generator, energy, defaultDuration, opts]) => ({ verb, category, generator, energy, defaultDuration, params: opts?.params ?? [], ...(opts?.styles ? { styles: opts.styles } : {}), ...(opts?.sequence ? { sequence: opts.sequence } : {}), ...(opts?.note ? { note: opts.note } : {}) }));
}

const LOCOMOTION: VerbDef[] = defs("locomotion", [
  ["walk", "loco:walk", 0.35, 2.2, { params: ["distance", "target"] }],
  ["run", "loco:run", 0.85, 1.6, { params: ["distance", "target"] }],
  ["sneak", "loco:sneak", 0.2, 3.0, { params: ["distance", "target"], styles: ["sneak"] }],
  ["tiptoe", "loco:sneak", 0.25, 3.0, { styles: ["sneak"] }],
  ["march", "loco:walk", 0.55, 2.4, { styles: ["march"] }],
  ["skip", "loco:hop", 0.6, 2.0],
  ["hop", "loco:hop", 0.55, 1.8],
  ["stroll", "loco:walk", 0.25, 3.0],
  ["hurry", "loco:run", 0.75, 1.8, { styles: ["hurry"] }],
  ["limp", "loco:walk", 0.3, 2.6, { styles: ["limp"] }],
  ["stumble", "loco:walk", 0.5, 1.6, { styles: ["stumble"] }],
  ["strut", "loco:walk", 0.6, 2.2, { styles: ["strut"] }],
  ["wander", "loco:walk", 0.2, 3.4],
  ["pace", "loco:sneak", 0.3, 3.0],
  ["charge", "loco:run", 1.0, 1.4, { styles: ["charge"] }],
  ["retreat", "loco:walk", 0.45, 2.0, { params: ["direction"] }],
  ["enter", "loco:walk", 0.45, 2.0, { params: ["target"] }],
  ["trip", "loco:walk", 0.6, 1.2, { styles: ["stumble"], note: "trip-and-stumble forward step" }],
]);
const LOCOMOTION_VARIANTS: VerbDef[] = [];
for (const base of ["walk", "run", "sneak", "march", "hop", "retreat", "tiptoe", "hurry", "stroll"]) {
  const src = LOCOMOTION.find((v) => v.verb === base)!;
  for (const suf of ["backwards", "forwards", "away", "across the stage", "towards the target", "back and forth"]) {
    LOCOMOTION_VARIANTS.push({ ...src, verb: `${base} ${suf}`, note: `variant of ${base}` });
  }
}
const POSTURE: VerbDef[] = defs("posture", [
  ["sit", "action:sit", 0.2, 1.0, { params: ["target"] }],
  ["sit down", "action:sit", 0.3, 1.2, { params: ["target"] }],
  ["stand", "action:stand", 0.25, 0.8],
  ["stand up", "action:stand", 0.35, 0.9],
  ["crouch", "action:sit", 0.3, 1.2, { note: "crouch via sit generator with lowered root" }],
  ["kneel", "action:sit", 0.25, 1.4, { note: "kneel via sit generator" }],
  ["lie down", "action:fall", 0.15, 1.8],
  ["lean", "action:stand", 0.2, 1.2, { styles: ["lean"] }],
  ["slouch", "action:sit", 0.15, 1.6, { styles: ["slouch"] }],
  ["bow", "action:nod", 0.3, 1.2, { styles: ["bow"] }],
  ["stretch", "action:stand", 0.3, 1.8],
  ["turn around", "action:turnInPlace", 0.4, 1.0],
  ["recover", "action:stand", 0.5, 1.2, { note: "regain balance and stand" }],
]);
const GESTURE: VerbDef[] = defs("gesture", [
  ["wave", "action:wave", 0.4, 1.4],
  ["wave goodbye", "action:wave", 0.45, 1.8],
  ["beckon", "action:wave", 0.4, 1.4, { styles: ["beckon"] }],
  ["point", "action:point", 0.45, 1.0, { params: ["target"] }],
  ["point at", "action:point", 0.45, 1.0, { params: ["target"] }],
  ["shrug", "action:shrug", 0.3, 1.2],
  ["nod", "action:nod", 0.25, 1.0],
  ["nod yes", "action:nod", 0.3, 1.2],
  ["shake head", "action:headShake", 0.35, 1.2],
  ["shake head no", "action:headShake", 0.4, 1.4],
  ["clap", "action:clap", 0.6, 1.4],
  ["salute", "action:point", 0.4, 1.2, { styles: ["salute"] }],
  ["thumbs up", "action:point", 0.5, 1.0, { styles: ["thumbsup"] }],
  ["facepalm", "action:shrug", 0.5, 1.4, { styles: ["facepalm"] }],
  ["hold up fingers", "action:point", 0.4, 1.2],
  ["count on fingers", "action:point", 0.35, 2.0],
  ["offer hand", "action:point", 0.35, 1.2, { styles: ["offer"] }],
  ["present", "action:point", 0.55, 1.4, { params: ["target"], styles: ["present"] }],
  ["dismiss", "action:wave", 0.5, 1.0, { styles: ["dismiss"] }],
]);
const OBJECT: VerbDef[] = defs("object", [
  ["pick up", "action:pickUp", 0.45, 1.4, { params: ["target"] }],
  ["pickup", "action:pickUp", 0.45, 1.4, { params: ["target"] }],
  ["drop", "action:fall", 0.5, 0.9, { styles: ["drop"] }],
  ["throw", "action:throw", 0.7, 1.2, { params: ["target"] }],
  ["catch", "action:pickUp", 0.55, 1.0, { styles: ["catch"] }],
  ["push", "loco:walk", 0.6, 2.0, { params: ["target", "distance"], styles: ["push"] }],
  ["pull", "loco:walk", 0.55, 2.0, { params: ["target", "distance"], styles: ["pull"] }],
  ["open", "action:pickUp", 0.35, 1.2, { styles: ["open"] }],
  ["close", "action:pickUp", 0.35, 1.2, { styles: ["close"] }],
  ["hand over", "action:point", 0.4, 1.4, { params: ["target"], styles: ["offer"] }],
  ["hold up", "action:pickUp", 0.45, 1.4, { styles: ["holdup"] }],
  ["carry", "loco:walk", 0.45, 2.6, { styles: ["carry"] }],
  ["wave a flag", "action:wave", 0.55, 1.8],
  ["knock", "action:point", 0.5, 1.0, { styles: ["knock"] }],
]);
const SOCIAL: VerbDef[] = defs("social", [
  ["greet", "seq", 0.45, 2.0, { sequence: ["wave", "nod"], note: "composite: wave then nod" }],
  ["hug", "seq", 0.5, 2.0, { sequence: ["walk", "stand"], note: "composite: approach then embrace pose" }],
  ["high five", "action:clap", 0.7, 1.0],
  ["argue", "seq", 0.8, 3.0, { sequence: ["point", "shake head", "point"], note: "composite argument beats" }],
  ["console", "seq", 0.25, 2.2, { sequence: ["nod", "stand"], note: "nod + attentive stand" }],
  ["ignore", "action:turnInPlace", 0.3, 1.4, { styles: ["ignore"] }],
  ["introduce", "seq", 0.45, 2.4, { sequence: ["wave", "point"] }],
  ["apologize", "seq", 0.35, 2.0, { sequence: ["bow", "shrug"] }],
  ["thank", "seq", 0.4, 1.8, { sequence: ["nod", "bow"] }],
  ["celebrate", "seq", 0.9, 2.6, { sequence: ["jump", "clap"] }],
]);
const EMOTION: VerbDef[] = defs("emotion", [
  ["gasp", "action:surprisePop", 0.7, 0.9],
  ["cheer", "seq", 0.9, 2.2, { sequence: ["jump", "clap"] }],
  ["sulk", "seq", 0.2, 2.0, { sequence: ["sit", "shake head"], note: "sit + slow head shake" }],
  ["tremble", "action:fearShake", 0.5, 1.6],
  ["shake with fear", "action:fearShake", 0.55, 1.8],
  ["laugh", "action:dance", 0.65, 2.0, { styles: ["laugh"] }],
  ["cry", "seq", 0.3, 2.4, { sequence: ["sit down", "shake head"], note: "sit + head shake (no tears geometry)" }],
  ["sigh", "action:nod", 0.2, 1.4, { styles: ["sigh"] }],
  ["smile", "action:nod", 0.3, 1.2, { styles: ["smile"] }],
  ["pout", "action:shrug", 0.35, 1.2, { styles: ["pout"] }],
]);
const ACTION: VerbDef[] = defs("action", [
  ["jump", "action:jump", 0.7, 1.0],
  ["jump up", "action:jump", 0.75, 1.0],
  ["dive", "action:jump", 0.85, 1.2, { params: ["target"], styles: ["dive"] }],
  ["spin", "action:turnInPlace", 0.65, 1.2],
  ["dodge", "combat:dodge", 0.85, 1.0],
  ["punch", "combat:punch", 0.85, 0.9, { params: ["target"] }],
  ["kick", "combat:kick", 0.85, 1.1, { params: ["target"] }],
  ["block", "combat:block", 0.7, 1.0],
  ["fall", "action:fall", 0.8, 1.4],
  ["fall down", "action:fall", 0.8, 1.4],
  ["get up", "action:stand", 0.5, 1.2],
  ["dance", "action:dance", 0.7, 3.0],
  ["slide", "loco:sneak", 0.55, 1.6, { styles: ["slide"] }],
  ["roll", "action:turnInPlace", 0.6, 1.4, { styles: ["roll"] }],
]);
const LOOK: VerbDef[] = defs("look", [
  ["glance", "gaze", 0.3, 0.9, { params: ["target"] }],
  ["glance at", "gaze", 0.3, 0.9, { params: ["target"] }],
  ["stare", "gaze", 0.35, 1.8, { params: ["target"] }],
  ["stare at", "gaze", 0.35, 1.8, { params: ["target"] }],
  ["scan", "gaze", 0.4, 2.2, { styles: ["scan"] }],
  ["look away", "gaze", 0.25, 1.0, { styles: ["away"] }],
  ["peek", "gaze", 0.35, 1.4, { params: ["target"], styles: ["peek"] }],
  ["look at", "gaze", 0.3, 1.2, { params: ["target"] }],
  ["watch", "gaze", 0.3, 2.4, { params: ["target"] }],
  ["follow with eyes", "gaze:follow", 0.35, 2.4, { params: ["target"] }],
]);
export const VERB_CATEGORIES: VerbCategory[] = ["locomotion", "posture", "gesture", "object", "social", "emotion", "action", "look"];
export const VERB_REGISTRY: VerbDef[] = [
  ...LOCOMOTION, ...LOCOMOTION_VARIANTS, ...POSTURE, ...GESTURE,
  ...OBJECT, ...SOCIAL, ...EMOTION, ...ACTION, ...LOOK,
];
const byVerb = new Map(VERB_REGISTRY.map((v) => [v.verb, v]));
export function findVerb(phrase: string): VerbDef | undefined {
  const key = phrase.trim().toLowerCase();
  return byVerb.get(key);
}
/** Longest registry phrases first, for greedy clause matching. */
export const VERBS_BY_LENGTH: VerbDef[] = [...VERB_REGISTRY].sort((a, b) => b.verb.length - a.verb.length);

export interface MannerDef { adverb: string; energy?: number; speed?: number; exaggeration?: number; emotion?: string; style?: string; gaze?: "dart" | "down" | "up" | "away" }
export const MANNER_ADVERBS: MannerDef[] = [
  { adverb: "nervously", energy: 0.55, speed: 1.3, exaggeration: 0.7, gaze: "dart" },
  { adverb: "proudly", energy: 0.6, speed: 0.85, exaggeration: 1.3 },
  { adverb: "happily", energy: 0.75, emotion: "happy" },
  { adverb: "sadly", energy: 0.25, speed: 0.8, emotion: "sad", gaze: "down" },
  { adverb: "angrily", energy: 0.95, exaggeration: 1.4, emotion: "angry" },
  { adverb: "fearfully", energy: 0.6, speed: 1.25, emotion: "fear", gaze: "dart" },
  { adverb: "quickly", speed: 1.5 },
  { adverb: "slowly", speed: 0.55 },
  { adverb: "carefully", speed: 0.7, energy: 0.4 },
  { adverb: "clumsily", exaggeration: 1.5, speed: 0.9 },
  { adverb: "awkwardly", exaggeration: 1.2, gaze: "down" },
  { adverb: "eagerly", energy: 0.85, speed: 1.3 },
  { adverb: "shyly", energy: 0.3, exaggeration: 0.6, gaze: "down" },
  { adverb: "boldly", energy: 0.85, exaggeration: 1.3 },
  { adverb: "tiredly", energy: 0.2, speed: 0.7 },
  { adverb: "energetically", energy: 0.95, speed: 1.25 },
  { adverb: "gently", energy: 0.4, speed: 0.8, exaggeration: 0.7 },
  { adverb: "gracefully", energy: 0.5, speed: 0.9, exaggeration: 1.1 },
  { adverb: "excitedly", energy: 1.0, speed: 1.35, emotion: "excited" },
  { adverb: "calmly", energy: 0.3, speed: 0.8, emotion: "neutral" },
  { adverb: "secretly", energy: 0.35, exaggeration: 0.6, gaze: "away" },
  { adverb: "dramatically", energy: 0.85, exaggeration: 1.6 },
  { adverb: "casually", energy: 0.35 },
  { adverb: "suddenly", speed: 1.6 },
  { adverb: "silently", energy: 0.15, exaggeration: 0.5 },
  { adverb: "politely", energy: 0.45, exaggeration: 0.8 },
  { adverb: "playfully", energy: 0.7, emotion: "happy" },
  { adverb: "suspiciously", gaze: "dart", emotion: "confused" },
  { adverb: "proudly upright", energy: 0.6 },
  { adverb: "nervously fidgeting", energy: 0.55, gaze: "dart" },
  { adverb: "with a sigh", emotion: "sad", gaze: "down" },
  { adverb: "with relief", emotion: "happy" },
  { adverb: "in anger", emotion: "angry", energy: 0.95 },
  { adverb: "in fear", emotion: "fear", gaze: "dart" },
  { adverb: "in joy", emotion: "excited", energy: 0.9 },
  { adverb: "backwards", speed: 0.9 },
  { adverb: "forwards", speed: 1.0 },
  { adverb: "sideways", exaggeration: 1.1 },
  { adverb: "repeatedly", exaggeration: 1.1 },
  { adverb: "twice", exaggeration: 1.1 },
];
export function findAdverbs(text: string): MannerDef[] {
  const lower = ` ${text.toLowerCase()} `;
  return MANNER_ADVERBS.filter((m) => lower.includes(` ${m.adverb} `) || lower.includes(` ${m.adverb},`) || lower.includes(`${m.adverb} `));
}
