import { test } from "node:test";
import assert from "node:assert/strict";
import { createScene, stateAt, renderScene, characterGroup, EXPRESSIONS, expression, animateTool, ACTIONS, GESTURE_KINDS } from "../src/index.js";

const one = (actions = [], tracks = {}) => ({ id: "a", x: 320, size: 60, actions, tracks });

test("new facial expressions are registered and render finite SVG", () => {
  for (const name of ["concerned", "determined", "confused", "disgusted", "fearful"]) {
    assert.ok(EXPRESSIONS[name]);
    assert.doesNotThrow(() => expression(name));
    assert.doesNotMatch(characterGroup({}, { face: name, id: "face" }), /NaN|undefined|Infinity/);
  }
});

test("head track interpolates yaw and tilt independently", () => {
  const ch = one([], { head: [{ at: 0, yaw: -20, tilt: 4 }, { at: 2, yaw: 20, tilt: -4 }] });
  assert.equal(stateAt(ch, 0).headYaw, -20);
  const mid = stateAt(ch, 1);
  assert.ok(Math.abs(mid.headYaw) < 0.01);
  assert.ok(Math.abs(mid.headTilt) < 0.01);
  assert.equal(stateAt(ch, 2).headYaw, 20);
  assert.throws(() => createScene({ duration: 2, characters: [one([], { head: [{ at: 0, yaw: 60 }] })] }), /yaw must be between -45 and 45/);
});

test("hand gestures affect only the requested hand and fade outside the action", () => {
  const ch = one([{ type: "gesture", hand: "left", gesture: "point", at: 1, duration: 1 }]);
  const before = stateAt(ch, 0.5), active = stateAt(ch, 1.5), after = stateAt(ch, 2.5);
  assert.equal(before.handGestures.left, null);
  assert.equal(active.handGestures.left.kind, "point");
  assert.equal(active.handGestures.right, null);
  assert.equal(after.handGestures.left, null);
  const svg = renderScene(createScene({ duration: 3, characters: [ch] }), 1.5);
  assert.match(svg, /stroke-linecap="round"/);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
});

test("a carried prop leaves the free hand available for gestures", () => {
  const ch = one([
    { type: "hold", prop: "cup", at: 0, duration: 1 },
    { type: "gesture", hand: "right", gesture: "point", at: 1.5, duration: 1 },
  ]);
  const active = stateAt(ch, 2);
  assert.equal(active.handGestures.left.kind, "point");
  assert.equal(active.handGestures.right, null);
});

test("both-hand gestures reserve both hands and reject overlap", () => {
  assert.throws(() => createScene({ duration: 3, characters: [one([
    { type: "gesture", hand: "both", gesture: "stop", at: 0, duration: 2 },
    { type: "gesture", hand: "left", gesture: "point", at: 1, duration: 1 },
  ])] }), /overlaps another gesture/);
  assert.throws(() => createScene({ duration: 2, characters: [one([{ type: "gesture", hand: "both", gesture: "claw", at: 0, duration: 1 }])] }), /gesture must be/);
});

test("crouch, fall and recover are deterministic body actions", () => {
  const ch = one([
    { type: "crouch", amount: 0.9, at: 0, duration: 1 },
    { type: "fall", direction: -1, at: 1.2, duration: 0.6 },
    { type: "recover", at: 2, duration: 1 },
  ]);
  assert.ok(stateAt(ch, 0.5).crouch > 0.5);
  assert.ok(stateAt(ch, 1.5).bodyTilt < -20);
  assert.ok(stateAt(ch, 1.9).bodyTilt < -70);
  assert.ok(Math.abs(stateAt(ch, 2.5).bodyTilt) < 45);
  assert.ok(Math.abs(stateAt(ch, 3.1).bodyTilt) < 0.01);
  assert.doesNotMatch(renderScene(createScene({ duration: 3.2, characters: [ch] }), 2.5), /NaN|undefined|Infinity/);
});

test("agent tool schema advertises V3.4 acting controls", () => {
  assert.ok(ACTIONS.includes("gesture") && ACTIONS.includes("fall"));
  assert.ok(GESTURE_KINDS.includes("thumbs-up"));
  const schema = animateTool.input_schema.properties.characters.items.properties;
  assert.ok(schema.tracks.properties.head);
  assert.ok(schema.actions.items.properties.gesture);
});

test("head turn, hand gesture and full-body tilt render with profile and front views", () => {
  for (const side of [0, 1, -1]) {
    const svg = characterGroup({}, { id: `v${side}`, side, headYaw: 22, headTilt: -5, bodyTilt: 65, handGestures: { left: { kind: "open", weight: 1 }, right: { kind: "point", weight: 0.8 } } });
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    assert.match(svg, /rotate\(/);
  }
});
