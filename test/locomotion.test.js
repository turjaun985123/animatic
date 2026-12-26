import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, GAIT_STYLES, REACTION_KINDS, createScene, renderFrame, stateAt } from "../src/index.js";
import { animateTool } from "../src/agent.js";

const walkCharacter = (style = "walk", to = 220, cadence = 1) => ({
  id: "walker", x: 100, size: 50,
  actions: [{ type: "walk", at: 0, duration: 2, to, ...(cadence === null ? {} : { cadence }), style }],
});

test("stance foot stays at the same world-space contact while the root moves", () => {
  const ch = walkCharacter("walk", 220);
  const a = stateAt(ch, 0.25), b = stateAt(ch, 0.45);
  assert.ok(b.x > a.x, "root should move forward");
  const worldFoot = (state, foot) => state.x + (state.side || 1) * state.footPlant[foot];
  assert.ok(Math.abs(worldFoot(a, "left") - worldFoot(b, "left")) < 1e-7);
  assert.ok(a.footPlant && b.footPlant, "both foot constraints should be present during a walk");
  assert.equal(a.footContact.left, true);
  assert.equal(a.lift, a.gaitBounce, "only one gait bounce should move the root");
  assert.equal(a.gaitBounce, a.gaitBounce, "gait bounce must remain finite");
});

test("the opposite foot locks during its own stance interval", () => {
  const ch = walkCharacter("walk", 220);
  const a = stateAt(ch, 0.55), b = stateAt(ch, 0.7);
  const worldFoot = (state) => state.x + (state.side || 1) * state.footPlant.right;
  assert.ok(Math.abs(worldFoot(a) - worldFoot(b)) < 1e-7);
});

test("foot locking supports reverse travel and explicitly front-facing walks", () => {
  const reverse = { id: "reverse", x: 400, size: 50, actions: [{ type: "walk", at: 0, duration: 2, to: 160, cadence: 1 }] };
  const a = stateAt(reverse, 0.25), b = stateAt(reverse, 0.45);
  const reverseFoot = (state) => state.x + (state.side || -1) * state.footPlant.left;
  assert.ok(Math.abs(reverseFoot(a) - reverseFoot(b)) < 1e-7);
  const front = { id: "front", x: 100, size: 50, actions: [{ type: "walk", at: 0, duration: 2, to: 220, cadence: 1, view: "front" }] };
  const c = stateAt(front, 0.25), d = stateAt(front, 0.45);
  assert.equal(c.side, 0);
  assert.ok(Math.abs((c.x + c.footPlant.left) - (d.x + d.footPlant.left)) < 1e-7);
});

test("foot contacts account for a root track that overrides action-driven x", () => {
  const ch = {
    id: "tracked-walker", x: 100, size: 50,
    actions: [{ type: "walk", at: 0, duration: 2, to: 220, cadence: 1 }],
    tracks: { root: [{ at: 0, x: 100, ease: "linear" }, { at: 2, x: 300 }] },
  };
  const a = stateAt(ch, 0.25), b = stateAt(ch, 0.45);
  assert.ok(Math.abs((a.x + a.side * a.footPlant.left) - (b.x + b.side * b.footPlant.left)) < 1e-7);
});

test("run, walk and sneak use distinct deterministic gait profiles", () => {
  const walk = stateAt(walkCharacter("walk", 220, null), 0.5);
  const run = stateAt(walkCharacter("run", 220, null), 0.5);
  const sneak = stateAt(walkCharacter("sneak", 220, null), 0.5);
  assert.deepEqual([walk.gaitStyle, run.gaitStyle, sneak.gaitStyle], ["walk", "run", "sneak"]);
  assert.ok(run.gaitCycles > walk.gaitCycles);
  assert.ok(sneak.gaitCycles < walk.gaitCycles);
  assert.ok(run.lift > walk.lift);
  assert.doesNotMatch(renderFrame({ width: 640, height: 360, fps: 15, duration: 2, characters: [walkCharacter("run")] }, 0.5), /NaN|undefined|Infinity/);
});

test("gait phase and planted contacts continue across a walk-to-run transition", () => {
  const ch = {
    id: "runner", x: 100, size: 50,
    actions: [
      { type: "walk", at: 0, duration: 1, to: 160, cadence: 0.25, style: "walk" },
      { type: "walk", at: 1, duration: 1, to: 260, cadence: 0.25, style: "run" },
    ],
  };
  const before = stateAt(ch, 0.95), after = stateAt(ch, 1.05);
  assert.ok(after.gaitPhase > before.gaitPhase, "the gait clock should not reset at the transition");
  const worldLeft = (state) => state.x + (state.side || 1) * state.footPlant.left;
  assert.equal(before.footContact.left, true);
  assert.equal(after.footContact.left, true);
  assert.ok(Math.abs(worldLeft(before) - worldLeft(after)) < 1e-7, "the stance foot should stay planted through the style transition");
});

test("walk acceleration adds deterministic hair and head follow-through", () => {
  const a = stateAt(walkCharacter("walk"), 0.35), b = stateAt(walkCharacter("walk"), 1.0);
  assert.notEqual(a.sway, b.sway);
  assert.notEqual(a.tilt, b.tilt);
  assert.equal(a.sway, stateAt(walkCharacter("walk"), 0.35).sway);
});

test("acting reactions produce distinct anticipation, recoil, nod and shake motion", () => {
  const state = (kind, t = 0.25) => stateAt({ id: "actor", x: 100, actions: [{ type: "react", kind, at: 0, duration: 1 }] }, t);
  const anticipate = state("anticipate"), recoil = state("recoil"), nod = state("nod"), shake = state("shake"), settle = state("settle");
  assert.ok(anticipate.crouch > 0);
  assert.ok(recoil.squash < 1);
  assert.notEqual(nod.tilt, state("nod", 0.5).tilt);
  assert.notEqual(shake.yaw, state("shake", 0.5).yaw);
  assert.notEqual(settle.yOffset, 0);
  for (const kind of REACTION_KINDS) assert.doesNotMatch(renderFrame({ width: 640, height: 360, fps: 15, duration: 1, characters: [{ id: "actor", x: 100, actions: [{ type: "react", kind, at: 0, duration: 1 }] }] }, 0.3), /NaN|undefined|Infinity/);
});

test("gait styles and reaction kinds are validated and advertised to agents", () => {
  assert.ok(ACTIONS.includes("react"));
  assert.deepEqual(GAIT_STYLES, ["walk", "run", "sneak"]);
  assert.ok(REACTION_KINDS.includes("settle"));
  assert.throws(() => createScene({ width: 640, height: 360, fps: 24, duration: 2, characters: [ { id: "a", x: 0, actions: [{ type: "walk", at: 0, duration: 1, to: 20, style: "moonwalk" }] } ] }), /style.*walk, run, sneak/);
  assert.throws(() => createScene({ width: 640, height: 360, fps: 24, duration: 2, characters: [ { id: "a", x: 0, actions: [{ type: "react", at: 0, duration: 1, kind: "teleport" }] } ] }), /kind.*anticipate, recoil, nod, shake, settle/);
  const action = animateTool.input_schema.properties.characters.items.properties.actions.items;
  assert.deepEqual(action.properties.style.enum, GAIT_STYLES);
  assert.ok(REACTION_KINDS.every((kind) => action.properties.kind.enum.includes(kind)));
});
