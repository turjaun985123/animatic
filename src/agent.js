/** Tool definition and handler so any tool-calling agent can draw characters. */
import { characterGroup, svgDocument } from "./index.js";
import { LIMITS } from "./draw.js";
import { HAIR_STYLES, PALETTE } from "./spec.js";
import { EXPRESSIONS } from "./expression.js";
import { POSES } from "./body.js";
import { ACTIONS, GAIT_STYLES, REACTION_KINDS, GESTURE_KINDS, INTERACTION_KINDS } from "./timeline.js";
import { planScene, recoverScenePlan } from "./planner.js";
import { orchestrateFilm } from "./orchestrator.js";
import { TRACK_EASINGS } from "./tracks.js";
import { MOTION_PRESETS } from "./motion.js";
import { exportMp4, exportFilm } from "./export.js";
import { scriptToScene } from "./script.js";
import { SETS } from "./backdrop.js";
import { PROPS } from "./props.js";
import { storyboard } from "./storyboard.js";
import { toPng } from "./raster.js";
import { writeFile } from "node:fs/promises";

export const drawCharacterTool = {
  name: "draw_character",
  description: "Draw one 2.5D cartoon character and return it as SVG.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      character: {
        type: "object",
        description: `skin: ${Object.keys(PALETTE.skin).join("/")} or #rrggbb. hair: ${Object.keys(PALETTE.hair).join("/")} or #rrggbb.`,
        properties: {
          name: { type: "string" }, skin: { type: "string" }, hair: { type: "string" }, hairStyle: { enum: HAIR_STYLES },
          eyes: { type: "string" }, shirt: { type: "string" }, pants: { type: "string" }, shoes: { type: "string" },
          glasses: { type: "boolean" }, build: { enum: ["cute", "tall"] },
        },
      },
      face: { enum: Object.keys(EXPRESSIONS) },
      pose: { enum: Object.keys(POSES) },
      yaw: { type: "number", minimum: -LIMITS.yaw, maximum: LIMITS.yaw },
    },
  },
};
export function runDrawCharacter(input = {}) {
  try {
    const { character = {}, face, pose, yaw } = input;
    const group = characterGroup(character, { x: 256, y: 480, size: 90, face, pose, yaw, id: "agent" });
    return { ok: true, svg: svgDocument(512, 512, group) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

const number = { type: "number" }, text = { type: "string" };
const object = (properties, required = []) => ({ type: "object", additionalProperties: false, required, properties });
const list = (items) => ({ type: "array", items });
const characterSchema = drawCharacterTool.input_schema.properties.character;
const actionSchema = object({
  type: { enum: ACTIONS }, at: number, duration: number, to: number, view: { enum: ["side", "front"] }, text, audio: text,
  face: { enum: Object.keys(EXPRESSIONS) }, pose: { enum: Object.keys(POSES) }, yaw: number, on: text, prop: text, x: number, y: number,
  hand: { enum: ["left", "right", "both"] }, gesture: { enum: GESTURE_KINDS }, bend: { enum: [-1, 1] }, cadence: number, stride: number, amount: number, direction: { enum: [-1, 1] }, target: text, strength: { type: "number", minimum: 0, maximum: 2.5 },
  style: { enum: GAIT_STYLES }, kind: { enum: [...REACTION_KINDS, ...INTERACTION_KINDS] }, height: number, flightTime: number, distance: number, side: { enum: [-1, 1] }, spacing: number,
}, ["type", "at", "duration"]);
const intentSchema = object({
  id: text, actor: text, kind: { enum: ["move", "navigate", "approach", "follow", "interact", "speak", "gesture", "emote", "look-at", "wait", "pickup", "hold", "put", "throw", "catch", "carry"] },
  dependsOn: { anyOf: [text, list(text)] }, after: { anyOf: [text, list(text)] }, at: number, duration: number,
  target: text, x: number, y: number, distance: number, side: { enum: [-1, 1] }, style: { enum: GAIT_STYLES },
  interaction: { enum: INTERACTION_KINDS }, autoApproach: { type: "boolean" }, approachDuration: number, text, audio: text,
  hand: { enum: ["left", "right", "both"] }, gesture: { enum: GESTURE_KINDS }, face: { enum: Object.keys(EXPRESSIONS) },
  reaction: { enum: REACTION_KINDS }, yaw: number, prop: text, on: text, to: number, height: number, flightTime: number,
  strength: { type: "number", minimum: 0, maximum: 2.5 }, spacing: number,
}, ["id", "actor", "kind"]);
const trackEase = { enum: TRACK_EASINGS };
const motionSchema = object({
  preset: { enum: MOTION_PRESETS }, intensity: { type: "number", minimum: 0, maximum: 2.5 },
  hair: { type: "number", minimum: 0, maximum: 2.5 }, cloth: { type: "number", minimum: 0, maximum: 2.5 },
  head: { type: "number", minimum: 0, maximum: 2.5 }, body: { type: "number", minimum: 0, maximum: 2.5 }, arms: { type: "number", minimum: 0, maximum: 2.5 },
});
const trackSchema = object({
  root: list(object({ at: number, x: number, y: number, yaw: number, tilt: number, ease: trackEase }, ["at"])),
  pose: list(object({ at: number, value: { enum: Object.keys(POSES) }, ease: trackEase }, ["at", "value"])),
  face: list(object({ at: number, value: { enum: Object.keys(EXPRESSIONS) }, ease: trackEase }, ["at", "value"])),
  look: list(object({ at: number, x: number, y: number, ease: trackEase }, ["at"])),
  head: list(object({ at: number, yaw: number, tilt: number, ease: trackEase }, ["at"])),
});
const propSchema = object({ id: text, type: { enum: PROPS }, x: number, y: number, size: number, color: text, on: text, front: { type: "boolean" }, mass: { type: "number", exclusiveMinimum: 0, maximum: 20 }, friction: { type: "number", minimum: 0, maximum: 1 }, restitution: { type: "number", minimum: 0, maximum: 1 }, moves: list(object({ at: number, duration: number, x: number, y: number, arc: number }, ["at", "duration", "x"])) }, ["id", "type"]);
const obstacleSchema = object({ id: text, x: number, y: number, width: number, height: number, padding: number, visible: { type: "boolean" }, color: text,
  moves: list(object({ at: number, duration: number, x: number, y: number }, ["at", "duration"])) }, ["id", "x", "y", "width", "height"]);
const sceneProperties = {
  width: { type: "integer" }, height: { type: "integer" }, fps: { type: "integer" }, duration: number, background: text, ground: text, set: { enum: SETS },
  obstacles: list(obstacleSchema), intents: list(intentSchema), recover: { type: "boolean" },
  camera: list(object({ at: number, duration: number, x: number, y: number, zoom: number }, ["at", "duration"])),
  props: list(propSchema),
  characters: list(object({ id: text, x: number, y: number, size: number, yaw: number, face: { enum: Object.keys(EXPRESSIONS) }, pose: { enum: Object.keys(POSES) }, spec: characterSchema, actions: list(actionSchema), tracks: trackSchema, motion: motionSchema }, ["id", "x"])),
};
const lineSchema = object({
  who: text, text, audio: text, duration: number, wait: number, face: { enum: Object.keys(EXPRESSIONS) }, pose: { enum: Object.keys(POSES) },
  walk: { anyOf: [{ enum: ["left", "center", "right"] }, number] }, sit: text, stand: { type: "boolean" }, hold: text, put: { anyOf: [text, number, { type: "boolean" }] },
  interact: text, interaction: { enum: INTERACTION_KINDS },
  navigate: object({ x: number, y: number, style: { enum: GAIT_STYLES } }, ["x", "y"]),
  approach: text, approachDistance: number,
  formation: object({ target: text, x: number, y: number, spacing: number }, ["target", "x", "y"]),
  throw: object({ prop: text, to: number, height: number, flightTime: number }, ["prop", "to"]), catch: text,
  teamCarry: object({ target: text, prop: text, to: number }, ["target", "prop", "to"]),
});
const scriptProperties = {
  set: { enum: SETS }, title: text, width: { type: "integer" }, height: { type: "integer" }, fps: { type: "integer" }, closeUps: { type: "boolean" }, obstacles: list(obstacleSchema),
  cast: list(object({ id: text, spec: characterSchema, x: number, size: number, enter: { enum: ["left", "right"] }, voice: text, motion: motionSchema }, ["id"])),
  lines: list(lineSchema), props: list(propSchema),
};
const filmProperties = { ...scriptProperties, shots: list({ anyOf: [object(scriptProperties, ["cast", "lines"]), object({ ...sceneProperties, title: text, transition: { enum: ["cut", "fade", "match"] }, allowDiscontinuity: { type: "boolean" } }, ["duration", "characters"])] }),
  music: object({ file: text, volume: number }, ["file"]), fade: number,
  continuity: { enum: ["report", "strict", "repair", "off"] }, recover: { type: "boolean" } };

export const animateTool = {
  name: "animate_scene",
  description: `Render an MP4 from an agent-authored scene. Timestamped obstacle moves are supported and navigation deterministically replans against their evaluated positions. Set recover: true to safely shift dependency-conflicting intents or extend a short scene duration. Optionally provide intents as a dependency graph; the deterministic planner schedules them by actor/resource, lowers them into actions and validates the resulting scene. Intents support move, approach, follow, interact, speak, gesture, emote, look-at, wait, pickup, put, throw, catch and coordinated carry. Speaking may overlap movement; conflicting actor resources are serialized. Each character has id, x (pixels), optional spec and size, actions: {type, at, duration} with type ${ACTIONS.join("/")}. walk needs to (x); say needs text; face/pose/turn set expression, pose and yaw; hold/put pick up and release props. throw needs prop and destination to (x), with optional height and flightTime; catch needs prop and is validated against a previous throw. team-carry needs target character, box prop and destination to (x), moving both carriers together. reach uses two-bone IK. walk supports walk/run/sneak with planted-foot contacts. react supports anticipation, recoil, nod, shake and settle; gesture supports open, point, fist, pinch, thumbs-up, beckon and stop. interact supports handshake/high-five/push/pull/bump between characters, and push/pull/kick on props. Props accept mass, friction and restitution overrides. The engine calculates center-of-mass support margin, load balance, deterministic throw arcs, ball roll-out and coordinated two-person carrying from timestamps. navigate plans obstacle-aware 2D routes; approach stops at a character or prop interaction distance; follow tracks a moving character target with timestamp-stable route sampling; formation moves two characters together with synchronized routes. Scene obstacles are axis-aligned rectangles with optional clearance padding. crouch, fall and recover are procedural body actions. Declarative root/pose/face/look/head tracks and deterministic spring secondary motion are supported. set picks a layered background; camera accepts timed x/y/zoom moves.`,
  input_schema: object(sceneProperties, ["duration", "characters"]),
};
/** The host chooses the output file; the agent only describes the scene. */
export async function runAnimate(input, file, options) {
  try {
    let scene = input;
    let recoveryDiagnostics = [];
    if (input?.intents?.length && input.recover) {
      const recovered = recoverScenePlan(input);
      if (!recovered.ok) throw new Error(recovered.error);
      scene = recovered.scene;
      recoveryDiagnostics = recovered.diagnostics;
    } else if (input?.intents?.length) scene = planScene(input);
    return { ok: true, ...(await exportMp4(scene, file, options)), recoveryDiagnostics };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export const videoTool = {
  name: "make_video",
  description: `Make an MP4 from an agent-authored script or film. V4.0 can orchestrate scene intents shot-by-shot, validate character/prop continuity across cuts, optionally repair safe shot handoffs, and recover dependency timing or short scene durations. Use continuity: report (default), strict, repair or off, and recover: true for safe timing recovery. Obstacles may include timestamped moves; navigation replans against their current positions. Direct scenes and individual shots may include structured intents with dependsOn/after edges; the deterministic planner builds a resource-aware schedule and lowers high-level goals into validated character actions. It supports dynamic follow targets and can auto-approach before interactions or pickup. Script lines support dialogue, movement, expressions, obstacle-aware navigation, target approach, formation movement, holding/putting objects, throwing/catching props, and coordinated two-character box carrying. Direct scenes additionally support dependency-driven intent plans, resource-aware action scheduling, automatic approach-before-interact/pickup, dynamic follow targets, root/pose/face/gaze/head tracks, planted-foot locomotion, hand gestures, crouch/fall/recover, two-hand reach IK, deterministic secondary motion, character push/pull contacts, prop push/pull/kicks, object mass/friction/restitution, balance estimation, timestamped moving obstacles, dynamic route replanning, and visibility-graph path planning. set: ${SETS.join("/")}. For several parts use {shots: [...], music: {file, volume}}.`,
  input_schema: object(filmProperties),
};
async function toFilm(input, options) {
  // Script-format shots are compiled first; direct scene shots retain their
  // intent DAG so the film orchestrator can recover and report per-shot fixes.
  const toShot = (shot) => shot.lines ? scriptToScene(shot, options) : shot;
  const prepared = input.shots
    ? { ...input, shots: await Promise.all(input.shots.map(toShot)) }
    : { ...input, shots: [await toShot(input)], fade: 0 };
  const result = orchestrateFilm(prepared, {
    continuity: input.continuity ?? "report",
    recover: input.recover === true,
  });
  return { ...prepared, shots: result.shots, orchestration: result.orchestration, diagnostics: result.diagnostics };
}
export async function runMakeVideo(input, file, options) {
  try {
    const film = await toFilm(input, options);
    return { ok: true, ...(await exportFilm(film, file, options)) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export const previewTool = {
  name: "preview_video",
  description: "Draw a storyboard PNG (one picture per beat) from the same input as make_video. Shot continuity can be reported, strictly validated or safely repaired before preview.",
  input_schema: videoTool.input_schema,
};
/** The host chooses the output file. */
export async function runPreview(input, file, options) {
  try {
    await writeFile(file, await toPng(storyboard(await toFilm(input, options))));
    return { ok: true, file };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
