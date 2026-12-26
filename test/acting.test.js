import { test } from "node:test";
import assert from "node:assert/strict";
import { createScene, renderScene, statesAt, stateAt, propAt, voicedProgress, scriptToScene, characterGroup } from "../src/index.js";
import { solveIK } from "../src/rig.js";

test("IK reaches targets and clamps those too far", () => {
  const near = solveIK([0, 0], [3, 4], 4, 4);
  assert.ok(Math.hypot(near.end[0] - 3, near.end[1] - 4) < 1e-6);
  const far = solveIK([0, 0], [100, 0], 4, 4);
  assert.ok(Math.abs(far.end[0] - 8) < 1e-3);
});
test("the profile view shows held items", () => {
  const svg = characterGroup({}, { side: 1, step: 1, held: () => '<g id="item"/>', id: "a" });
  assert.match(svg, /id="item"/);
});
test("listeners look at the speaker", () => {
  const s = createScene({ duration: 3, characters: [{ id: "a", x: 200, actions: [{ type: "say", at: 0, duration: 2, text: "hi there" }] }, { id: "b", x: 900 }] });
  assert.ok(statesAt(s, 1)[1].face.lookX < 0);
});
test("a put item stays where it was left", () => {
  const s = createScene({ duration: 6, props: [{ id: "m", type: "cup", x: 300 }], characters: [{ id: "a", x: 250, actions: [{ type: "hold", at: 0, duration: 1, prop: "m" }, { type: "put", at: 2, duration: 1, x: 700 }] }] });
  assert.equal(propAt(s, s.props[0], 5).x, 700);
  for (const t of [0.1, 0.3, 2.5, 5]) assert.doesNotMatch(renderScene(s, t), /NaN|undefined/);
});
test("a jump crouches before leaving the floor", () => {
  const ch = { id: "a", x: 0, actions: [{ type: "jump", at: 0, duration: 1 }] };
  assert.ok(stateAt(ch, 0.09).crouch > 0.9);
  assert.equal(stateAt(ch, 0.09).air, 0);
  assert.ok(stateAt(ch, 0.5).air > 0);
});
test("vertical video keeps neighbours apart", async () => {
  const s = await scriptToScene({ width: 720, height: 1280, cast: [{ id: "a" }, { id: "b" }, { id: "c" }], lines: [{ who: "a", text: "hi" }] });
  assert.ok(s.characters[1].x - s.characters[0].x >= s.characters[0].size * 2.7);
});
test("a script walks to a far item and can put it down", async () => {
  const s = await scriptToScene({ cast: [{ id: "a", x: 1000 }], props: [{ id: "m", type: "cup", x: 300 }], lines: [{ who: "a", hold: "m" }, { who: "a", put: 500 }] });
  assert.deepEqual(s.characters[0].actions.map((a) => a.type), ["walk", "hold", "put"]);
});
test("mouth shapes wait during silence", () => {
  const voice = [0.5, 0, 0, 0.5];
  assert.equal(voicedProgress(voice, 1), voicedProgress(voice, 3));
});
test("gestures use the free hand while holding", () => {
  const ch = { id: "a", x: 0, actions: [{ type: "hold", at: 0, duration: 1, prop: "m" }, { type: "pose", at: 2, duration: 2, pose: "point" }] };
  assert.ok(stateAt(ch, 3).arms.armL[0] > 80);
  assert.ok(Math.abs(stateAt(ch, 3).arms.armR[0] - 35) <= 1.5); // idle motion
});
