import { describe, it, expect } from "vitest";
import { GOLDEN_SCENES, goldenHash } from "./golden-scenes.js";
import { computeSSIM, renderFrameToCanvas, canvasToRaw } from "@animatic/render";
import { renderFrame } from "@animatic/core";

/** 60 golden key frames: demo (20) + physics/particles/postfx/Bangla/stylepack (40). */
const EXPECTED: Record<string, string[]> = {
  "A-demo": [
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
    "94f337bee3146948e8a2e8333650972d14aa0ca0e07ced43376944b2087729db"
  ],
  "B-physics": [
    "dc814a16cd510c590fe45018898e6d3963d959012fcb891f0f80cfb5fbee4173",
    "4d9bdec342a3897ff7683a9bc902460f0f6adf4895356b97f670fcd1571e87ab",
    "e939749594b9501e3d6ce795ac5ab016658f4f2fc8c956f17ab0059dc31732e0",
    "938ad4e5afb8631913b0fae6c52533a630dc43d12fece653763597ac31f3e8c6",
    "5c2e16013d9cb10398f27dea5aef9fff50b66bb9fd862f7fe1b5da26e768d1c2",
    "5c2e16013d9cb10398f27dea5aef9fff50b66bb9fd862f7fe1b5da26e768d1c2",
    "5c2e16013d9cb10398f27dea5aef9fff50b66bb9fd862f7fe1b5da26e768d1c2",
    "5c2e16013d9cb10398f27dea5aef9fff50b66bb9fd862f7fe1b5da26e768d1c2"
  ],
  "C-particles": [
    "c128b1ea6c2387a6a6968eb68dec8aa5c664f877104251b7ad47ef277c0c6d3a",
    "0e0edcf1264137c47af340a9bcb20c91dec6b7ed8a4bfbcec06d0785bc4d4e3a",
    "5a8ce8340c655c6f72baa9f1f5ab7da489de1e831ed88c61a0967f24b3c6df9f",
    "3ec2eb9e3ac3ac83072568f547cb12b970a09203cbf33e378cb1da9c3d97d649",
    "ab3c9de4775d2ea5ec460be67710682f370b56ceb84bffb3ab135f62f26b6d62",
    "555b53495c89417ffaaa341c51818d4d2e24aec28e8ae381297f3cd167e53536",
    "babd59f6eaffe620864cd7e1fad992206b03b606216a94d41548484cda4c102c",
    "23560ab0a8558f4ad7fcc8a774c74113ae498f4bba56ff4d151f7875308ddbaa"
  ],
  // v4 P2: intentional change — bloom blur moved from JS Gaussian to native Skia blur (see CHANGELOG 4.0.0-dev)
  "D-postfx": [
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057",
    "50775925479eae3881f0d5b44b9b909f20fbad4ba4d667214401226368c49057"
  ],
  "E-bangla": [
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29",
    "015e90f90aa0b6130e504e8d89425d8ec81b55ecbabc929e5be257fcb66fb749",
    "015e90f90aa0b6130e504e8d89425d8ec81b55ecbabc929e5be257fcb66fb749",
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29",
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29",
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29",
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29",
    "11313276c7b0827a7b8de19751d4077725b6b051dfc6bd028d661402d3394e29"
  ],
  "F-stylepack": [
    "1006592a5d12876846213ef2332d4340752e0113f845c499c32352673c0dde91",
    "108a3ae7b7cbe8202cd1e6bce25cc9c9617c874848a7df324f0be9872f98ef09",
    "028f74bc852b86a3e58a2f74566c9044282f677ba22b7fcf82fef8401ce2ec2d",
    "3b055bcb8be54debdf3c9fe042f0894b8611410c25b3208d9d0eb1005fe1f30c",
    "fc3f62ce4a892a7b519318f950cd94ea0c5380e2653b25ce6701aeda112da4be",
    "a8e7655400c335769750d29e6203b5ff99420f3d336cd9efe7e6945d24ee3c67",
    "fc3f62ce4a892a7b519318f950cd94ea0c5380e2653b25ce6701aeda112da4be",
    "fc3f62ce4a892a7b519318f950cd94ea0c5380e2653b25ce6701aeda112da4be"
  ]
};

describe("golden frames v2 (60)", () => {
  it("all 60 key frames hash-identical to stored goldens", () => {
    let total = 0;
    for (const s of GOLDEN_SCENES) {
      const scene = s.build();
      const expected = EXPECTED[s.name]!;
      expect(expected.length).toBe(s.times.length);
      s.times.forEach((t, i) => {
        total++;
        expect(goldenHash(scene, t), `${s.name}@${t}`).toBe(expected[i]);
      });
    }
    expect(total).toBe(60);
  });
  it("SSIM: identical frames = 1", () => {
    const scene = GOLDEN_SCENES[0]!.build();
    const t = 1.0;
    const a = canvasToRaw(renderFrameToCanvas(renderFrame(scene, t), { width: 160, height: 90 }));
    const b = canvasToRaw(renderFrameToCanvas(renderFrame(scene, t), { width: 160, height: 90 }));
    expect(computeSSIM(a, b, 160, 90)).toBeCloseTo(1, 6);
    const c = canvasToRaw(renderFrameToCanvas(renderFrame(scene, 3.0), { width: 160, height: 90 }));
    expect(computeSSIM(a, c, 160, 90)).toBeLessThan(1);
  });
});
