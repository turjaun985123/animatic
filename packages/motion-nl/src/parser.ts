/**
 * Motion-NL parser: natural language -> validated MotionPlan IR.
 * Deterministic rule parser for the controlled grammar (actor + verb phrase
 * + manner adverbs + target + timing connectors), plus an LLM-assisted path
 * whose JSON output is zod-validated against the same schema. The engine
 * (compiler) does the animation; the parser only produces structure.
 */
import { z } from "zod";
import { VERBS_BY_LENGTH, findAdverbs, type MannerDef } from "./registry.js";

export const MotionPlanSchema = z.object({
  version: z.literal(1),
  actors: z.array(z.string()).min(1),
  beats: z.array(z.object({
    id: z.string(),
    actor: z.string(),
    verb: z.string(),
    target: z.object({ kind: z.enum(["node", "point", "actor", "marker", "path"]), id: z.string() }).optional(),
    manner: z.object({
      energy: z.number().min(0).max(1).optional(),
      speed: z.number().positive().optional(),
      exaggeration: z.number().positive().optional(),
      style: z.array(z.string()).optional(),
      emotion: z.string().optional(),
    }).optional(),
    timing: z.object({
      start: z.number().min(0).optional(),
      after: z.string().optional(),
      with: z.string().optional(),
      duration: z.union([z.number().positive(), z.literal("auto")]).optional(),
      marker: z.string().optional(),
    }).optional(),
    constraints: z.object({
      mustReach: z.object({ kind: z.string(), id: z.string() }).optional(),
      facing: z.object({ kind: z.string(), id: z.string() }).optional(),
      holdAtEnd: z.number().min(0).optional(),
    }).optional(),
    intent: z.object({ want: z.string(), obstacle: z.string().optional(), subtext: z.string().optional() }).optional(),
  })).min(1),
});
export type MotionPlan = z.infer<typeof MotionPlanSchema>;
export type MotionBeat = MotionPlan["beats"][number];

export class MotionParseError extends Error {
  readonly code = "MOTION_PARSE_INVALID";
  constructor(
    readonly what: string,
    readonly why: string,
    readonly fix: string,
    readonly span?: string,
  ) { super(`${what}: ${why} Fix: ${fix}`); this.name = "MotionParseError"; }
}

export interface ParseOptions { actors: string[]; markers?: string[] }

function escapeRe(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
const VERB_RES: Array<{ def: (typeof VERBS_BY_LENGTH)[number]; re: RegExp }> = VERBS_BY_LENGTH.map((def) => {
  // Inflection on the first word only: walks/waves/picks up/dances/sits.
  const words = def.verb.split(" ").map(escapeRe);
  const first = `${words[0]}(?:s|es|d|ed)?`;
  const rest = words.slice(1).join("\\s+");
  return { def, re: new RegExp(`\\b${first}${rest ? `\\s+${rest}` : ""}\\b`, "i") };
});

function slug(s: string): string { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

interface Connector { text: string; kind: "after" | "with" | "before" | "first" }
const CONNECTORS: Array<[Connector, RegExp]> = [
  [{ text: "then", kind: "after" }, /\bthen\b/i],
  [{ text: "afterwards", kind: "after" }, /\bafterwards?\b/i],
  [{ text: "after that", kind: "after" }, /\bafter that\b/i],
  [{ text: "next", kind: "after" }, /\bnext\b/i],
  [{ text: "finally", kind: "after" }, /\bfinally\b/i],
  [{ text: "while", kind: "with" }, /\bwhile\b/i],
  [{ text: "at the same time", kind: "with" }, /\bat the same time\b/i],
  [{ text: "simultaneously", kind: "with" }, /\bsimultaneously\b/i],
  [{ text: "before", kind: "before" }, /\bbefore\b/i],
  [{ text: "first", kind: "first" }, /^\s*first\b/i],
];

/** Deterministic rule-based parse. Throws MotionParseError with span+fix on failure. */
export function parseMotionText(input: string, opts: ParseOptions): MotionPlan {
  const text = input.trim();
  if (!text) throw new MotionParseError("Empty motion brief", "No text to parse.", "Describe the action, e.g. \"the robot walks to the cake, then waves proudly\".");
  // Split into clauses on sentence punctuation and sequencing connectors.
  interface Clause { text: string; connector: Connector["kind"] }
  const clauses: Clause[] = [];
  let rest = text;
  const splitRe = /\s*(?:[.;]\s*|\bthen\b\s*|,\s*(?:and\s+)?then\s+|\bafterwards?\b\s*|\bafter that\b\s*|,\s*and\s+|\bwhile\b\s*|\bat the same time\b\s*,?\s*|\bsimultaneously\b\s*,?\s*|\bfinally\b\s*,?\s*|\bnext\b\s*,?\s*)/i;
  const parts = rest.split(splitRe).filter((p) => p && p.trim().length > 1);
  // Re-derive connectors between parts by scanning the original text order.
  const connKinds: Connector["kind"][] = ["first"];
  {
    const lower = ` ${text.toLowerCase()} `;
    let cursor = 0;
    for (let i = 1; i < parts.length; i++) {
      const idx = lower.indexOf(parts[i]!.toLowerCase(), cursor);
      const between = lower.slice(cursor, idx === -1 ? undefined : idx);
      let kind: Connector["kind"] = "after";
      for (const [c, re] of CONNECTORS) if (re.test(between)) { kind = c.kind; break; }
      connKinds.push(kind);
      cursor = idx === -1 ? cursor : idx;
    }
    void rest;
    rest = text;
    void rest;
  }
  for (let i = 0; i < parts.length; i++) clauses.push({ text: parts[i]!.trim(), connector: connKinds[Math.min(i, connKinds.length - 1)] ?? "after" });
  if (!clauses.length) throw new MotionParseError("No action clauses found", "The brief contains no recognizable clause boundaries.", "Separate actions with \"then\", commas or periods.");

  const actors = opts.actors;
  const beats: MotionBeat[] = [];
  const beatsByClause: MotionBeat[] = [];
  let currentActor = actors[0]!;
  clauses.forEach((clause, ci) => {
    const lower = clause.text.toLowerCase();
    // actor mention: known actor name, "the <actor>", or he/she/they pronoun
    let actor = currentActor;
    for (const name of actors) {
      if (new RegExp(`\\b${escapeRe(name.toLowerCase())}\\b`).test(lower)) { actor = name; break; }
    }
    if (/\b(he|she|they)\b/.test(lower) && !actors.some((n) => lower.includes(n.toLowerCase()))) actor = currentActor;
    currentActor = actor;
    // verb: longest registry phrase present in the clause
    let hit: { def: (typeof VERBS_BY_LENGTH)[number]; m: RegExpMatchArray } | undefined;
    for (const cand of VERB_RES) {
      const m = clause.text.match(cand.re);
      if (m) { hit = { def: cand.def, m }; break; }
    }
    if (!hit) {
      throw new MotionParseError(`No known verb in clause ${ci + 1}`, `Clause "${clause.text.slice(0, 60)}" matches no registry verb.`, "Use a registered verb (see list_capabilities verbs) such as walk, wave, point, jump, sit, clap, glance.");
    }
    const def = hit.def;
    const adverbs: MannerDef[] = findAdverbs(clause.text);
    const manner: NonNullable<MotionBeat["manner"]> = {};
    let energy = def.energy;
    let speed = 1;
    let exaggeration = 1;
    const styles: string[] = [...(def.styles ?? [])];
    let emotion: string | undefined;
    for (const ad of adverbs) {
      if (ad.energy !== undefined) energy = Math.max(0, Math.min(1, (energy + ad.energy) / 2 + (ad.energy > 0.5 ? 0.1 : 0)));
      if (ad.speed !== undefined) speed *= ad.speed;
      if (ad.exaggeration !== undefined) exaggeration *= ad.exaggeration;
      if (ad.emotion) emotion = ad.emotion;
      if (ad.style) styles.push(ad.style);
      if (ad.adverb === "repeatedly" || ad.adverb === "twice") exaggeration *= 1.15;
    }
    manner.energy = Math.round(energy * 100) / 100;
    if (speed !== 1) manner.speed = Math.round(speed * 100) / 100;
    if (exaggeration !== 1) manner.exaggeration = Math.round(exaggeration * 100) / 100;
    if (styles.length) manner.style = [...new Set(styles)];
    if (emotion) manner.emotion = emotion;
    // target: "to/at/toward(s) <thing>", actor names, or markers
    let target: MotionBeat["target"];
    const targetMatch = clause.text.match(/\b(?:to|at|towards?|toward)\s+(?:the\s+|a\s+)?([A-Za-z][\w -]{0,24}?)(?:\s+(?:then|and|while|for|with)\b|[.,;]|$)/i);
    if (targetMatch) {
      const raw = targetMatch[1]!.trim();
      const actorHit = actors.find((n) => n.toLowerCase() === raw.toLowerCase());
      const markerHit = (opts.markers ?? []).find((n) => n.toLowerCase() === raw.toLowerCase());
      target = actorHit ? { kind: "actor", id: actorHit } : markerHit ? { kind: "marker", id: markerHit } : { kind: "node", id: slug(raw) };
    }
    // timing / duration / constraints from clause text
    const timing: NonNullable<MotionBeat["timing"]> = {};
    const durMatch = clause.text.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s)\b/i);
    if (durMatch) timing.duration = Number(durMatch[1]);
    else if (/\bfor a moment\b/i.test(clause.text)) timing.duration = 1;
    const startMatch = clause.text.match(/\bat\s+(\d+(?:\.\d+)?)\s*(seconds?|s)\b/i);
    if (startMatch) timing.start = Number(startMatch[1]);
    const prev = beatsByClause[beatsByClause.length - 1];
    if (ci > 0 && prev) {
      if (clause.connector === "with") timing.with = prev.id;
      else if (clause.connector === "before") {
        // this beat runs before the previous clause: anchor previous to this one
        prev.timing = { ...(prev.timing ?? {}), after: `b${ci}` };
      } else timing.after = prev.id;
    }
    const intentMatch = clause.text.match(/\b(?:wants to|tries to|wants|trying to)\s+(.+)$/i);
    const beat: MotionBeat = {
      id: `b${ci}`,
      actor,
      verb: def.verb,
      timing,
      ...(target ? { target } : {}),
      ...(Object.keys(manner).length ? { manner } : {}),
      ...(intentMatch ? { intent: { want: intentMatch[1]!.trim() } } : {}),
    };
    beats.push(beat);
    beatsByClause.push(beat);
    // "twice"/"repeatedly": duplicate the beat chained after itself
    if (adverbs.some((a) => a.adverb === "twice" || a.adverb === "repeatedly")) {
      const dup: MotionBeat = { ...structuredClone(beat), id: `b${ci}r`, timing: { after: beat.id, ...(timing.duration ? { duration: timing.duration } : {}) } };
      beats.push(dup);
      beatsByClause.push(dup);
    }
  });
  return MotionPlanSchema.parse({ version: 1, actors, beats });
}

export interface LLMClientLike { complete(prompt: string): Promise<string> }
/** LLM-assisted structured extraction, validated by the same zod schema. */
export async function parseMotionWithLLM(text: string, client: LLMClientLike, opts: ParseOptions): Promise<MotionPlan> {
  const prompt = `Convert this animation brief into a MotionPlan JSON object exactly matching this shape: {"version":1,"actors":string[],"beats":[{"id":"b0","actor":string,"verb":string,"target":{"kind":"node|point|actor|marker|path","id":string},"manner":{"energy":0..1,"speed":number,"exaggeration":number,"style":string[],"emotion":string},"timing":{"start":number,"after":string,"with":string,"duration":number|"auto"},"intent":{"want":string}}]}.\nActors: ${opts.actors.join(", ")}.\nBrief: ${text}\nReturn only JSON.`;
  let raw: string;
  try { raw = await client.complete(prompt); }
  catch (e) { throw new MotionParseError("LLM extraction call failed", e instanceof Error ? e.message : String(e), "Fall back to parseMotionText (rule parser) or retry with a working model."); }
  let json: unknown;
  try { json = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)); }
  catch { throw new MotionParseError("LLM returned non-JSON", `Response was not parseable JSON: ${raw.slice(0, 80)}`, "Retry, or use the deterministic rule parser parseMotionText."); }
  const parsed = MotionPlanSchema.safeParse(json);
  if (!parsed.success) {
    throw new MotionParseError("LLM output failed MotionPlan validation", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), "Retry with a stricter prompt, or use parseMotionText.");
  }
  return parsed.data;
}
