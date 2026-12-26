import { test } from "node:test";
import assert from "node:assert/strict";
import { stateAt, characterGroup, POSES } from "../src/index.js";
import { visemeAt } from "../src/visemes.js";

test("vowels shape the mouth", () => {
  assert.ok(visemeAt("a", 0.2).open > visemeAt("i", 0.2).open);
  assert.ok(visemeAt("i", 0.2).wide > visemeAt("o", 0.2).wide);
  assert.ok(visemeAt("কা", 0.2).open > visemeAt("কি", 0.2).open);
});
test("lips close at the start of m, b, p sounds", () => {
  assert.equal(visemeAt("মা", 0.1).open, 0);
  assert.ok(visemeAt("মা", 0.5).open > 0.5);
  assert.equal(visemeAt("pa", 0.05).open, 0);
});
test("silent outside the line", () => assert.equal(visemeAt("hi", 1.2).open, 0));
test("turning into a walk narrows briefly", () => {
  const ch = { id: "a", x: 0, actions: [{ type: "walk", at: 0, duration: 3, to: 600 }] };
  const widths = Array.from({ length: 90 }, (_, i) => stateAt(ch, i / 30).squash);
  assert.ok(Math.min(...widths) < 0.8);
  assert.equal(stateAt(ch, 1.5).squash, 1);
});
test("new gestures draw and animate", () => {
  for (const pose of ["point", "think", "clap"]) assert.doesNotMatch(characterGroup({}, { pose, id: "g" }), /NaN/);
  assert.ok(POSES.clap);
  const ch = { id: "a", x: 0, actions: [{ type: "pose", at: 0, duration: 2, pose: "clap" }] };
  assert.notEqual(stateAt(ch, 1).arms.armR[1], stateAt(ch, 1.17).arms.armR[1]);
});
