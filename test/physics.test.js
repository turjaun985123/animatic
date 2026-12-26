import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS, animateTool, createScene, propAt, propPhysics, renderFrame,
  scriptToScene, stateAt, statesAt,
} from "../src/index.js";

const sceneOf = (characters, props = [], duration = 6) => ({
  width: 640, height: 360, fps: 15, duration, set: "plain", characters, props,
});

test("V3.7 agent schema advertises throwing, catching, team carrying and physical props", () => {
  assert.ok(ACTIONS.includes("throw"));
  assert.ok(ACTIONS.includes("catch"));
  assert.ok(ACTIONS.includes("team-carry"));
  const props = animateTool.input_schema.properties.props.items.properties;
  assert.equal(props.mass.maximum, 20);
  assert.equal(props.friction.maximum, 1);
  const actions = animateTool.input_schema.properties.characters.items.properties.actions.items.properties;
  assert.ok(actions.type.enum.includes("team-carry"));
  assert.ok(actions.type.enum.includes("throw"));
  assert.ok(actions.type.enum.includes("catch"));
  assert.ok(actions.kind.enum.includes("pull"));
});

test("balance reports center of mass, support margin and carried load", () => {
  const scene = createScene(sceneOf([
    { id: "kael", x: 200, actions: [{ type: "hold", prop: "crate", at: 0, duration: 0.8 }] },
  ], [{ id: "crate", type: "box", x: 220, size: 34, mass: 5 }]));
  const state = statesAt(scene, 0.6)[0];
  assert.ok(state.balance);
  assert.equal(state.balance.load, 5);
  assert.equal(state.balance.stable, true);
  assert.ok(state.balance.support.left < state.balance.centerOfMass.x);
  assert.ok(state.balance.margin > 0);
});

test("push/pull actions plant both feet and pull a character toward the actor", () => {
  const scene = createScene(sceneOf([
    { id: "a", x: 200, y: 100, actions: [{ type: "interact", target: "b", kind: "pull", at: 0.2, duration: 1 }] },
    { id: "b", x: 300, y: 250 },
  ]));
  const [actor, target] = statesAt(scene, 0.7);
  assert.equal(target.interaction.kind, "pull");
  assert.ok(target.x < 300);
  assert.deepEqual(target.footContact, { left: true, right: true });
  assert.deepEqual(actor.footContact, { left: true, right: true });
  assert.ok(target.balance);
});

test("throw releases a held prop into a deterministic ballistic arc", () => {
  const scene = createScene(sceneOf([
    { id: "kael", x: 160, actions: [
      { type: "hold", prop: "ball", at: 0, duration: 0.6 },
      { type: "throw", prop: "ball", to: 450, at: 1, duration: 0.9, flightTime: 1.3, height: 72 },
    ] },
  ], [{ id: "ball", type: "ball", x: 220, size: 24 }], 5));
  const ball = scene.props[0];
  const start = propAt(scene, ball, 1.25);
  const apex = propAt(scene, ball, 1.8);
  const landing = propAt(scene, ball, 2.7);
  assert.equal(stateAt(scene.characters[0], 0.5).holding, "ball");
  assert.equal(stateAt(scene.characters[0], 1.5).holding, null);
  assert.ok(apex.y < start.y && apex.y < landing.y);
  assert.ok(landing.x > apex.x);
  assert.deepEqual(propAt(scene, ball, 1.8), propAt(scene, ball, 1.8));
  assert.doesNotMatch(renderFrame(scene, 1.8), /NaN|undefined|Infinity/);
});

test("a receiver catches a thrown prop and becomes its owner", () => {
  const scene = createScene(sceneOf([
    { id: "thrower", x: 160, actions: [
      { type: "hold", prop: "ball", at: 0, duration: 0.6 },
      { type: "throw", prop: "ball", to: 450, at: 1, duration: 0.9, flightTime: 1.3 },
    ] },
    { id: "receiver", x: 420, actions: [{ type: "catch", prop: "ball", at: 2, duration: 0.7 }] },
  ], [{ id: "ball", type: "ball", x: 220, size: 24 }], 5));
  const ball = scene.props[0];
  const atCatch = propAt(scene, ball, 2);
  const later = propAt(scene, ball, 2.5);
  assert.equal(stateAt(scene.characters[1], 2.2).holding, "ball");
  assert.equal(later.x, atCatch.x);
  assert.equal(later.y, atCatch.y);
  assert.doesNotMatch(renderFrame(scene, 2.2), /NaN|undefined|Infinity/);
});

test("invalid catch, unheld throw and out-of-range team carry are rejected", () => {
  assert.throws(() => createScene(sceneOf([
    { id: "a", x: 100, actions: [{ type: "catch", prop: "ball", at: 1, duration: 0.5 }] },
  ], [{ id: "ball", type: "ball", x: 100 }])), /no earlier throw/);
  assert.throws(() => createScene(sceneOf([
    { id: "a", x: 100, actions: [{ type: "throw", prop: "ball", to: 400, at: 1, duration: 1 }] },
  ], [{ id: "ball", type: "ball", x: 100 }])), /must hold/);
  assert.throws(() => createScene(sceneOf([
    { id: "a", x: 100, actions: [{ type: "team-carry", target: "b", prop: "crate", to: 300, at: 1, duration: 2 }] },
    { id: "b", x: 600 },
  ], [{ id: "crate", type: "box", x: 350 }])), /partner.*too far/);
});

test("team-carry moves both characters together and carries the box at their midpoint", () => {
  const scene = createScene(sceneOf([
    { id: "a", x: 200, actions: [{ type: "team-carry", target: "b", prop: "crate", to: 420, at: 1, duration: 2 }] },
    { id: "b", x: 340 },
  ], [{ id: "crate", type: "box", x: 270, size: 44, mass: 3.2 }]));
  const [a, b] = statesAt(scene, 2);
  const crate = propAt(scene, scene.props[0], 2);
  assert.equal(a.teamCarry.prop, "crate");
  assert.equal(b.teamCarry.prop, "crate");
  assert.equal(b.x - a.x, 140);
  assert.equal(crate.x, (a.x + b.x) / 2);
  assert.ok(a.balance.load > 1 && b.balance.load > 1);
  const [endA, endB] = statesAt(scene, 4);
  assert.equal(endA.x, 420);
  assert.equal(endB.x, 560);
  assert.equal(propAt(scene, scene.props[0], 4).y, 360 * 0.82 + 44 * 0.4);
});

test("prop mass, friction and restitution are validated and affect impulses", () => {
  assert.deepEqual(propPhysics({ type: "ball" }), { mass: 0.35, friction: 0.4, restitution: 0.72 });
  assert.throws(() => createScene(sceneOf([{ id: "a", x: 100 }], [{ id: "box", type: "box", x: 120, mass: 0 }])), /mass must/);
  assert.throws(() => createScene(sceneOf([{ id: "a", x: 100 }], [{ id: "box", type: "box", x: 120, friction: 1.2 }])), /friction must/);
  const make = (mass) => createScene(sceneOf([
    { id: "a", x: 100, actions: [{ type: "interact", target: "box", kind: "push", at: 0.2, duration: 0.9, strength: 1 }] },
  ], [{ id: "box", type: "box", x: 150, size: 30, mass }]));
  const light = propAt(make(1.8), { id: "box", type: "box", x: 150, size: 30, mass: 1.8 }, 2);
  const heavy = propAt(make(7.2), { id: "box", type: "box", x: 150, size: 30, mass: 7.2 }, 2);
  assert.ok(light.x > heavy.x);
});

test("script compiler accepts agent-authored throw commands", async () => {
  const scene = await scriptToScene({
    width: 640, height: 360,
    cast: [{ id: "a", x: 200 }],
    props: [{ id: "ball", type: "ball", x: 220, size: 24 }],
    lines: [
      { who: "a", hold: "ball", duration: 1.2 },
      { who: "a", throw: { prop: "ball", to: 420, flightTime: 1.2 }, duration: 0.8 },
    ],
  });
  assert.ok(scene.characters[0].actions.some((action) => action.type === "throw" && action.to === 420));
  assert.equal(createScene(scene).characters[0].actions.at(-1).type, "throw");
});
