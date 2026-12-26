import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerProp, registerSet, createScene, renderScene, speak, videoTool, animateTool, ACTIONS } from "../src/index.js";

test("plugins add props and sets", () => {
  registerProp("lamp", { draw: () => '<g id="lamp"/>', holdable: true });
  registerSet("void", () => [{ depth: 0, svg: '<g id="void"/>' }]);
  const s = createScene({ duration: 1, set: "void", props: [{ id: "l", type: "lamp", x: 100 }], characters: [{ id: "a", x: 300 }] });
  assert.match(renderScene(s, 0), /id="void".*id="lamp"/);
  assert.throws(() => registerProp("cup", { draw: () => "" }), /already exists/);
});
test("speech is generated once per line and voice", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-"));
  const { writeFile } = await import("node:fs/promises");
  let calls = 0;
  const provider = async ({ file, lang }) => { calls++; assert.equal(lang, "bn"); await writeFile(file, "x"); };
  assert.equal(await speak(provider, { text: "সত্যি?" }, dir), await speak(provider, { text: "সত্যি?" }, dir));
  assert.equal(calls, 1);
});
test("tool schemas describe nested fields", () => {
  assert.ok(videoTool.input_schema.properties.lines.items.properties.put);
  assert.deepEqual(animateTool.input_schema.properties.characters.items.properties.actions.items.properties.type.enum, ACTIONS);
  assert.deepEqual(videoTool.input_schema.properties.continuity.enum, ["report", "strict", "repair", "off"]);
  assert.ok(videoTool.input_schema.properties.recover);
  assert.ok(animateTool.input_schema.properties.obstacles.items.properties.moves);
});
