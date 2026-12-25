/** Tool definition and handler so any tool-calling agent can draw characters. */
import { characterGroup, svgDocument } from "./index.js";
import { LIMITS } from "./draw.js";
import { HAIR_STYLES, PALETTE } from "./spec.js";
import { EXPRESSIONS } from "./expression.js";
import { POSES } from "./body.js";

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
