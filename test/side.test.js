import { test } from "node:test";
import assert from "node:assert/strict";
import { characterGroup, stateAt, createScene, HAIR_STYLES, EXPRESSIONS } from "../src/index.js";

const walk = (to, extra = {}) => ({ id: "a", x: 500, actions: [{ type: "walk", at: 0, duration: 2, to, ...extra }] });
test("walking faces the direction of travel, then returns to front", () => {
  assert.equal(stateAt(walk(900), 1).side, 1);
  assert.equal(stateAt(walk(100), 1).side, -1);
  assert.equal(stateAt(walk(900), 0.01).side, 0);
  assert.equal(stateAt(walk(900), 2.5).side, 0);
  assert.equal(stateAt(walk(900, { view: "front" }), 1).side, 0);
});
test("every hair and face draws in profile", () => {
  for (const hairStyle of HAIR_STYLES) for (const face of Object.keys(EXPRESSIONS)) for (const side of [-1, 1])
    assert.doesNotMatch(characterGroup({ hairStyle, glasses: true }, { side, face, step: 1.3, id: "s" }), /NaN|undefined/);
});
test("view is validated", () => {
  assert.throws(() => createScene({ duration: 2, characters: [walk(1, { view: "top" })] }), /view/);
});
