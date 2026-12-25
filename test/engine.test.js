import { test } from "node:test";
import assert from "node:assert/strict";
import { createCharacter, characterGroup, expression, blend, EXPRESSIONS, HAIR_STYLES, POSES, runDrawCharacter } from "../src/index.js";

test("every combination renders finite SVG", () => {
  for (const hairStyle of HAIR_STYLES) for (const face of Object.keys(EXPRESSIONS)) for (const pose of Object.keys(POSES)) for (const yaw of [-28, 0, 28]) {
    const svg = characterGroup({ hairStyle }, { face, pose, yaw, id: "t" });
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
});
test("same input gives the same output", () => {
  assert.equal(characterGroup({}, { id: "a", yaw: 10 }), characterGroup({}, { id: "a", yaw: 10 }));
});
test("bad input explains itself", () => {
  assert.throws(() => createCharacter({ hairStyle: "mohawk", colour: 1 }), /unknown field.*hairStyle must be one of/);
  assert.throws(() => characterGroup({}, { pose: "fly" }), /Unknown pose/);
  assert.throws(() => characterGroup({}, { yaw: NaN }), /yaw/);
  assert.equal(runDrawCharacter({ face: "bored" }).ok, false);
});
test("expressions blend for animation", () => {
  const mid = blend(expression("neutral"), expression("happy"), 0.5);
  assert.ok(mid.smile > expression("neutral").smile && mid.smile < expression("happy").smile);
});
