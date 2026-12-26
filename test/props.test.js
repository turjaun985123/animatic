import { test } from "node:test";
import assert from "node:assert/strict";
import { createScene, renderScene, stateAt, propAt, PROPS } from "../src/index.js";

const base = { duration: 4, props: [{ id: "c", type: "chair", x: 300 }, { id: "t", type: "table", x: 600 }, { id: "m", type: "cup", on: "t" }],
  characters: [{ id: "a", x: 300, actions: [{ type: "sit", at: 0, duration: 2, on: "c" }, { type: "hold", at: 2, duration: 1, prop: "m" }] }] };
test("sit ends with its action; a held item stays until put down", () => {
  const ch = base.characters[0];
  assert.equal(stateAt(ch, 1).sit, 1);
  assert.equal(stateAt(ch, 3.5).sit, 0);
  assert.equal(stateAt(ch, 2.5).holding, "m");
  assert.equal(stateAt(ch, 3.5).holding, "m");
  const put = { ...ch, actions: [...ch.actions, { type: "put", at: 4, duration: 1 }] };
  assert.equal(stateAt(put, 5).holding, null);
});
test("items rest on tables and move in arcs", () => {
  const s = createScene({ ...base, props: [...base.props, { id: "b", type: "ball", x: 0, moves: [{ at: 1, duration: 1, x: 100, arc: 50 }] }] });
  assert.ok(propAt(s, s.props[2], 0).y < propAt(s, s.props[1], 0).y);
  const flying = propAt(s, s.props[3], 1.5), landed = propAt(s, s.props[3], 3);
  assert.equal(flying.x, 50);
  assert.ok(flying.y < landed.y);
  assert.doesNotMatch(renderScene(s, 2.5), /NaN|undefined/);
});
test("every prop type draws", () => {
  const props = PROPS.map((type, i) => ({ id: type, type, x: i * 100 }));
  assert.doesNotMatch(renderScene(createScene({ ...base, props, characters: [{ id: "a", x: 0 }] }), 0), /NaN|undefined/);
});
test("impossible actions are explained", () => {
  assert.throws(() => createScene({ ...base, characters: [{ id: "a", x: 900, actions: [{ type: "sit", at: 0, duration: 1, on: "c" }] }] }), /too far.*walk to x=300/);
  assert.throws(() => createScene({ ...base, characters: [{ id: "a", x: 0, actions: [{ type: "hold", at: 0, duration: 1, prop: "t" }] }] }), /"prop" must name/);
});
