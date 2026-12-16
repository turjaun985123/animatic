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
  "c46541f98244bae48f9f139ceafe92d5f5e0c2420e04dfb0c576fbaa5489d814",
  "fa728d750db25e146937de4095f6a197107841fecc225db0c291666644fdc916",
  "d5c6bacc66a3540a5e20fc78a4a5220d90f15e9aa69e8aa792e2c8f32742de2b",
  "2ba37b42edc8f97e1b44b13d1a05fe179a330b9640b0e08ad8e45057e93848f2",
  "103fc6c84c3d38e18fbad29c55f9a07f9c811236fd81760e46838030c283b774",
  "f3bb1d6f523d37fba439be965edaef9014a810b914655d71381cadaec8ca3bb7",
  "a40829d93352e93c2e7cdbf7c8e0e05303aef858c360a3036010b518bfb24f92",
  "cb997189341f0cab455f36463778ebbd65035c4361bfb2ff2dd0311c8ec171ee",
  "f046933c862df839d4af201c539d60ad2eb6b5194e42e2dab2496b2f39bc4549",
  "5424b9193b57bdae389869f914b3d280690933345690a45e135912cc6493632e",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "0a6faa3f218b210582f347bb4dc4f9ade25c19682b6d687639d030ff762e41b9",
  "496e4a69ae77dd93dc324e933da9486abcff946dd42cfb9354ef78dbebbca6f9",
  "af0630ab9137e0f18eb3cee9c0ed41ad92bc1edb97554905c20bf044eb04b820",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf",
  "648443c52663d4fcac7dff3e66841fadbcc5538ae31085999c324dd182d6bccf"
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
