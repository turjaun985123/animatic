import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS, INTERACTION_KINDS, animateTool, createScene, propAt, renderFrame,
  scriptToScene, stateAt, statesAt,
} from "../src/index.js";

const base = (characters, props = [], duration = 4) => ({
  width: 640, height: 360, fps: 15, duration, set: "plain", characters, props,
});

test("agent schema advertises character and prop interaction actions", () => {
  assert.ok(ACTIONS.includes("interact"));
  assert.deepEqual(INTERACTION_KINDS, ["handshake", "high-five", "push", "pull", "bump", "kick"]);
  const action = animateTool.input_schema.properties.characters.items.properties.actions.items;
  assert.ok(action.properties.kind.enum.includes("high-five"));
  assert.ok(action.properties.kind.enum.includes("kick"));
  assert.ok(action.properties.kind.enum.includes("pull"));
  assert.equal(action.properties.target.type, "string");
  assert.ok(action.properties.strength.maximum === 2.5);
});

test("overlapping characters are separated deterministically with contact response", () => {
  const scene = createScene(base([{ id: "a", x: 200 }, { id: "b", x: 200 }]));
  const [a, b] = statesAt(scene, 1);
  assert.ok(b.x - a.x >= 119);
  assert.equal(a.contact.other, "b");
  assert.equal(b.contact.other, "a");
  assert.ok(a.squash < 1 && b.squash < 1);
  assert.equal(statesAt(scene, 1)[0].x, a.x);
  assert.doesNotMatch(renderFrame(scene, 1), /NaN|undefined|Infinity/);
});

test("high-five coordinates both characters' hands at a shared contact point", () => {
  const scene = createScene(base([
    { id: "kael", x: 210, size: 60, actions: [{ type: "interact", target: "mina", kind: "high-five", at: 0.5, duration: 1 }] },
    { id: "mina", x: 330, size: 60 },
  ]));
  const [kael, mina] = statesAt(scene, 1);
  assert.equal(kael.interaction.kind, "high-five");
  assert.equal(mina.interaction.target, "kael");
  assert.ok(kael.reachRight.weight > 0.9);
  assert.ok(mina.reachLeft.weight > 0.9);
  assert.equal(kael.handGestures.right.kind, "open");
  assert.equal(mina.handGestures.left.kind, "open");
  assert.doesNotMatch(renderFrame(scene, 1), /NaN|undefined|Infinity/);
});

test("push and bump produce a deterministic balance reaction on the target", () => {
  const scene = createScene(base([
    { id: "a", x: 180, actions: [{ type: "interact", target: "b", kind: "push", strength: 1.4, at: 0.2, duration: 1 }] },
    { id: "b", x: 275 },
  ]));
  const before = stateAt(scene.characters[1], 0.7);
  const [actor, target] = statesAt(scene, 0.7);
  assert.ok(target.x > before.x);
  assert.ok(target.bodyTilt < 0);
  assert.ok(target.squash < 1);
  assert.equal(actor.interaction.kind, "push");
});

test("kick applies a timestamp-stable impulse to a ball prop", () => {
  const scene = createScene(base([
    { id: "a", x: 160, actions: [{ type: "interact", target: "ball", kind: "kick", direction: 1, strength: 1.2, at: 0.2, duration: 1 }] },
  ], [{ id: "ball", type: "ball", x: 230, size: 32 }]));
  const ball = scene.props[0];
  const start = propAt(scene, ball, 0.42);
  const impact = propAt(scene, ball, 0.64);
  const later = propAt(scene, ball, 1.02);
  assert.ok(later.x > impact.x);
  assert.ok(later.y < start.y);
  assert.deepEqual(propAt(scene, ball, 1.02), propAt(scene, ball, 1.02));
  assert.doesNotMatch(renderFrame(scene, 1.02), /NaN|undefined|Infinity/);
});

test("interaction validation rejects unknown, distant and incompatible targets", () => {
  const actor = (target, kind, extra = {}) => ({ id: "a", x: 100, actions: [{ type: "interact", target, kind, at: 0, duration: 1, ...extra }] });
  assert.throws(() => createScene(base([actor("ghost", "push")])), /target must name/);
  assert.throws(() => createScene(base([actor("a", "bump")])), /cannot interact with itself/);
  assert.throws(() => createScene(base([actor("b", "high-five") , { id: "b", x: 600 }])), /too far away/);
  assert.throws(() => createScene(base([actor("chair", "kick")], [{ id: "chair", type: "chair", x: 200 }])), /kick requires a ball/);
  assert.throws(() => createScene(base([actor("table", "push")], [{ id: "table", type: "table", x: 200 }])), /movable prop/);
  assert.throws(() => createScene(base([actor("ball", "kick")], [{ id: "ball", type: "ball", x: 500 }])), /too far away/);
  assert.throws(() => createScene(base([{ id: "a", x: 100, actions: [
    { type: "hold", prop: "ball", at: 0, duration: 1 },
    { type: "interact", target: "ball", kind: "kick", at: 0.5, duration: 0.8 },
  ] }], [{ id: "ball", type: "ball", x: 130 }])), /currently held/);
  assert.throws(() => createScene(base([actor("b", "push", { strength: 4 }), { id: "b", x: 150 }])), /strength must be between/);
});

test("script lines can author agent-native character interactions", async () => {
  const scene = await scriptToScene({
    width: 640, height: 360,
    cast: [{ id: "a", x: 245 }, { id: "b", x: 335 }],
    lines: [{ who: "a", interact: "b", interaction: "high-five", duration: 0.9 }],
  });
  assert.equal(scene.characters[0].actions[0].type, "interact");
  assert.equal(scene.characters[0].actions[0].kind, "high-five");
  assert.ok(statesAt(createScene(scene), scene.characters[0].actions[0].at + 0.45)[0].interaction);
});
