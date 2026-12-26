/** Tool definition and handler so any tool-calling agent can draw characters. */
import { characterGroup, svgDocument } from "./index.js";
import { LIMITS } from "./draw.js";
import { HAIR_STYLES, PALETTE } from "./spec.js";
import { EXPRESSIONS } from "./expression.js";
import { POSES } from "./body.js";
import { ACTIONS, GAIT_STYLES, REACTION_KINDS, GESTURE_KINDS, INTERACTION_KINDS } from "./timeline.js";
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
  style: { enum: GAIT_STYLES }, kind: { enum: [...REACTION_KINDS, ...INTERACTION_KINDS] },
}, ["type", "at", "duration"]);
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
const propSchema = object({ id: text, type: { enum: PROPS }, x: number, y: number, size: number, color: text, on: text, front: { type: "boolean" }, moves: list(object({ at: number, duration: number, x: number, y: number, arc: number }, ["at", "duration", "x"])) }, ["id", "type"]);
const sceneProperties = {
  width: { type: "integer" }, height: { type: "integer" }, fps: { type: "integer" }, duration: number, background: text, ground: text, set: { enum: SETS },
  camera: list(object({ at: number, duration: number, x: number, y: number, zoom: number }, ["at", "duration"])),
  props: list(propSchema),
  characters: list(object({ id: text, x: number, y: number, size: number, yaw: number, face: { enum: Object.keys(EXPRESSIONS) }, pose: { enum: Object.keys(POSES) }, spec: characterSchema, actions: list(actionSchema), tracks: trackSchema, motion: motionSchema }, ["id", "x"])),
};
const lineSchema = object({
  who: text, text, audio: text, duration: number, wait: number, face: { enum: Object.keys(EXPRESSIONS) }, pose: { enum: Object.keys(POSES) },
  walk: { anyOf: [{ enum: ["left", "center", "right"] }, number] }, sit: text, stand: { type: "boolean" }, hold: text, put: { anyOf: [text, number, { type: "boolean" }] },
  interact: text, interaction: { enum: INTERACTION_KINDS },
});
const scriptProperties = {
  set: { enum: SETS }, title: text, width: { type: "integer" }, height: { type: "integer" }, fps: { type: "integer" }, closeUps: { type: "boolean" },
  cast: list(object({ id: text, spec: characterSchema, x: number, size: number, enter: { enum: ["left", "right"] }, voice: text, motion: motionSchema }, ["id"])),
  lines: list(lineSchema), props: list(propSchema),
};
const filmProperties = { ...scriptProperties, shots: list({ anyOf: [object(scriptProperties, ["cast", "lines"]), object({ ...sceneProperties, title: text }, ["duration", "characters"])] }), music: object({ file: text, volume: number }, ["file"]), fade: number };

export const animateTool = {
  name: "animate_scene",
  description: `Render an MP4 from a scene. Each character has id, x (pixels), optional spec and size, actions: {type, at, duration} with type ${ACTIONS.join("/")}. walk needs "to" (x) and shows a side view unless "view" is "front", say needs "text" and may take "audio", face needs "face" (${Object.keys(EXPRESSIONS).join("/")}), pose needs "pose" (${Object.keys(POSES).join("/")}), turn needs "yaw", sit needs "on", hold needs "prop", put takes optional x or on. reach needs hand (left/right) and world-space x,y; it solves two-bone IK. walk accepts style walk/run/sneak and uses planted-foot IK during stance with smooth swing recovery. react supports anticipate/recoil/nod/shake/settle; gesture supports open/point/fist/pinch/thumbs-up/beckon/stop. interact uses {target, kind} for character handshake/high-five/push/bump or prop push/kick; the engine validates targets, resolves character spacing and produces deterministic contact impulses. crouch, fall and recover are procedural body actions. Declarative tracks are optional keyframes: root [{at,x,y,yaw,tilt,ease}], pose/face [{at,value,ease}], look [{at,x,y,ease}], and head [{at,yaw,tilt,ease}]. Tracks and interaction responses are sampled deterministically. Optional character motion config {preset: natural/soft/stiff/heavy/off, intensity: 0-2.5, hair/cloth/head/body/arms: 0-2.5} adds deterministic damped-spring follow-through; omit it to preserve legacy motion. props: list of {id, type: chair/table/ball/phone/box/cup, x, size, color, on (table or box id), moves: [{at, duration, x, y, arc}]}. set picks a layered background. camera: list of {at, duration, x, y, zoom 1-4}; x,y is the point to centre on.`,
  input_schema: object(sceneProperties, ["duration", "characters"]),
};
/** The host chooses the output file; the agent only describes the scene. */
export async function runAnimate(input, file, options) {
  try {
    return { ok: true, ...(await exportMp4(input, file, options)) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export const videoTool = {
  name: "make_video",
  description: `Make an MP4 from an agent-authored script or film. Simplest form: {set, title, cast: [{id, spec}], lines: [{who, text, face, pose, audio}]}; timing and camera are automatic. For direct scene shots, characters can use root/pose/face/gaze/head tracks, planted-foot locomotion, timed reactions, hand gestures, crouch/fall/recover, two-hand reach IK, deterministic secondary motion and interaction actions for handshakes, high-fives, pushes, bumps and prop kicks. set: ${SETS.join("/")}. For several parts use {shots: [...], music: {file, volume}}.`,
  input_schema: object(filmProperties),
};
async function toFilm(input, options) {
  const toShot = (s) => (s.lines ? scriptToScene(s, options) : s);
  return input.shots ? { ...input, shots: await Promise.all(input.shots.map(toShot)) } : { shots: [await toShot(input)], fade: 0 };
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
  description: "Draw a storyboard PNG (one picture per beat) from the same input as make_video. Check it before rendering.",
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
