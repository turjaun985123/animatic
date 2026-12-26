import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, compileScene, createScene, evaluateFrame, renderFrame, stateAt } from "../src/index.js";
import { animateTool } from "../src/agent.js";

const trackedScene = () => ({
  width: 640, height: 360, fps: 24, duration: 4,
  characters: [{ id: "actor", x: 100, tracks: {
    root: [
      { at: 0, x: 100, yaw: 0, ease: "linear" },
      { at: 2, x: 300, yaw: 20, y: -12 },
    ],
    pose: [{ at: 0, value: "stand", ease: "linear" }, { at: 2, value: "wave" }],
    face: [{ at: 0, value: "neutral", ease: "linear" }, { at: 2, value: "happy" }],
    look: [{ at: 0, x: 0, y: 0, ease: "linear" }, { at: 2, x: 0.8, y: -0.4 }],
  } }],
});

test("agent keyframe tracks interpolate root, pose, face and gaze independently", () => {
  const scene = trackedScene();
  const state = stateAt(scene.characters[0], 1);
  assert.equal(state.x, 200);
  assert.equal(state.yOffset, -6);
  assert.equal(state.yaw, 10);
  assert.ok(Math.abs(state.arms.armR[0] + state.breath * 1.5 - 51) < 1e-8);
  assert.ok(Math.abs(state.face.smile - 0.625) < 1e-8);
  assert.equal(state.face.lookX, 0.4);
  assert.equal(state.face.lookY, -0.2);
});

test("compiled tracks are immutable and produce deterministic SVG frames", () => {
  const source = trackedScene();
  const compiled = compileScene(source);
  source.characters[0].tracks.root[1].x = 999;
  assert.equal(evaluateFrame(compiled, 1)[0].x, 200);
  assert.equal(renderFrame(compiled, 1), renderFrame(compiled, 1));
  assert.ok(Object.isFrozen(compiled.characters[0].tracks.root));
  assert.doesNotMatch(renderFrame(compiled, 1), /NaN|undefined/);
});

test("track easing supports linear, smooth, ease-in, ease-out and hold", () => {
  const stateFor = (ease) => stateAt({ id: "a", x: 0, tracks: { root: [{ at: 0, x: 0, ease }, { at: 2, x: 100 }] } }, 1).x;
  assert.equal(stateFor("linear"), 50);
  assert.equal(stateFor("smooth"), 50);
  assert.equal(stateFor("ease-in"), 25);
  assert.equal(stateFor("ease-out"), 75);
  assert.equal(stateFor("hold"), 0);
});

test("two hands can reach different world-space targets at the same time", () => {
  const input = {
    width: 640, height: 360, fps: 24, duration: 3,
    characters: [{ id: "actor", x: 240, actions: [
      { type: "reach", hand: "left", at: 0, duration: 1, x: 180, y: 240, bend: -1 },
      { type: "reach", hand: "right", at: 0, duration: 1, x: 310, y: 230 },
    ] }],
  };
  const scene = createScene(input);
  const state = stateAt(scene.characters[0], 0.5);
  assert.deepEqual([state.reachLeft.x, state.reachLeft.y, state.reachLeft.bend], [180, 240, -1]);
  assert.deepEqual([state.reachRight.x, state.reachRight.y], [310, 230]);
  assert.doesNotMatch(renderFrame(scene, 0.5), /NaN|undefined/);
});

test("tracks compose with the existing action timeline and profile renderer", () => {
  const input = {
    width: 640, height: 360, fps: 24, duration: 3,
    characters: [{ id: "walker", x: 50, actions: [
      { type: "walk", at: 0, duration: 2, to: 400 },
      { type: "reach", hand: "right", at: 0.4, duration: 0.8, x: 360, y: 240 },
    ] }],
  };
  const frame = renderFrame(input, 0.8);
  assert.match(frame, /<svg/);
  assert.doesNotMatch(frame, /NaN|undefined/);
  assert.ok(stateAt(input.characters[0], 0.8).step !== null);
});

test("invalid tracks and invalid reach constraints fail with actionable errors", () => {
  const duplicate = trackedScene();
  duplicate.characters[0].tracks.pose[1].at = 0;
  assert.throws(() => createScene(duplicate), /key times must be unique/);
  const unknown = trackedScene();
  unknown.characters[0].tracks.mood = [];
  assert.throws(() => createScene(unknown), /unknown track channel/);
  const badEase = trackedScene();
  badEase.characters[0].tracks.root[0].ease = "elastic";
  assert.throws(() => createScene(badEase), /ease must be/);
  const badReach = { width: 640, height: 360, fps: 24, duration: 2, characters: [{ id: "a", x: 0, actions: [{ type: "reach", hand: "both", at: 0, duration: 1, x: 30, y: 40 }] }] };
  assert.throws(() => createScene(badReach), /hand must be left or right/);
});

test("agent-facing tool schema advertises motion tracks and reach actions", () => {
  assert.ok(ACTIONS.includes("reach"));
  const character = animateTool.input_schema.properties.characters.items;
  assert.ok(character.properties.tracks.properties.root);
  assert.ok(character.properties.tracks.properties.pose);
});
