/**
 * Deterministic agent-intent planner.
 * It turns structured intentions and dependency edges into ordinary timeline actions.
 * It is deliberately not an LLM: the caller supplies intent data; this module
 * validates, orders, schedules and lowers that data into the animation engine API.
 */
import { createScene, stateAt } from "./timeline.js";

const DEFAULT_DURATION = Object.freeze({
  move: 1.8, navigate: 1.8, approach: 1.4, follow: 2.5, interact: 0.9,
  speak: 1.8, gesture: 0.8, emote: 0.9, "look-at": 0.45, wait: 0.5,
  pickup: 0.7, hold: 0.5, put: 0.7, throw: 0.8, catch: 0.6, carry: 1.6,
});

const INTENT_KINDS = Object.freeze(["move", "navigate", "approach", "follow", "interact", "speak", "gesture", "emote", "look-at", "wait", "pickup", "hold", "put", "throw", "catch", "carry"]);
const finite = (value) => typeof value === "number" && Number.isFinite(value);
const list = (value) => value === undefined ? [] : Array.isArray(value) ? value : [value];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function fail(message) { throw new Error(`Invalid intent plan: ${message}`); }

function topoSort(intents, byId) {
  const pending = new Set(intents.map((intent) => intent.id));
  const ordered = [];
  while (pending.size) {
    const next = intents.find((intent) => pending.has(intent.id)
      && list(intent.dependsOn ?? intent.after).every((dependency) => !pending.has(dependency)));
    if (!next) {
      const cycle = [...pending].join(", ");
      fail(`dependency cycle among: ${cycle}`);
    }
    for (const dependency of list(next.dependsOn ?? next.after)) {
      if (typeof dependency !== "string" || !byId.has(dependency)) fail(`${next.id}: unknown dependency "${dependency}"`);
      if (dependency === next.id) fail(`${next.id}: an intent cannot depend on itself`);
    }
    pending.delete(next.id);
    ordered.push(next);
  }
  return ordered;
}

function resourcesFor(intent, actor, characters) {
  const kind = intent.kind;
  const actorKey = (resource) => `character:${actor.id}:${resource}`;
  if (["move", "navigate", "approach", "follow"].includes(kind)) return [actorKey("movement")];
  if (kind === "interact") {
    const target = characters.find((character) => character.id === intent.target);
    const keys = [actorKey("interaction"), ...(target ? [`character:${target.id}:interaction`] : [])];
    if (intent.autoApproach !== false) {
      keys.push(actorKey("movement"));
      if (target) keys.push(`character:${target.id}:movement`);
    }
    return keys;
  }
  if (kind === "speak") return [actorKey("voice")];
  if (kind === "gesture") return [actorKey(`hand:${intent.hand ?? "right"}`)];
  if (kind === "emote") return [actorKey("expression"), actorKey("body")];
  if (kind === "look-at") return [actorKey("head")];
  if (kind === "pickup" || kind === "hold" || kind === "put" || kind === "throw" || kind === "catch") return [
    ...(kind === "pickup" ? [actorKey("movement")] : []), `prop:${intent.prop}`,
  ];
  if (kind === "carry") {
    const target = intent.target;
    return [actorKey("movement"), `character:${target}:movement`, `prop:${intent.prop}`];
  }
  if (kind === "wait") return [actorKey("wait")];
  return [];
}

function addAction(charactersById, actorId, action) {
  const actor = charactersById.get(actorId);
  if (!actor) fail(`unknown actor "${actorId}"`);
  actor.actions ??= [];
  actor.actions.push(action);
}

function lowerIntent(intent, at, duration, actor, characters, props, context) {
  const kind = intent.kind;
  const common = { at, duration };
  if (kind === "move" || kind === "navigate") {
    if (!finite(intent.x) || !finite(intent.y)) fail(`${intent.id}: move needs numeric x and y`);
    addAction(context.charactersById, actor.id, { ...common, type: "navigate", x: intent.x, y: intent.y, style: intent.style ?? "walk" });
  } else if (kind === "approach" || kind === "follow") {
    if (typeof intent.target !== "string" || !intent.target) fail(`${intent.id}: ${intent.kind} needs target`);
    addAction(context.charactersById, actor.id, { ...common, type: kind, target: intent.target,
      ...(intent.distance !== undefined ? { distance: intent.distance } : {}),
      ...(intent.side !== undefined ? { side: intent.side } : {}), style: intent.style ?? "walk" });
  } else if (kind === "interact") {
    if (typeof intent.target !== "string" || !intent.target) fail(`${intent.id}: interact needs target`);
    const targetCharacter = context.charactersById.get(intent.target);
    const targetProp = context.propsById.get(intent.target);
    if (!targetCharacter && !targetProp) fail(`${intent.id}: unknown interaction target "${intent.target}"`);
    const approachDuration = intent.autoApproach === false ? 0 : (intent.approachDuration ?? Math.max(0.65, Math.min(3.5,
      Math.abs((targetCharacter ? stateAt(targetCharacter, at).x : targetProp.x ?? 0) - stateAt(actor, at).x) / Math.max(24, (actor.size ?? 60) * 3.2))));
    if (!finite(approachDuration) || approachDuration < 0 || approachDuration > 10) fail(`${intent.id}: approachDuration must be 0 to 10`);
    if (approachDuration > 0.01) addAction(context.charactersById, actor.id, { type: "approach", target: intent.target, at, duration: approachDuration, style: intent.style ?? "walk" });
    addAction(context.charactersById, actor.id, { type: "interact", target: intent.target, kind: intent.interaction ?? "handshake",
      at: at + approachDuration, duration, ...(intent.hand ? { hand: intent.hand } : {}), ...(intent.strength !== undefined ? { strength: intent.strength } : {}) });
    return { end: at + approachDuration + duration, actionTypes: approachDuration > 0.01 ? ["approach", "interact"] : ["interact"] };
  } else if (kind === "speak") {
    if (typeof intent.text !== "string" || !intent.text.trim()) fail(`${intent.id}: speak needs non-empty text`);
    addAction(context.charactersById, actor.id, { ...common, type: "say", text: intent.text, ...(intent.audio ? { audio: intent.audio } : {}) });
  } else if (kind === "gesture") {
    addAction(context.charactersById, actor.id, { ...common, type: "gesture", hand: intent.hand ?? "right", gesture: intent.gesture ?? "open" });
  } else if (kind === "emote") {
    if (intent.face) addAction(context.charactersById, actor.id, { ...common, type: "face", face: intent.face });
    if (intent.reaction) addAction(context.charactersById, actor.id, { ...common, type: "react", kind: intent.reaction });
    if (!intent.face && !intent.reaction) fail(`${intent.id}: emote needs face and/or reaction`);
    return { end: at + duration, actionTypes: [intent.face && "face", intent.reaction && "react"].filter(Boolean) };
  } else if (kind === "look-at") {
    if (typeof intent.target !== "string") fail(`${intent.id}: look-at needs a target id`);
    const target = context.charactersById.get(intent.target) ?? context.propsById.get(intent.target);
    if (!target) fail(`${intent.id}: unknown look-at target "${intent.target}"`);
    const targetX = context.charactersById.has(intent.target) ? stateAt(target, at).x : target.x ?? 0;
    const yaw = clamp(Math.sign(targetX - stateAt(actor, at).x) * (intent.yaw ?? 24), -45, 45);
    addAction(context.charactersById, actor.id, { ...common, type: "turn", yaw });
  } else if (kind === "wait") {
    // A wait is represented in the plan graph; it intentionally creates no visual action.
    return { end: at + duration, actionTypes: [] };
  } else if (kind === "pickup" || kind === "hold") {
    if (typeof intent.prop !== "string") fail(`${intent.id}: ${kind} needs prop`);
    if (kind === "pickup" && intent.autoApproach !== false) {
      const prop = context.propsById.get(intent.prop);
      if (!prop) fail(`${intent.id}: unknown prop "${intent.prop}"`);
      const approachDuration = intent.approachDuration ?? Math.max(0.6, Math.min(3, Math.abs((prop.x ?? 0) - stateAt(actor, at).x) / Math.max(24, (actor.size ?? 60) * 3.2)));
      addAction(context.charactersById, actor.id, { type: "approach", target: intent.prop, at, duration: approachDuration, style: intent.style ?? "walk" });
      addAction(context.charactersById, actor.id, { type: "hold", prop: intent.prop, at: at + approachDuration, duration });
      return { end: at + approachDuration + duration, actionTypes: ["approach", "hold"] };
    }
    addAction(context.charactersById, actor.id, { ...common, type: "hold", prop: intent.prop });
  } else if (kind === "put") {
    addAction(context.charactersById, actor.id, { ...common, type: "put", ...(intent.on ? { on: intent.on } : {}), ...(finite(intent.x) ? { x: intent.x } : {}) });
  } else if (kind === "throw") {
    if (typeof intent.prop !== "string" || !finite(intent.to)) fail(`${intent.id}: throw needs prop and numeric destination to`);
    addAction(context.charactersById, actor.id, { ...common, type: "throw", prop: intent.prop, to: intent.to,
      ...(intent.height !== undefined ? { height: intent.height } : {}), ...(intent.flightTime !== undefined ? { flightTime: intent.flightTime } : {}) });
  } else if (kind === "catch") {
    if (typeof intent.prop !== "string") fail(`${intent.id}: catch needs prop`);
    addAction(context.charactersById, actor.id, { ...common, type: "catch", prop: intent.prop });
  } else if (kind === "carry") {
    if (typeof intent.target !== "string" || typeof intent.prop !== "string" || !finite(intent.to)) fail(`${intent.id}: carry needs target, prop and numeric destination to`);
    addAction(context.charactersById, actor.id, { ...common, type: "team-carry", target: intent.target, prop: intent.prop, to: intent.to });
  } else {
    fail(`${intent.id}: unsupported kind "${intent.kind}"`);
  }
  return { end: at + duration, actionTypes: [kind === "speak" ? "say" : kind] };
}

/**
 * Convert an agent-authored intent DAG into a fully validated scene.
 * Input is a normal scene object plus `intents: [{id, actor, kind, ...}]`.
 * Intents may use `dependsOn` (or `after`) to define ordering; independent
 * resources can overlap (e.g. speaking while walking).
 */
export function planScene(input = {}) {
  const { intents = [], scene: nestedScene, ...topLevelScene } = input;
  if (!Array.isArray(intents) || intents.length === 0) fail("intents must be a non-empty array");
  const sceneInput = nestedScene ? { ...nestedScene } : { ...topLevelScene };
  const characters = (sceneInput.characters ?? []).map((character) => ({ ...character, actions: [...(character.actions ?? [])], tracks: character.tracks ? structuredClone(character.tracks) : undefined }));
  const charactersById = new Map(characters.map((character) => [character.id, character]));
  const props = sceneInput.props ?? [];
  const propsById = new Map(props.map((prop) => [prop.id, prop]));
  const byId = new Map();
  for (const [index, intent] of intents.entries()) {
    if (!intent || typeof intent !== "object" || Array.isArray(intent)) fail(`intent ${index + 1} must be an object`);
    if (typeof intent.id !== "string" || !/^[\w-]+$/.test(intent.id) || byId.has(intent.id)) fail(`intent ${index + 1} needs a unique id`);
    if (typeof intent.actor !== "string" || !charactersById.has(intent.actor)) fail(`${intent.id}: unknown actor "${intent.actor}"`);
    if (!INTENT_KINDS.includes(intent.kind)) fail(`${intent.id}: kind must be ${INTENT_KINDS.join(", ")}`);
    const dependencies = list(intent.dependsOn ?? intent.after);
    for (const dependency of dependencies) if (typeof dependency !== "string") fail(`${intent.id}: dependencies must be intent ids`);
    byId.set(intent.id, intent);
  }
  const ordered = topoSort(intents, byId), scheduled = new Map(), resourceEnd = new Map(), nodes = [];
  const context = { charactersById, propsById };
  for (const intent of ordered) {
    const dependencies = list(intent.dependsOn ?? intent.after);
    for (const dependency of dependencies) if (!byId.has(dependency)) fail(`${intent.id}: unknown dependency "${dependency}"`);
    const dependencyEnd = Math.max(0, ...dependencies.map((id) => scheduled.get(id).end));
    const duration = intent.duration ?? DEFAULT_DURATION[intent.kind];
    if (!finite(duration) || duration <= 0 || duration > 60) fail(`${intent.id}: duration must be greater than 0 and at most 60`);
    const actor = charactersById.get(intent.actor);
    const resources = resourcesFor(intent, actor, characters);
    const availability = Math.max(0, ...resources.map((resource) => resourceEnd.get(resource) ?? 0));
    const explicitAt = intent.at ?? 0;
    if (!finite(explicitAt) || explicitAt < 0) fail(`${intent.id}: at must be non-negative`);
    const at = Math.max(explicitAt, dependencyEnd, availability);
    if (dependencies.length && intent.at !== undefined && explicitAt < dependencyEnd - 1e-9) fail(`${intent.id}: explicit at precedes dependency completion`);
    const lowered = lowerIntent(intent, at, duration, actor, characters, props, context);
    const end = lowered.end;
    for (const resource of resources) resourceEnd.set(resource, end);
    const node = { id: intent.id, actor: intent.actor, kind: intent.kind, at, duration, end,
      dependsOn: dependencies, resources, actionTypes: lowered.actionTypes };
    nodes.push(node);
    scheduled.set(intent.id, node);
  }
  const lastIntentEnd = Math.max(0, ...nodes.map((node) => node.end));
  const existingEnd = Math.max(0,
    ...characters.flatMap((character) => (character.actions ?? []).map((action) => (action.at ?? 0) + (action.duration ?? 0))),
    ...(sceneInput.camera ?? []).map((move) => (move.at ?? 0) + (move.duration ?? 0)),
    ...props.flatMap((prop) => (prop.moves ?? []).map((move) => (move.at ?? 0) + (move.duration ?? 0))));
  const lastEnd = Math.max(lastIntentEnd, existingEnd);
  const duration = sceneInput.duration ?? Math.max(1, Math.ceil((lastEnd + 0.35) * 100) / 100);
  if (lastEnd > duration + 1e-9) fail(`planned or existing actions end at ${lastEnd.toFixed(2)}s, beyond scene duration ${duration}s`);
  const validated = createScene({ ...sceneInput, duration, characters, props });
  return { ...validated, plan: { order: nodes.map((node) => node.id), nodes } };
}

/**
 * Apply narrowly-scoped deterministic repairs to an intent plan.
 * Only dependency start times and an undersized scene duration are repaired;
 * missing actors, targets, props and impossible routes remain hard errors.
 */
export function recoverScenePlan(input = {}, options = {}) {
  const { shiftDependencies = true, extendDuration = true, maxAttempts = 12 } = options;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 32) {
    throw new Error("maxAttempts must be an integer from 1 to 32");
  }
  const working = structuredClone(input);
  const diagnostics = [];
  const intents = working.intents ?? [];
  const sceneObject = working.scene ?? working;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const scene = planScene(working);
      return { ok: true, scene, diagnostics, recovered: diagnostics.length > 0 };
    } catch (error) {
      const message = error?.message ?? String(error);
      const dependency = message.match(/(?:Invalid intent plan: )?([\w-]+): explicit at precedes dependency completion/);
      if (dependency && shiftDependencies) {
        const intent = intents.find((candidate) => candidate.id === dependency[1]);
        if (intent && intent.at !== undefined) {
          const previous = intent.at;
          delete intent.at;
          diagnostics.push({ code: "dependency-time-shift", intent: intent.id, from: previous,
            message: `Moved ${intent.id} to its dependency/resource-available time.` });
          continue;
        }
      }
      if (/planned or existing actions end at .* beyond scene duration/.test(message) && extendDuration && sceneObject.duration !== undefined) {
        const previous = sceneObject.duration;
        delete sceneObject.duration;
        diagnostics.push({ code: "scene-duration-extended", from: previous,
          message: "Extended the scene to contain all planned and existing actions." });
        continue;
      }
      return { ok: false, diagnostics, recovered: diagnostics.length > 0, error: message };
    }
  }
  return { ok: false, diagnostics, recovered: diagnostics.length > 0,
    error: `Recovery stopped after ${maxAttempts} attempts.` };
}
