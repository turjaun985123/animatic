/** Add props and sets without editing the engine. Plugins are code: register them from the host, never from agent input. */
import { PROPS, HOLDABLE, TOP, CUSTOM_PROPS } from "./props.js";
import { SETS, CUSTOM_SETS } from "./backdrop.js";

const check = (name, list, fn) => {
  if (typeof name !== "string" || !/^[\w-]+$/.test(name)) throw new Error("plugin name must be letters, digits, - or _");
  if (list.includes(name)) throw new Error(`"${name}" already exists`);
  if (typeof fn !== "function") throw new Error(`"${name}": needs a draw function`);
};
/** draw(size, color) returns SVG with the base centre at (0, 0). `top` (in sizes) makes it a surface. */
export function registerProp(name, { draw, color = "#999999", holdable = false, top } = {}) {
  check(name, PROPS, draw);
  CUSTOM_PROPS.set(name, { draw, color });
  PROPS.push(name);
  if (holdable) HOLDABLE.push(name);
  if (Number.isFinite(top)) TOP[name] = top;
}
/** draw(width, height, groundY) returns layers: [{ depth: 0..1, svg }]. */
export function registerSet(name, draw) {
  check(name, SETS, draw);
  CUSTOM_SETS.set(name, draw);
  SETS.push(name);
}
