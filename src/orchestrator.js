/**
 * Film-level orchestration: lower per-shot intent plans, preserve continuity,
 * and report (or repair) hand-off problems before rendering starts.
 */
import { createFilm } from "./film.js";
import { planScene, recoverScenePlan } from "./planner.js";
import { compileScene, statesAt, propAt } from "./timeline.js";

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const angleDistance = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const baseY = (scene, character) => character.y ?? scene.height * 0.82 + (character.size ?? 60) * 0.4;
const characterMap = (scene) => new Map(scene.characters.map((character) => [character.id, character]));
const propMap = (scene) => new Map((scene.props ?? []).map((prop) => [prop.id, prop]));

function compileShots(input, { recover = false, recoveryOptions = {} } = {}) {
  if (!input || !Array.isArray(input.shots) || input.shots.length === 0) {
    throw new Error("orchestrateFilm needs a non-empty shots array");
  }
  const diagnostics = [];
  const shots = input.shots.map((source, index) => {
    const shot = structuredClone(source);
    if (shot.intents?.length) {
      if (recover) {
        const result = recoverScenePlan(shot, recoveryOptions);
        if (!result.ok) throw new Error(`shot ${index + 1}: ${result.error}`);
        for (const item of result.diagnostics) diagnostics.push({ ...item, shot: index + 1 });
        return result.scene;
      }
      return planScene(shot);
    }
    return shot;
  });
  return { shots, diagnostics };
}

function snapshot(scene, time) {
  const states = statesAt(scene, time);
  const characters = new Map(scene.characters.map((character, index) => [character.id, {
    ...states[index], worldY: baseY(scene, character) + (states[index]?.yOffset ?? 0),
  }]));
  const props = new Map((scene.props ?? []).map((prop) => [prop.id, propAt(scene, prop, time)]));
  return { characters, props };
}

function repairShotStarts(shots, options = {}) {
  const {
    maxRepairDistance = 320,
    repairPositions = true,
    repairProps = true,
    preserveHeldProps = true,
  } = options;
  if (!finite(maxRepairDistance) || maxRepairDistance < 0) throw new Error("maxRepairDistance must be a non-negative finite number");
  const diagnostics = [];
  for (let index = 1; index < shots.length; index++) {
    const previousRaw = shots[index - 1];
    const currentRaw = shots[index];
    const previous = compileScene(previousRaw);
    const previousEnd = snapshot(previous, previous.duration);
    const currentCharacters = characterMap(currentRaw);
    const currentProps = propMap(currentRaw);
    const currentScene = compileScene(currentRaw);
    const currentStart = snapshot(currentScene, 0);

    if (repairPositions) {
      for (const [id, previousState] of previousEnd.characters) {
        const character = currentCharacters.get(id);
        const nextState = currentStart.characters.get(id);
        if (!character || !nextState) continue;
        const distance = Math.hypot(previousState.x - nextState.x, previousState.worldY - nextState.worldY);
        if (distance <= maxRepairDistance) {
          // Root keys at t=0 explicitly own the initial position; do not overwrite them.
          const rootKey = character.tracks?.root?.find((key) => key.at === 0 && (key.x !== undefined || key.y !== undefined));
          if (!rootKey) {
            const changed = distance > 0.5 || angleDistance(previousState.yaw ?? 0, nextState.yaw ?? 0) > 1;
            character.x = previousState.x;
            character.y = previousState.worldY;
            character.yaw = previousState.yaw ?? character.yaw ?? 0;
            if (changed) diagnostics.push({ code: "character-handoff-repaired", severity: "info", shot: index + 1,
              character: id, distance: Number(distance.toFixed(2)),
              message: `Carried ${id}'s end pose into shot ${index + 1}.` });
          }
        }
      }
    }

    if (repairProps) {
      const previousProps = propMap(previous);
      for (const [id, position] of previousEnd.props) {
        const prop = currentProps.get(id), sourceProp = previousProps.get(id);
        const wasHeld = [...previousEnd.characters.values()].some((state) => state.holding === id);
        if (!prop || !sourceProp || prop.on !== undefined || wasHeld) continue;
        const currentPosition = currentStart.props.get(id);
        const distance = currentPosition ? Math.hypot(position.x - currentPosition.x, position.y - currentPosition.y) : Infinity;
        if (distance <= maxRepairDistance && finite(position.x) && finite(position.y)) {
          prop.x = position.x;
          prop.y = position.y;
          if (distance > 0.5) diagnostics.push({ code: "prop-handoff-repaired", severity: "info", shot: index + 1,
            prop: id, distance: Number(distance.toFixed(2)), message: `Carried prop ${id}'s end position into shot ${index + 1}.` });
        }
      }
    }

    if (preserveHeldProps) {
      for (const [id, state] of previousEnd.characters) {
        const propId = state.holding;
        const character = currentCharacters.get(id);
        if (!propId || !character || !currentProps.has(propId)) continue;
        const hasHandoff = (character.actions ?? []).some((action) => ["hold", "catch"].includes(action.type)
          && action.prop === propId && action.at <= 0.001);
        if (!hasHandoff) {
          character.actions ??= [];
          character.actions.push({ type: "hold", prop: propId, at: 0, duration: 0.18 });
          diagnostics.push({ code: "held-prop-handoff-repaired", severity: "info", shot: index + 1,
            character: id, prop: propId, message: `Preserved ${id}'s ownership of ${propId} across the shot boundary.` });
        }
      }
    }
  }
  return diagnostics;
}

function continuityDiagnostics(film, sourceShots, options = {}) {
  const {
    maxPositionJump = film.width * 0.18,
    maxVerticalJump = film.height * 0.16,
    maxYawJump = 115,
    reportCastChanges = true,
  } = options;
  if (![maxPositionJump, maxVerticalJump, maxYawJump].every(finite) || maxPositionJump < 0 || maxVerticalJump < 0 || maxYawJump < 0) {
    throw new Error("continuity thresholds must be non-negative finite numbers");
  }
  const diagnostics = [];
  for (let index = 1; index < film.shots.length; index++) {
    const previous = film.shots[index - 1].scene;
    const current = film.shots[index].scene;
    const raw = sourceShots[index] ?? {};
    const cut = raw.allowDiscontinuity === true || raw.transition === "cut" || raw.transition?.type === "cut";
    const before = snapshot(previous, previous.duration);
    const after = snapshot(current, 0);
    const previousCharacters = characterMap(previous), currentCharacters = characterMap(current);

    if (reportCastChanges) {
      for (const id of previousCharacters.keys()) if (!currentCharacters.has(id)) diagnostics.push({
        code: "character-exits-film", severity: "info", shot: index + 1, character: id,
        message: `${id} is absent from shot ${index + 1}.`,
      });
      for (const id of currentCharacters.keys()) if (!previousCharacters.has(id)) diagnostics.push({
        code: "character-enters-film", severity: "info", shot: index + 1, character: id,
        message: `${id} enters in shot ${index + 1}.`,
      });
    }

    for (const id of currentCharacters.keys()) {
      if (!previousCharacters.has(id)) continue;
      const from = before.characters.get(id), to = after.characters.get(id);
      const dx = to.x - from.x, dy = to.worldY - from.worldY;
      const distance = Math.hypot(dx, dy), yaw = angleDistance(from.yaw ?? 0, to.yaw ?? 0);
      if (!cut && distance > maxPositionJump) diagnostics.push({
        code: "character-position-discontinuity", severity: "warning", shot: index + 1, character: id,
        distance: Number(distance.toFixed(2)), from: { x: from.x, y: from.worldY }, to: { x: to.x, y: to.worldY },
        message: `${id} jumps ${distance.toFixed(1)} world units between shots ${index} and ${index + 1}.`,
      });
      if (!cut && Math.abs(dy) > maxVerticalJump) diagnostics.push({
        code: "character-depth-discontinuity", severity: "warning", shot: index + 1, character: id,
        deltaY: Number(dy.toFixed(2)), message: `${id}'s depth position changes abruptly at shot ${index + 1}.`,
      });
      if (!cut && yaw > maxYawJump) diagnostics.push({
        code: "character-facing-discontinuity", severity: "warning", shot: index + 1, character: id,
        degrees: Number(yaw.toFixed(2)), message: `${id} turns abruptly across shot ${index + 1}.`,
      });
      if (from.holding && to.holding !== from.holding) {
        const explicitHandoff = (currentCharacters.get(id).actions ?? []).some((action) =>
          ["hold", "catch"].includes(action.type) && action.prop === from.holding && action.at <= 0.001);
        if (!explicitHandoff) diagnostics.push({ code: "held-prop-continuity-break", severity: "warning", shot: index + 1,
          character: id, prop: from.holding, message: `${id} was holding ${from.holding} at the previous shot's end but does not resume holding it.` });
      }
    }

    const previousProps = propMap(previous), currentProps = propMap(current);
    for (const [id, prop] of currentProps) {
      if (!previousProps.has(id) || cut) continue;
      const from = before.props.get(id), to = after.props.get(id);
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      if (distance > maxPositionJump * 1.25) diagnostics.push({ code: "prop-position-discontinuity", severity: "warning",
        shot: index + 1, prop: id, distance: Number(distance.toFixed(2)),
        message: `Prop ${id} moves ${distance.toFixed(1)} world units between shots ${index} and ${index + 1}.` });
    }
  }
  return diagnostics;
}

/**
 * Compile a complete agent-authored film and validate its shot boundaries.
 * continuity: report (default), strict, repair, or off.
 */
export function orchestrateFilm(input = {}, options = {}) {
  const mode = options.continuity ?? input.continuity ?? "report";
  if (!["report", "strict", "repair", "off"].includes(mode)) {
    throw new Error('continuity must be "report", "strict", "repair" or "off"');
  }
  const prepared = compileShots(input, { recover: options.recover === true || input.recover === true,
    recoveryOptions: options.recoveryOptions });
  const shots = prepared.shots;
  const repairDiagnostics = mode === "repair" ? repairShotStarts(shots, options.repair ?? {}) : [];
  const film = createFilm({ ...input, shots });
  const diagnostics = [...prepared.diagnostics, ...repairDiagnostics,
    ...(mode === "off" ? [] : continuityDiagnostics(film, shots, options))];
  const blocking = diagnostics.filter((item) => item.severity === "warning" || item.severity === "error");
  if (mode === "strict" && blocking.length) {
    throw new Error(`Film continuity validation failed: ${blocking.map((item) => item.message).join("; ")}`);
  }
  return {
    film,
    shots,
    diagnostics,
    orchestration: {
      mode,
      shotCount: film.shots.length,
      warningCount: blocking.length,
      recovered: prepared.diagnostics.length > 0,
      repaired: repairDiagnostics.length > 0,
    },
  };
}

/** Analyze continuity without modifying shot data. */
export function validateFilmContinuity(input = {}, options = {}) {
  return orchestrateFilm(input, { ...options, continuity: "report", recover: false }).diagnostics;
}

/** Return a copied film input with safe continuity handoffs applied. */
export function repairFilmContinuity(input = {}, options = {}) {
  return orchestrateFilm(input, { ...options, continuity: "repair" });
}
