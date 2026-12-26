import { test } from "node:test";
import assert from "node:assert/strict";
import { compileScene, createScene, evaluateFrame, renderFrame, stateAt, voicedProgress, exportMp4 } from "../src/index.js";

const fixture = () => ({
  width: 640, height: 360, fps: 24, duration: 4,
  camera: [{ at: 1, duration: 1, x: 300, y: 180, zoom: 1.3 }],
  characters: [{ id: "hero", x: 40, actions: [
    { type: "walk", at: 0, duration: 2, to: 440, cadence: 1.8 },
    { type: "say", at: 2.2, duration: 1, text: "Compiled scenes!" },
  ] }],
});

test("compileScene creates an immutable snapshot independent of source mutation", () => {
  const source = fixture();
  const compiled = compileScene(source);
  source.characters[0].actions[0].to = 12;
  assert.equal(compiled.characters[0].actions[0].to, 440);
  assert.ok(Object.isFrozen(compiled));
  assert.ok(Object.isFrozen(compiled.characters[0].actions));
});

test("compiled frame evaluation and rendering are deterministic", () => {
  const compiled = compileScene(fixture());
  assert.deepEqual(evaluateFrame(compiled, 1.25), evaluateFrame(compiled, 1.25));
  assert.equal(renderFrame(compiled, 1.25), renderFrame(compiled, 1.25));
  assert.match(renderFrame(compiled, 2.5), /Compiled scenes!/);
});

test("walk cadence can be configured and invalid values are rejected", () => {
  const ch = createScene(fixture()).characters[0];
  assert.notEqual(stateAt(ch, 0.5).step, null);
  const invalid = fixture();
  invalid.characters[0].actions[0].cadence = 0;
  assert.throws(() => compileScene(invalid), /cadence/);
});

test("voicedProgress uses stable prefix counts and clamps indices", () => {
  const voice = [0, 0.2, 0, 0.8, 0];
  assert.equal(voicedProgress(voice, 0), 0);
  assert.equal(voicedProgress(voice, 2), 0.5);
  assert.equal(voicedProgress(voice, 99), 1);
  assert.equal(voicedProgress([0, 0, 0], 1), 1);
});


test("export rejects invalid worker settings and pre-cancelled jobs", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(exportMp4(fixture(), "unused.mp4", { signal: controller.signal }), /cancelled/);
  await assert.rejects(exportMp4(fixture(), "unused.mp4", { workers: 0 }), /workers/);
});
