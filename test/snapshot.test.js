/** Golden hashes of character art. After an intended art change: UPDATE_GOLDEN=1 npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { characterGroup, HAIR_STYLES, POSES } from "../src/index.js";

const file = new URL("./golden.json", import.meta.url);
function draw() {
  const out = {};
  for (const hairStyle of HAIR_STYLES) for (const build of ["cute", "tall"]) {
    const add = (name, opts) => (out[`${hairStyle}/${build}/${name}`] = createHash("sha256").update(characterGroup({ hairStyle, build }, { ...opts, id: "g" })).digest("hex").slice(0, 16));
    for (const pose of Object.keys(POSES)) add(pose, { pose });
    add("turned", { yaw: 28, step: 1.2 });
    add("profile", { side: 1, step: 0 });
    add("walking", { side: -1, step: 1.3 });
    add("sitting", { sit: 1 });
  }
  return out;
}
test("character art has not changed", () => {
  if (process.env.UPDATE_GOLDEN) writeFileSync(file, JSON.stringify(draw(), null, 1) + "\n");
  assert.deepEqual(draw(), JSON.parse(readFileSync(file, "utf8")));
});
