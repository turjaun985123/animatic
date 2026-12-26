import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { scriptToScene, lineSeconds, frameShot, toSrt, storyboard, createFilm } from "../src/index.js";

const golpo = JSON.parse(await readFile(new URL("../examples/golpo.json", import.meta.url), "utf8")).shots[0];
test("a script can walk, sit and hold", async () => {
  const s = await scriptToScene(golpo);
  const [mina, rafi] = s.characters.map((c) => c.actions.map((a) => a.type));
  assert.ok(mina.includes("walk") && mina.includes("sit"));
  assert.ok(rafi.includes("hold"));
  assert.equal(createFilm({ shots: [s] }).shots.length, 1);
});
test("close-ups keep everyone in frame", () => {
  const f = frameShot(300, [300, 900], 72, 1280, 720), half = 1280 / f.zoom / 2;
  assert.ok(f.x - half <= 300 - 72 && f.x + half >= 900 + 72);
});
test("Bangla gets more time per letter cluster", () => assert.ok(lineSeconds("আমরা সবাই") > lineSeconds("abcdefgh".slice(0, 6))));
test("subtitles follow shot starts", () => {
  const shot = { duration: 2, subtitles: [{ from: 0.5, to: 1.5, text: "hi" }] };
  assert.match(toSrt([shot, shot]), /2\n00:00:02,500 --> 00:00:03,500\nhi/);
});
test("storyboard has one cell per beat with separate ids", async () => {
  const s = await scriptToScene(golpo), svg = storyboard({ shots: [s] });
  assert.equal((svg.match(/<svg x=/g) ?? []).length, s.beats.length);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
});
test("script mistakes are explained", async () => {
  await assert.rejects(scriptToScene({ ...golpo, lines: [{ who: "mina", sit: "nothing" }] }), /line 1: "sit"/);
  await assert.rejects(scriptToScene({ ...golpo, lines: [{ who: "mina" }] }), /needs text/);
});
