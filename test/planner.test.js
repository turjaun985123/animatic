import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS, animateTool, createScene, planScene, renderFrame, statesAt,
} from "../src/index.js";

const base = (extras = {}) => ({
  width: 640, height: 360, fps: 15, set: "plain",
  characters: [
    { id: "kael", x: 90, y: 300, size: 40 },
    { id: "mina", x: 500, y: 300, size: 40 },
  ],
  ...extras,
});

test("intent DAG compiles out-of-order dependencies into a deterministic schedule", () => {
  const scene = planScene({
    ...base(),
    intents: [
      { id: "greet", actor: "kael", kind: "speak", text: "Hello Mina!", dependsOn: "arrive", duration: 1 },
      { id: "arrive", actor: "kael", kind: "move", x: 260, y: 300, duration: 2 },
      { id: "wave", actor: "mina", kind: "gesture", gesture: "beckon", duration: 0.8 },
    ],
  });
  assert.deepEqual(scene.plan.order, ["arrive", "greet", "wave"]);
  const kael = scene.characters.find((character) => character.id === "kael");
  assert.equal(kael.actions.find((action) => action.type === "navigate").at, 0);
  assert.equal(kael.actions.find((action) => action.type === "say").at, 2);
  assert.equal(scene.characters[1].actions[0].at, 0);
  assert.equal(scene.duration, 3.35);
});

test("resource-aware scheduling serializes conflicting motion but permits speech while moving", () => {
  const scene = planScene({
    ...base(),
    intents: [
      { id: "walk-one", actor: "kael", kind: "move", x: 220, y: 300, duration: 2 },
      { id: "speech", actor: "kael", kind: "speak", text: "I am moving.", duration: 1 },
      { id: "walk-two", actor: "kael", kind: "move", x: 310, y: 300, duration: 1 },
    ],
  });
  const nodes = new Map(scene.plan.nodes.map((node) => [node.id, node]));
  assert.equal(nodes.get("walk-one").at, 0);
  assert.equal(nodes.get("speech").at, 0);
  assert.equal(nodes.get("walk-two").at, 2);
});

test("interact intent automatically approaches a character before contact", () => {
  const scene = planScene({
    ...base(),
    intents: [{ id: "greet", actor: "kael", kind: "interact", target: "mina", interaction: "high-five", duration: 0.8 }],
  });
  const actor = scene.characters[0];
  const approach = actor.actions.find((action) => action.type === "approach");
  const interact = actor.actions.find((action) => action.type === "interact");
  assert.ok(approach);
  assert.equal(interact.at, approach.at + approach.duration);
  assert.equal(interact.kind, "high-five");
  assert.equal(statesAt(scene, interact.at + 0.2)[0].interaction.kind, "high-five");
});

test("emote lowers into face and reaction channels at the same time", () => {
  const scene = planScene({
    ...base(),
    intents: [{ id: "surprise", actor: "kael", kind: "emote", face: "surprised", reaction: "recoil", duration: 0.9 }],
  });
  assert.ok(scene.characters[0].actions.some((action) => action.type === "face"));
  assert.ok(scene.characters[0].actions.some((action) => action.type === "react"));
  assert.match(renderFrame(scene, 0.4), /<svg/);
});

test("planner rejects missing dependencies, unknown actors and dependency cycles", () => {
  assert.throws(() => planScene({ ...base(), intents: [{ id: "a", actor: "kael", kind: "wait", after: "missing" }] }), /unknown dependency/);
  assert.throws(() => planScene({ ...base(), intents: [{ id: "a", actor: "ghost", kind: "wait" }] }), /unknown actor/);
  assert.throws(() => planScene({ ...base(), intents: [
    { id: "a", actor: "kael", kind: "wait", after: "b" },
    { id: "b", actor: "mina", kind: "wait", after: "a" },
  ] }), /dependency cycle/);
});

test("planner rejects explicit starts before dependency completion and plans beyond scene end", () => {
  assert.throws(() => planScene({ ...base(), intents: [
    { id: "a", actor: "kael", kind: "wait", duration: 2 },
    { id: "b", actor: "kael", kind: "gesture", after: "a", at: 1 },
  ] }), /precedes dependency completion/);
  assert.throws(() => planScene({ ...base({ duration: 1 }), intents: [
    { id: "a", actor: "kael", kind: "move", x: 300, y: 300, duration: 2 },
  ] }), /beyond scene duration/);
  assert.throws(() => planScene({ ...base({ duration: 1, characters: [
    { id: "kael", x: 90, actions: [{ type: "say", text: "late", at: 0.5, duration: 1 }] },
    { id: "mina", x: 500 },
  ] }), intents: [{ id: "wait", actor: "mina", kind: "wait", duration: 0.2 }] }), /planned or existing actions end/);
});

test("follow dynamically tracks a moving target and remains deterministic at arbitrary timestamps", () => {
  const scene = createScene({
    width: 640, height: 360, fps: 15, duration: 4,
    characters: [
      { id: "follower", x: 80, y: 300, size: 38, actions: [{ type: "follow", target: "leader", at: 0, duration: 3, distance: 80 }] },
      { id: "leader", x: 350, y: 300, size: 38, actions: [{ type: "walk", to: 520, at: 0, duration: 3 }] },
    ],
  });
  const first = statesAt(scene, 2.5)[0];
  const second = statesAt(scene, 2.5)[0];
  assert.deepEqual(first, second);
  assert.ok(first.x > 250);
  const final = statesAt(scene, 3.5);
  assert.ok(Math.abs(final[1].x - final[0].x) < 130);
  assert.match(renderFrame(scene, 2.5), /<svg/);
});

test("follow chains resolve target dependencies in a stable order", () => {
  const scene = createScene({
    width: 640, height: 360, fps: 15, duration: 3,
    characters: [
      { id: "a", x: 70, y: 300, size: 34, actions: [{ type: "follow", target: "b", at: 0, duration: 2, distance: 55 }] },
      { id: "b", x: 230, y: 300, size: 34, actions: [{ type: "follow", target: "c", at: 0, duration: 2, distance: 55 }] },
      { id: "c", x: 410, y: 300, size: 34, actions: [{ type: "walk", to: 520, at: 0, duration: 2 }] },
    ],
  });
  const [a, b, c] = statesAt(scene, 1.8);
  assert.ok(a.x > 150);
  assert.ok(b.x > 300);
  assert.ok(a.x < b.x && b.x < c.x);
});

test("follow resolves around static navigation obstacles", () => {
  const scene = createScene({
    width: 640, height: 360, fps: 15, duration: 3.5,
    obstacles: [{ id: "wall", x: 240, y: 250, width: 120, height: 95, padding: 4 }],
    characters: [
      { id: "follower", x: 80, y: 300, size: 36, actions: [{ type: "follow", target: "leader", at: 0, duration: 3 }] },
      { id: "leader", x: 520, y: 300, size: 36 },
    ],
  });
  const middle = statesAt(scene, 1.5)[0];
  assert.notEqual(middle.yOffset, 0);
});

test("follow cycles and invalid target references are rejected", () => {
  assert.throws(() => createScene({
    width: 640, height: 360, fps: 15, duration: 3,
    characters: [
      { id: "a", x: 100, actions: [{ type: "follow", target: "b", at: 0, duration: 2 }] },
      { id: "b", x: 300, actions: [{ type: "follow", target: "a", at: 0, duration: 2 }] },
    ],
  }), /cyclic follow dependency/);
  assert.throws(() => createScene({ width: 640, height: 360, fps: 15, duration: 2,
    characters: [{ id: "a", x: 100, actions: [{ type: "follow", target: "missing", at: 0, duration: 1 }] }] }), /target must name another character/);
});

test("agent schema advertises intent DAGs and the follow action", () => {
  assert.ok(animateTool.input_schema.properties.intents);
  assert.ok(animateTool.input_schema.properties.intents.items.properties.dependsOn);
  assert.ok(ACTIONS.includes("follow"));
  assert.ok(animateTool.input_schema.properties.characters.items.properties.actions.items.properties.side);
});
