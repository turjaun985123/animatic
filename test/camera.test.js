import { test } from "node:test";
import assert from "node:assert/strict";
import { createScene, renderScene, cameraAt, SETS } from "../src/index.js";

const base = { duration: 4, characters: [{ id: "a", x: 300 }] };
test("camera eases between moves and holds", () => {
  const s = createScene({ ...base, camera: [{ at: 1, duration: 1, x: 300, zoom: 2 }] });
  assert.equal(cameraAt(s, 0).zoom, 1);
  assert.equal(cameraAt(s, 1.5).zoom, 1.5);
  assert.deepEqual(cameraAt(s, 3), { x: 300, y: 360, zoom: 2 });
});
test("every set renders", () => {
  for (const set of SETS) assert.doesNotMatch(renderScene(createScene({ ...base, set }), 1), /NaN|undefined/);
});
test("bad set and camera values are rejected", () => {
  assert.throws(() => createScene({ ...base, set: "moon", camera: [{ at: 0, duration: 1, zoom: 9 }] }), /set must be.*zoom must be/);
});
