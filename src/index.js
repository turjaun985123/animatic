import { n, ellipse, LIMITS } from "./draw.js";
import { createCharacter } from "./spec.js";
import { expression } from "./expression.js";
import { projector, drawFace } from "./head.js";
import { hairBack, hairFront } from "./hair.js";
import { drawBody } from "./body.js";
import { drawSide } from "./side.js";

export { createCharacter, PALETTE, HAIR_STYLES } from "./spec.js";
export { expression, blend, EXPRESSIONS } from "./expression.js";
export { POSES } from "./body.js";

export { LIMITS } from "./draw.js";
let serial = 0;

/** A character as an SVG group with its feet at (x, y). Angles are in degrees. */
export function characterGroup(spec, opts = {}) {
  const c = createCharacter(spec);
  const { x = 0, y = 0, size = 60, yaw = 0, pitch = 0, tilt = 0, pose = "stand", face = "neutral", bodyOnly = false, sway = 0, step = null, sit = 0, held = null, side = 0, squash = 1, crouch = 0, reach = null, footPlant = null, footContact = null, footPlantLift = 0, air = 0, id = `ch${serial++}` } = opts;
  for (const [key, v] of Object.entries({ x, y, size, yaw, pitch, tilt, sway })) if (!Number.isFinite(v)) throw new Error(`${key} must be a number`);
  const clamp = (v, m) => (Math.min(m, Math.max(-m, v)) * Math.PI) / 180;
  const a = clamp(yaw, LIMITS.yaw), b = clamp(pitch, LIMITS.pitch), r = size;
  const ex = typeof face === "string" ? expression(face) : { ...expression(), ...face };
  const p = projector(a, b, r);
  // the shadow stays on the floor, and shrinks, while the character is in the air
  const grow = Math.max(0.5, 1 - air / (r * 4));
  const shadow = (foot) => ellipse(0, foot + r * 0.1 + air, r * 0.95 * grow, r * 0.17 * grow, "#2b1c3a", 'opacity="0.16"');
  if (side) { // 1 faces right, -1 faces left
    const mirroredReach = reach && (reach.left || reach.right) ? {
      left: reach.left && { ...reach.left, x: reach.left.x * Math.sign(side) },
      right: reach.right && { ...reach.right, x: reach.right.x * Math.sign(side) },
    } : reach && { ...reach, x: reach.x * Math.sign(side) };
    const view = drawSide(c, ex, r, step ?? 0, sway, { pose, sit, held, reach: mirroredReach, footPlant, footContact, footPlantLift });
    return `<g transform="translate(${n(x)} ${n(y - view.foot)})">${shadow(view.foot)}<g transform="scale(${n((side < 0 ? -1 : 1) * squash)} 1)">${view.svg}</g></g>`;
  }
  const body = drawBody(c, r, a, pose, step, { sit, held, crouch, reach, footPlant, footContact, footPlantLift });
  const roll = `rotate(${n(Math.min(LIMITS.tilt, Math.max(-LIMITS.tilt, tilt)))} 0 ${n(r * 0.9)})`;
  const lower = `translate(0 ${n(body.drop)})`;
  const head = bodyOnly ? "" : `<g transform="${lower} ${roll}">${drawFace(c, ex, p, r, id, a)}${hairFront(c, p, r, a)}</g>`;
  const behind = `<g transform="${lower} ${roll}">${hairBack(c, r, a, sway)}</g>`;
  const figure = squash === 1 ? behind + body.svg + head : `<g transform="scale(${n(squash)} 1)">${behind}${body.svg}${head}</g>`;
  return `<g transform="translate(${n(x)} ${n(y - body.foot)})">${shadow(body.foot)}${figure}</g>`;
}
export function svgDocument(width, height, content, background = "#fdf3ea") {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/>${content}</svg>`;
}
export { drawCharacterTool, runDrawCharacter, animateTool, runAnimate, videoTool, runMakeVideo, previewTool, runPreview } from "./agent.js";
export { registerProp, registerSet } from "./plugins.js";
export { espeakProvider, speak } from "./tts.js";
export { createScene, compileScene, evaluateFrame, renderFrame, renderScene, stateAt, statesAt, voicedProgress, cameraAt, propAt, ACTIONS, GAIT_STYLES, REACTION_KINDS } from "./timeline.js";
export { TRACK_CHANNELS, TRACK_EASINGS } from "./tracks.js";
export { SETS } from "./backdrop.js";
export { exportMp4 } from "./export.js";
export { PROPS } from "./props.js";
export { scriptToScene } from "./script.js";
export { createFilm, renderShot } from "./film.js";
export { exportFilm, soundArgs } from "./export.js";
export { lineSeconds, frameShot, toSrt } from "./script.js";
export { storyboard } from "./storyboard.js";
