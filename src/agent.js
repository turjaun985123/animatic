/** Tool definition and handler so any tool-calling agent can draw characters. */
import { characterGroup, svgDocument } from "./index.js";
import { LIMITS } from "./draw.js";
import { HAIR_STYLES, PALETTE } from "./spec.js";
import { EXPRESSIONS } from "./expression.js";
import { POSES } from "./body.js";
import { ACTIONS } from "./timeline.js";
import { exportMp4, exportFilm } from "./export.js";
import { scriptToScene } from "./script.js";
import { SETS } from "./backdrop.js";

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

export const animateTool = {
  name: "animate_scene",
  description: `Render an MP4 from a scene. Each character has id, x (pixels), optional spec and size, and actions: {type, at, duration} with type ${ACTIONS.join("/")}. walk needs "to" (x) and shows a side view unless "view" is "front", say needs "text" and may take "audio" (file name of a voice recording), face needs "face" (${Object.keys(EXPRESSIONS).join("/")}), pose needs "pose" (${Object.keys(POSES).join("/")}), turn needs "yaw", sit needs "on" (a chair id; walk next to it first), hold needs "prop" (an item id). props: list of {id, type: chair/table/ball/phone/box/cup, x, size, color, on (table or box id), moves: [{at, duration, x, y, arc}]}. set picks a layered background. camera: list of {at, duration, x, y, zoom 1-4}; x,y is the point to centre on.`,
  input_schema: {
    type: "object",
    required: ["duration", "characters"],
    properties: {
      width: { type: "integer" }, height: { type: "integer" }, fps: { type: "integer" }, duration: { type: "number" },
      background: { type: "string" }, ground: { type: "string" }, set: { enum: SETS }, camera: { type: "array", items: { type: "object" } }, props: { type: "array", items: { type: "object" } }, characters: { type: "array", items: { type: "object" } },
    },
  },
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
  description: `Make an MP4 from a script or film. Simplest form: {set, title, cast: [{id, spec}], lines: [{who, text, face, pose, audio}]}; timing and camera are automatic. set: ${SETS.join("/")}. For several parts use {shots: [...], music: {file, volume}}.`,
  input_schema: { type: "object", properties: { set: { enum: SETS }, title: { type: "string" }, cast: { type: "array" }, lines: { type: "array" }, shots: { type: "array" }, music: { type: "object" }, fade: { type: "number" } } },
};
export async function runMakeVideo(input, file, options) {
  try {
    const toShot = (s) => (s.lines ? scriptToScene(s, options) : s);
    const film = input.shots ? { ...input, shots: await Promise.all(input.shots.map(toShot)) } : { shots: [await toShot(input)], fade: 0 };
    return { ok: true, ...(await exportFilm(film, file, options)) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
