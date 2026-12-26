import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS, animateTool, createScene, evaluateFrame, planPath, pathDistance, obstacleAt, obstaclesAt,
  renderFrame, samplePath, scriptToScene, stateAt, statesAt,
} from "../src/index.js";

const base = (characters, extras = {}) => ({
  width: 640, height: 360, fps: 15, duration: 6, set: "plain", characters, ...extras,
});

function insideRect(point, obstacle, padding = 0) {
  return point.x > obstacle.x - padding && point.x < obstacle.x + obstacle.width + padding
    && point.y > obstacle.y - padding && point.y < obstacle.y + obstacle.height + padding;
}

test("visibility graph finds a deterministic shortest route around inflated obstacles", () => {
  const obstacle = { id: "wall", x: 250, y: 220, width: 120, height: 120 };
  const first = planPath({ x: 100, y: 280 }, { x: 500, y: 280 }, [obstacle], { clearance: 20 });
  const second = planPath({ x: 100, y: 280 }, { x: 500, y: 280 }, [obstacle], { clearance: 20 });
  assert.deepEqual(first, second);
  assert.ok(first.distance > 400);
  assert.ok(first.points.length >= 3);
  for (const point of first.points) assert.equal(insideRect(point, obstacle, 20), false);
  assert.ok(pathDistance(first.points) > 0);
});

test("direct routes and normalized-distance path sampling are stable", () => {
  const route = planPath({ x: 0, y: 0 }, { x: 100, y: 0 });
  assert.deepEqual(route.points, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
  assert.deepEqual(samplePath(route.points, 0.25), { x: 25, y: 0 });
  assert.deepEqual(samplePath(route.points, 1.5), { x: 100, y: 0 });
});

test("path planning rejects blocked endpoints and malformed obstacle geometry", () => {
  const obstacle = { id: "wall", x: 10, y: 10, width: 40, height: 40 };
  assert.throws(() => planPath({ x: 20, y: 20 }, { x: 100, y: 100 }, [obstacle]), /start is inside obstacle/);
  assert.throws(() => planPath({ x: 0, y: 0 }, { x: 20, y: 20 }, [obstacle]), /destination is inside obstacle/);
  assert.throws(() => planPath({ x: 0, y: 0 }, { x: 100, y: 0 }, [{ id: "bad", x: 0, y: 0, width: -1, height: 4 }]), /positive width\/height/);
  assert.throws(() => planPath({ x: 0, y: 0 }, { x: 100, y: 0 }, [], { clearance: -1 }), /clearance/);
});

test("navigate follows a precomputed 2D route around a visible stage obstacle", () => {
  const obstacle = { id: "bench", x: 245, y: 230, width: 130, height: 86, padding: 5, visible: true };
  const scene = createScene(base([
    { id: "kael", x: 100, y: 300, size: 34, actions: [{ type: "navigate", x: 520, y: 300, at: 0, duration: 3, style: "run" }] },
  ], { obstacles: [obstacle] }));
  const route = scene.characters[0].actions[0]._route;
  assert.ok(route.length >= 3);
  const middle = stateAt(scene.characters[0], 1.5);
  assert.notEqual(middle.yOffset, 0);
  assert.ok(middle.step !== null);
  assert.deepEqual(stateAt(scene.characters[0], 1.5), stateAt(scene.characters[0], 1.5));
  assert.match(renderFrame(scene, 1.5), /data-nav-obstacle="bench"/);
  assert.doesNotMatch(renderFrame(scene, 1.5), /NaN|undefined|Infinity/);
  assert.equal(evaluateFrame(scene, 1.5)[0].x, middle.x);
});

test("approach stops at target reach and then permits an authored interaction", () => {
  const scene = createScene(base([
    { id: "kael", x: 100, size: 50, actions: [
      { type: "approach", target: "mina", at: 0, duration: 2 },
      { type: "interact", target: "mina", kind: "high-five", at: 2.2, duration: 0.8 },
    ] },
    { id: "mina", x: 450, size: 50 },
  ]));
  const [kael, mina] = statesAt(scene, 2.5);
  assert.ok(Math.abs(kael.x - mina.x) < 120);
  assert.equal(kael.interaction.kind, "high-five");
  assert.ok(kael.reachRight?.weight > 0);
});

test("formation creates synchronized routes while preserving a requested group spacing", () => {
  const scene = createScene(base([
    { id: "kael", x: 100, y: 300, size: 36, actions: [{ type: "formation", target: "mina", x: 480, y: 300, spacing: 110, at: 0, duration: 3 }] },
    { id: "mina", x: 190, y: 300, size: 36 },
  ]));
  const [kael, mina] = statesAt(scene, 3);
  assert.ok(Math.abs((kael.x + mina.x) / 2 - 480) < 0.1);
  assert.ok(Math.abs(Math.abs(kael.x - mina.x) - 110) < 0.1);
  assert.ok(scene.characters[1].actions.some((action) => action._formation === "kael"));
});

test("navigation validates obstacle collisions, movement overlap and formation conflicts", () => {
  assert.throws(() => createScene(base([
    { id: "a", x: 100, size: 30, actions: [{ type: "navigate", x: 300, y: 300, at: 0, duration: 2 }] },
  ], { obstacles: [{ id: "block", x: 250, y: 250, width: 100, height: 100 }] })), /destination is inside obstacle/);
  assert.throws(() => createScene(base([
    { id: "a", x: 100, actions: [
      { type: "navigate", x: 300, y: 300, at: 0, duration: 2 },
      { type: "approach", target: "b", at: 1, duration: 1 },
    ] }, { id: "b", x: 400 },
  ])), /overlaps another approach/);
  assert.throws(() => createScene(base([
    { id: "a", x: 100, actions: [{ type: "formation", target: "b", x: 400, y: 300, at: 0, duration: 2 }] },
    { id: "b", x: 200, actions: [{ type: "walk", to: 500, at: 0.5, duration: 2 }] },
  ])), /conflicting movement action/);
  assert.throws(() => createScene(base([{ id: "a", x: 100 }], { obstacles: [{ id: "x", x: 0, y: 0, width: 20, height: 20 }, { id: "x", x: 30, y: 0, width: 20, height: 20 }] })), /unique id/);
});

test("script compiler and agent schema expose obstacle-aware navigation", async () => {
  const scene = await scriptToScene({
    width: 640, height: 360,
    cast: [{ id: "a", x: 100 }, { id: "b", x: 420 }],
    obstacles: [{ id: "desk", x: 240, y: 230, width: 100, height: 80, visible: true }],
    lines: [
      { who: "a", navigate: { x: 180, y: 290 }, duration: 1 },
      { who: "a", approach: "b", duration: 1 },
      { who: "a", text: "Hello there!", duration: 1 },
    ],
  });
  assert.equal(scene.obstacles[0].id, "desk");
  assert.ok(scene.characters[0].actions.some((action) => action.type === "navigate"));
  assert.ok(scene.characters[0].actions.some((action) => action.type === "approach"));
  assert.ok(ACTIONS.includes("formation"));
  const schema = animateTool.input_schema.properties;
  assert.ok(schema.obstacles);
  assert.ok(schema.characters.items.properties.actions.items.properties.distance);
});


test("moving obstacles are evaluated deterministically from absolute scene time", () => {
  const obstacle = { id: "cart", x: 50, y: 100, width: 40, height: 30,
    moves: [{ at: 1, duration: 2, x: 250, y: 140 }] };
  assert.deepEqual(obstacleAt(obstacle, 0), { id: "cart", x: 50, y: 100, width: 40, height: 30 });
  assert.deepEqual(obstacleAt(obstacle, 3), { id: "cart", x: 250, y: 140, width: 40, height: 30 });
  assert.deepEqual(obstaclesAt([obstacle], 3), [obstacleAt(obstacle, 3)]);
  assert.deepEqual(obstacleAt(obstacle, 2), obstacleAt(obstacle, 2));
});

test("navigation replans against moving obstacles at requested timestamps", () => {
  const scene = createScene(base([
    { id: "walker", x: 70, y: 300, size: 30, actions: [{ type: "navigate", x: 560, y: 300, at: 0, duration: 3.5 }] },
  ], { obstacles: [{ id: "cart", x: 590, y: 245, width: 30, height: 100,
    moves: [{ at: 0.6, duration: 0.8, x: 270, y: 245 }], visible: true }] }));
  const before = statesAt(scene, 0.5)[0];
  const after = statesAt(scene, 2.0)[0];
  assert.equal(before.yOffset, 0);
  assert.notEqual(after.yOffset, 0);
  assert.match(renderFrame(scene, 2), /<rect x="270" y="245"/);
  assert.deepEqual(statesAt(scene, 2)[0], statesAt(scene, 2)[0]);
});

test("moving obstacle tracks reject overlapping or malformed keyframes", () => {
  const character = [{ id: "walker", x: 80, y: 300, size: 30 }];
  assert.throws(() => createScene(base(character, { obstacles: [{ id: "cart", x: 200, y: 200, width: 40, height: 40,
    moves: [{ at: 0, duration: 2, x: 250 }, { at: 1, duration: 2, y: 220 }] }] })), /obstacle moves overlap/);
  assert.throws(() => createScene(base(character, { obstacles: [{ id: "cart", x: 200, y: 200, width: 40, height: 40,
    moves: [{ at: 0, duration: 1 }] }] })), /obstacle move needs x and\/or y/);
});
