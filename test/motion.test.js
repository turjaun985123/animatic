import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOTION_PRESETS, createScene, renderFrame, stateAt, springDisplacement,
  secondaryMotionAt, validateMotionConfig, characterGroup, scriptToScene, animateTool,
} from "../src/index.js";

const walker = (motion) => ({
  id: "spring-actor", x: 100, size: 60, motion,
  actions: [
    { type: "walk", at: 0, duration: 2, to: 360, style: "run" },
    { type: "jump", at: 2.4, duration: 0.9 },
    { type: "fall", at: 4, duration: 0.8, direction: 1 },
    { type: "recover", at: 5.1, duration: 1.1 },
  ],
});

test("spring displacement is pure, deterministic and decays over time", () => {
  const first = springDisplacement(1.2, 1, 1, 2.2, 0.43);
  assert.equal(first, springDisplacement(1.2, 1, 1, 2.2, 0.43));
  assert.equal(springDisplacement(0.9, 1, 1, 2.2, 0.43), 0);
  assert.ok(Math.abs(springDisplacement(3, 1, 1, 2.2, 0.43)) < Math.abs(first));
  assert.throws(() => springDisplacement(1, 0, 1, 0, 0.4), /frequency/);
});

test("motion config validates presets and bounded component multipliers", () => {
  assert.deepEqual(MOTION_PRESETS, ["natural", "soft", "stiff", "heavy", "off"]);
  assert.deepEqual(validateMotionConfig({ preset: "soft", hair: 1.2, intensity: 0.8 }, "actor"), []);
  assert.match(validateMotionConfig({ preset: "rubber" }, "actor").join(";"), /motion.preset/);
  assert.match(validateMotionConfig({ cloth: 8 }, "actor").join(";"), /motion.cloth/);
  assert.match(validateMotionConfig({ spring: 1 }, "actor").join(";"), /unknown motion setting/);
  assert.throws(() => createScene({ duration: 2, characters: [{ id: "bad", x: 0, motion: { preset: "rubber" } }] }), /motion.preset/);
});

test("secondary motion is deterministic and responds to gait, impacts and recovery", () => {
  const ch = walker({ preset: "natural" });
  const walking = stateAt(ch, 0.75), impact = stateAt(ch, 4.65), recovered = stateAt(ch, 5.6);
  assert.notEqual(walking.secondary.hair, 0);
  assert.notEqual(walking.secondary.cloth, 0);
  assert.notEqual(impact.secondary.body, 0);
  assert.notEqual(recovered.secondary.head, 0);
  assert.deepEqual(stateAt(ch, 4.65).secondary, impact.secondary);
  assert.deepEqual(secondaryMotionAt(ch, 4.65, null, ch.actions), impact.secondary);
});

test("motion can be disabled and legacy characters preserve their old state", () => {
  const plain = walker(undefined), off = walker({ preset: "off" });
  assert.deepEqual(stateAt(plain, 4.65).secondary, { hair: 0, cloth: 0, head: 0, body: 0, arms: 0 });
  assert.deepEqual(stateAt(off, 4.65).secondary, stateAt(plain, 4.65).secondary);
  assert.equal(stateAt(plain, 0.75).sway, stateAt(off, 0.75).sway);
});

test("material presets and per-part weights change motion without non-finite SVG", () => {
  const soft = stateAt(walker({ preset: "soft" }), 4.65).secondary;
  const stiff = stateAt(walker({ preset: "stiff" }), 4.65).secondary;
  const quiet = stateAt(walker({ preset: "natural", hair: 0, cloth: 0, head: 0, body: 0, arms: 0 }), 4.65).secondary;
  assert.notDeepEqual(soft, stiff);
  assert.deepEqual(quiet, { hair: 0, cloth: 0, head: 0, body: 0, arms: 0 });
  const scene = { width: 640, height: 360, fps: 15, duration: 6.5, characters: [walker({ preset: "heavy", intensity: 1.2 })] };
  assert.doesNotMatch(renderFrame(scene, 4.65), /NaN|undefined|Infinity/);
  assert.notEqual(renderFrame({ ...scene, characters: [walker(undefined)] }, 4.65), renderFrame(scene, 4.65));
});

test("cloth deformation is optional and renders a finite SVG", () => {
  const still = characterGroup({}, { x: 100, y: 300, id: "still" });
  const moving = characterGroup({}, { x: 100, y: 300, clothSway: 0.8, id: "moving" });
  assert.notEqual(still, moving);
  assert.doesNotMatch(moving, /NaN|undefined|Infinity/);
});

test("simple agent-authored film scripts preserve cast motion profiles", async () => {
  const scene = await scriptToScene({ cast: [{ id: "actor", motion: { preset: "heavy", intensity: 0.9 } }], lines: [{ who: "actor", text: "Hold on." }] });
  assert.deepEqual(scene.characters[0].motion, { preset: "heavy", intensity: 0.9 });
  const schema = animateTool.input_schema.properties.characters.items.properties.motion;
  assert.deepEqual(schema.properties.preset.enum, MOTION_PRESETS);
});
