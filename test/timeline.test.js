import { test } from "node:test";
import assert from "node:assert/strict";
import { createScene, renderScene, stateAt, runAnimate } from "../src/index.js";

const ch = { id: "a", x: 100, actions: [{ type: "walk", at: 0, duration: 2, to: 500 }, { type: "say", at: 3, duration: 1, text: "hello <there>" }] };
const scene = createScene({ duration: 5, characters: [ch] });

test("walking moves, steps, and stops at the target", () => {
  assert.equal(stateAt(ch, 0).x, 100);
  assert.notEqual(stateAt(ch, 1).step, null);
  assert.equal(stateAt(ch, 4).x, 500);
  assert.equal(stateAt(ch, 4).step, null);
});
test("talking opens the mouth and escapes the bubble text", () => {
  assert.ok(stateAt(ch, 3.15).face.mouth > 0.2);
  const svg = renderScene(scene, 3.15);
  assert.match(svg, /&#60;there&#62;/);
  assert.doesNotMatch(svg, /NaN|undefined/);
});
test("frames are deterministic", () => assert.equal(renderScene(scene, 1.234), renderScene(scene, 1.234)));
test("mistakes are reported together", async () => {
  const bad = { duration: 2, characters: [{ id: "a", x: 0, actions: [{ type: "fly", at: 0, duration: 1 }, { type: "walk", at: 0, duration: 1 }] }] };
  assert.throws(() => createScene(bad), /type must be one of.*missing "to"/);
  assert.equal((await runAnimate(bad, "x.mp4")).ok, false);
});
