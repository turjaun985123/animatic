import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptToScene, createFilm, renderShot, soundArgs } from "../src/index.js";

const script = { cast: [{ id: "a" }, { id: "b" }], lines: [{ who: "a", text: "Hello there", face: "happy" }, { who: "b", text: "Hi" }] };
test("lines are timed one after another with close-ups", async () => {
  const s = await scriptToScene(script);
  const [first, second] = s.characters.map((c) => c.actions.find((x) => x.type === "say"));
  assert.ok(second.at >= first.at + first.duration);
  assert.equal(s.camera.length, 3);
  assert.ok(s.duration > second.at + second.duration);
});
test("script mistakes name the line", async () => {
  await assert.rejects(scriptToScene({ ...script, lines: [{ who: "z", text: "x" }] }), /line 1: "who"/);
  await assert.rejects(scriptToScene({ ...script, lines: [{ who: "a", text: "x", face: "bored" }] }), /Unknown expression/);
});
test("shots join with fades and titles", async () => {
  const shot = await scriptToScene({ ...script, title: "A <tale>" });
  const film = createFilm({ shots: [shot, shot] });
  assert.equal(film.shots[1].start, film.shots[0].frames / 30);
  assert.match(renderShot(film, 0, 1), /A &#60;tale&#62;/);
  assert.match(renderShot(film, 0, 0), /fill="#000000" opacity="1"/);
  assert.throws(() => createFilm({ shots: [shot, { ...shot, fps: 24 }] }), /same width, height and fps/);
});
test("music is looped and lowered under speech", () => {
  const args = soundArgs([{ path: "v.wav", at: 1, duration: 2 }], { path: "m.mp3", volume: 0.2 }, 8).join(" ");
  assert.match(args, /-stream_loop -1/);
  assert.match(args, /between\(t,1\.00,3\.00\).*0\.070,0\.2/);
  assert.deepEqual(soundArgs([], undefined, 8), []);
});

test("the video tool reports errors instead of throwing", async () => {
  const { runMakeVideo } = await import("../src/index.js");
  const out = await runMakeVideo({ cast: [], lines: [] }, "x.mp4");
  assert.equal(out.ok, false);
  assert.match(out.error, /cast/);
});
