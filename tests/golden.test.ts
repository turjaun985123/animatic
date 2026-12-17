import { describe, it, expect } from "vitest";
import { SceneBuilder, scalarTrack, discreteTrack, type Track } from "@animatic/core";
import { buildStickman, buildHumanoid, createRig } from "@animatic/rig";
import { wave, walkCycle, jump } from "@animatic/motion";
import { hashFrames } from "@animatic/render";

/** Golden-frame regression: 20 key frames of a fixed scene must hash identically.
 *  Hashes were generated from this exact scene; regenerate only with a deliberate
 *  renderer change (update both generator scene and expectations together). */
function goldenScene() {
  const rig = createRig(buildStickman({ height: 180 }));
  const walk = walkCycle("hero", rig, { distance: 200, start: { x: 30, y: 150 } });
  const wv = wave("hero", rig, { start: { x: 230, y: 150 } });
  const jmp = jump("hero", rig, { start: { x: 230, y: 150 } });
  const shift = (tracks: typeof walk.tracks, dt: number) =>
    tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + dt })) } as unknown as Track));
  return SceneBuilder.create({ width: 320, height: 180, fps: 30, background: "#dbeafe", duration: 6 })
    .shape("ground", { kind: "rect", points: [[0, 150], [320, 150], [320, 180], [0, 180]], fill: "#64748b" })
    .shape("sun", { kind: "ellipse", points: [], rx: 16, ry: 16, fill: "#fde047" }, { x: 280, y: 36 })
    .character("hero", buildStickman({ height: 180 }), { x: 0, y: 0 })
    .character("other", buildHumanoid({ height: 170 }), { x: 275, y: 150 })
    .text("title", "GOLDEN", { x: 12, y: 34 }, { fontSize: 18, fill: "#111827" })
    .addTracks([
      ...shift(walk.tracks, 0),
      ...shift(wv.tracks, 2.2),
      ...shift(jmp.tracks, 3.6),
      discreteTrack("hero.mouth", [{ t: 0.5, v: "AI" }, { t: 1.2, v: "O" }, { t: 2.4, v: "E" }, { t: 3.0, v: "MBP" }]) as unknown as Track,
      scalarTrack("hero.jaw", [{ t: 0.5, v: 0.8 }, { t: 1.2, v: 0.3 }, { t: 2.2, v: 0 }, { t: 2.6, v: 0.6 }, { t: 3.2, v: 0 }]) as unknown as Track,
    ])
    .build();
}
const TIMES = [0, 0.33, 0.66, 1, 1.33, 1.66, 2, 2.33, 2.66, 3, 3.33, 3.66, 4, 4.33, 4.66, 5, 5.33, 5.66, 5.9, 6];
const EXPECTED = [
  "75cce3af5b6a81e8f0d4b213ea55d5f584f5f3ab7ee8b28edd7ffb7b778b5ea1",
  "ba3131a05c28746452b4cb840e72e946442d42722c79cca59966da19f096bf4f",
  "897213764147d1ec5ee83da0391d4658ba79bb9bfe36a178b0e9ea5f00328ade",
  "e20ae2164d7140847a0b873a28d7f2bce08c10d182d3291bf8b6a615ee8d5b19",
  "73d3ac0221982b21b948b37ffe07d71e45626578a10ba3eab1fd91e6bbddd3a1",
  "c58766c0dd505742990d8d4650d7944f4d42071c23a868aced7d84237b522cc8",
  "03644e9416d0e136d6bfe0e4f839acc7735b50098445ad66d91c3e8f6a490fba",
  "1f06c619aa8f91df3a53b320a16c73dae7de84ba0de10b66fa3bbc116ae7bf2d",
  "9dfd83ffeb6e01bf67de1951373c12e20cf038aaa92e07a30f538ce3f710eea1",
  "73c1b7606413c73e8d92fdd06e13d531928690422fcb3cc78f7e2193858fbcf4",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "7d866ed878ca525a1e1eb40dcc883512a6652f42c66df10d0309d274d1871b15",
  "19db0d427498602963c20237fd4cd8b290b3839fb81132eac11d6884b3947a02",
  "c171dd0b86e7af6a4d3f09ac31f7c5e98f879c0c2c59352911b739087ff5ea4d",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
  "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db",
];
describe("golden frames", () => {
  it("20 key frames match stored hashes (byte-deterministic renderer)", () => {
    const scene = goldenScene();
    const hashes = hashFrames(scene, TIMES, { width: 320, height: 180 });
    expect(hashes.length).toBe(20);
    for (let i = 0; i < TIMES.length; i++) {
      expect(hashes[i], `t=${TIMES[i]}`).toBe(EXPECTED[i]);
    }
  });
  it("silver-bytes: hashes stable across scene rebuilds", () => {
    const a = hashFrames(goldenScene(), [0.66, 2.66, 4.33], { width: 320, height: 180 });
    const b = hashFrames(goldenScene(), [0.66, 2.66, 4.33], { width: 320, height: 180 });
    expect(a).toEqual(b);
    expect(a).toEqual([EXPECTED[2], EXPECTED[8], EXPECTED[13]]);
  });
});
