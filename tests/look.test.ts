import { describe, it, expect } from "vitest";
import {
  SceneBuilder, parseScene, validateScene, migrateScene, renderFrame, scalarTrack, CURRENT_SCENE_VERSION,
  type SceneDocument, type ShapeDef,
} from "@animatic/core";
import { renderFrameToCanvas, canvasToRaw, applyPostFx, hashFrames } from "@animatic/render";
import { createFullExecutor } from "@animatic/agent";

function pixel(raw: Buffer, w: number, x: number, y: number): [number, number, number, number] {
  const i = (y * w + x) * 4;
  return [raw[i]!, raw[i + 1]!, raw[i + 2]!, raw[i + 3]!];
}
function renderRaw(scene: SceneDocument, width?: number, height?: number): Buffer {
  const w = width ?? scene.settings.width, h = height ?? scene.settings.height;
  return canvasToRaw(renderFrameToCanvas(renderFrame(scene, 0.2), { width: w, height: h }));
}
function rectScene(fill = "#ff0000", w = 160, h = 120) {
  return SceneBuilder.create({ width: w, height: h, fps: 24, background: "#101010", duration: 1 })
    .shape("box", { kind: "rect", points: [[0, 0], [w, 0], [w, h], [0, h]], fill })
    .build();
}
function mutateShape(scene: SceneDocument, fn: (shape: ShapeDef) => void): void {
  const n = scene.nodes.find((x) => x.id === "box")!;
  if (n.type === "shape") fn(n.shape);
}

describe("scene schema v3: look/light", () => {
  it("CURRENT_SCENE_VERSION is 3 and migrations v1/v2 reach v3 idempotently without mutating input", () => {
    expect(CURRENT_SCENE_VERSION).toBe(3);
    const v2 = { version: 2, name: "old", seed: 3, settings: { width: 320, height: 180, fps: 24, background: { color: "#fff" } }, duration: 1, nodes: [], tracks: [], clips: [], markers: [], dialogue: [], audioTracks: [], style: {} };
    const snapshot = JSON.stringify(v2);
    const migrated = migrateScene(v2);
    expect(migrated["version"]).toBe(3);
    expect(JSON.stringify(v2)).toBe(snapshot);
    const parsed = parseScene(v2);
    expect(parsed.version).toBe(3);
    expect(parseScene(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    const v1 = { version: 1, width: 640, height: 360, fps: 24, nodes: [{ id: "g", type: "group" }, { id: "s", type: "shape", parent: "g", shape: { kind: "rect", points: [[0, 0], [5, 5]] } }] };
    const p1 = parseScene(v1);
    expect(p1.version).toBe(3);
    expect(p1.nodes[0]!.type).toBe("group");
    expect(parseScene(JSON.parse(JSON.stringify(p1)))).toEqual(p1);
  });

  it("validates blend/filter/mask/gradient/light/lens and rejects malformed inputs", () => {
    const ok = parseScene({
      version: 3, name: "v3", seed: 1,
      settings: { width: 320, height: 180, fps: 30, background: { color: "#000000", gradientTo: "#ffffff", gradientAngle: 45 } },
      nodes: [
        { id: "cam", type: "camera", zoom: 1, lens: { vignette: 0.3, dof: 4, focusY: 0.4, focusRange: 0.2, bloom: 0.4, bloomRadius: 12 } },
        { id: "l1", type: "light", light: { kind: "point", color: "#fff2cc", intensity: 0.8, radius: 200 }, transform: { x: 100, y: 80 } },
        { id: "s", type: "shape", blendMode: "multiply", filter: { blur: 2, brightness: 1.2, grayscale: 0.5, dropShadow: { x: 2, y: 3 } }, mask: { kind: "rect", x: 0, y: 0, w: 50, h: 40, rx: 4 }, shape: { kind: "rect", points: [[0, 0], [50, 0], [50, 40], [0, 40]], fillGradient: { kind: "linear", stops: [{ at: 0, color: "#ff0000" }, { at: 1, color: "#0000ff" }] } } },
        { id: "poly", type: "shape", mask: { kind: "polygon", points: [[0, 0], [10, 0], [5, 9]] }, shape: { kind: "polygon", points: [[0, 0], [10, 0], [5, 9]], fill: "#ffffff" } },
      ],
    });
    expect(ok.version).toBe(3);
    expect(ok.nodes.find((n) => n.id === "l1")!.type).toBe("light");
    expect(ok.nodes.find((n) => n.id === "cam")!.type).toBe("camera");
    expect(validateScene({ version: 3, settings: { width: 10, height: 10 }, nodes: [{ id: "x", type: "shape", blendMode: "sparkle", shape: { kind: "rect", points: [] } }] }).ok).toBe(false);
    expect(validateScene({ version: 3, settings: { width: 10, height: 10 }, nodes: [{ id: "x", type: "light", light: { kind: "laser" } }] }).ok).toBe(false);
    expect(validateScene({ version: 3, settings: { width: 10, height: 10 }, nodes: [{ id: "x", type: "shape", mask: { kind: "polygon", points: [[0, 0], [1, 1]] }, shape: { kind: "rect", points: [] } }] }).ok).toBe(false);
    expect(validateScene({ version: 3, settings: { width: 10, height: 10 }, nodes: [{ id: "x", type: "shape", shape: { kind: "rect", points: [], fillGradient: { stops: [{ at: 0, color: "#000" }] } } }] }).ok).toBe(false);
  });

  it("renderFrame exposes lights, camera lens (with channel overrides) and gradient angle", () => {
    const scene = parseScene({
      version: 3, name: "eval", seed: 1,
      settings: { width: 200, height: 100, fps: 24, background: { color: "#111111", gradientTo: "#eeeeee", gradientAngle: 30 } },
      nodes: [
        { id: "cam", type: "camera", zoom: 1, lens: { vignette: 0.2, dof: 2 } },
        { id: "lamp", type: "light", light: { kind: "spot", intensity: 0.4, radius: 120, spread: 1, direction: 0, softness: 0.5, mode: "overlay" }, transform: { x: 70, y: 30 } },
      ],
      tracks: [
        scalarTrack("lamp.intensity", [{ t: 0, v: 1.2 }]),
        scalarTrack("cam.lens.vignette", [{ t: 0, v: 0.7 }]),
      ],
    });
    const fs = renderFrame(scene, 1);
    expect(fs.background.angle).toBe(30);
    expect(fs.lens.vignette).toBeCloseTo(0.7, 6);
    expect(fs.lens.dof).toBe(2);
    expect(fs.lights.length).toBe(1);
    expect(fs.lights[0]!.kind).toBe("spot");
    expect(fs.lights[0]!.intensity).toBeCloseTo(1.2, 6);
    expect(fs.lights[0]!.position.x).toBeCloseTo(70, 6);
    expect(fs.lights[0]!.mode).toBe("overlay");
  });
});

describe("renderer v3: blend, filter, mask, gradients, lights, lens", () => {
  it("blendMode multiply darkens overlapped shapes and is deterministic", () => {
    const a = SceneBuilder.create({ width: 80, height: 60, fps: 24, background: "#000000", duration: 1 })
      .shape("under", { kind: "rect", points: [[0, 0], [40, 0], [40, 60], [0, 60]], fill: "#ff8080" })
      .shape("over", { kind: "rect", points: [[20, 0], [80, 0], [80, 60], [20, 60]], fill: "#8080ff" })
      .build();
    const b = JSON.parse(JSON.stringify(a)) as SceneDocument;
    (b.nodes.find((n) => n.id === "over") as { blendMode?: string }).blendMode = "multiply";
    const ra = renderRaw(a), rb = renderRaw(b);
    expect(pixel(ra, 80, 30, 30)).toEqual([128, 128, 255, 255]);
    expect(pixel(rb, 80, 30, 30)).toEqual([128, 64, 128, 255]);
    expect(pixel(rb, 80, 30, 30)[1]!).toBeLessThan(pixel(ra, 80, 30, 30)[1]!);
    expect(renderRaw(b).equals(rb)).toBe(true);
  });

  it("filter grayscale/blur changes pixels on one node only", () => {
    const a = rectScene("#ff0000", 80, 60);
    const b = JSON.parse(JSON.stringify(a)) as SceneDocument;
    (b.nodes.find((n) => n.id === "box") as { filter?: unknown }).filter = { grayscale: 1 };
    const ra = renderRaw(a), rb = renderRaw(b);
    const p = pixel(rb, 80, 40, 30);
    expect(pixel(ra, 80, 40, 30)).toEqual([255, 0, 0, 255]);
    expect(p[0]).toBe(p[1]);
    expect(p[1]).toBe(p[2]);
    expect(p[0]).toBeLessThan(200);
    const blurred = JSON.parse(JSON.stringify(a)) as SceneDocument;
    (blurred.nodes.find((n) => n.id === "box") as { filter?: unknown }).filter = { blur: 4 };
    const rb2 = renderRaw(blurred);
    expect(pixel(rb2, 80, 0, 0)[0]!).toBeGreaterThan(0);
  });

  it("mask clips shape to local rect/ellipse/polygon", () => {
    const scene = rectScene("#ff0000", 160, 120);
    (scene.nodes.find((n) => n.id === "box") as { mask?: unknown }).mask = { kind: "rect", x: 20, y: 20, w: 40, h: 40 };
    const raw = renderRaw(scene);
    expect(pixel(raw, 160, 30, 30)).toEqual([255, 0, 0, 255]);
    expect(pixel(raw, 160, 100, 100)).toEqual([16, 16, 16, 255]);
    const ell = rectScene("#00ff00", 80, 80);
    (ell.nodes.find((n) => n.id === "box") as { mask?: unknown }).mask = { kind: "ellipse", cx: 40, cy: 40, rx: 20, ry: 20 };
    const er = renderRaw(ell);
    expect(pixel(er, 80, 40, 40)).toEqual([0, 255, 0, 255]);
    expect(pixel(er, 80, 2, 2)).toEqual([16, 16, 16, 255]);
    const poly = rectScene("#0000ff", 80, 80);
    (poly.nodes.find((n) => n.id === "box") as { mask?: unknown }).mask = { kind: "polygon", points: [[0, 0], [40, 0], [0, 40]] };
    const pr = renderRaw(poly);
    expect(pixel(pr, 80, 10, 10)).toEqual([0, 0, 255, 255]);
    expect(pixel(pr, 80, 70, 70)).toEqual([16, 16, 16, 255]);
  });

  it("fillGradient renders linear and radial gradients distinct from flat fill", () => {
    const flat = rectScene("#808080", 160, 120);
    const grad = JSON.parse(JSON.stringify(flat)) as SceneDocument;
    mutateShape(grad, (s) => { s.fillGradient = { kind: "linear", stops: [{ at: 0, color: "#ff0000" }, { at: 1, color: "#0000ff" }] }; });
    const rg = renderRaw(grad), rf = renderRaw(flat);
    const left = pixel(rg, 160, 4, 60), right = pixel(rg, 160, 155, 60);
    expect(left[0]!).toBeGreaterThan(right[0]! + 100);
    expect(right[2]!).toBeGreaterThan(left[2]! + 100);
    expect(left).not.toEqual(pixel(rf, 160, 4, 60));
    const rad = JSON.parse(JSON.stringify(flat)) as SceneDocument;
    mutateShape(rad, (s) => { s.fillGradient = { kind: "radial", stops: [{ at: 0, color: "#ffffff" }, { at: 1, color: "#000000" }] }; });
    const rr = renderRaw(rad);
    expect(pixel(rr, 160, 80, 60)[0]!).toBeGreaterThan(pixel(rr, 160, 2, 2)[0]! + 100);
  });

  it("background gradientAngle rotates the gradient", () => {
    const scene = SceneBuilder.create({ width: 160, height: 120, fps: 24, background: "#ff0000", backgroundTo: "#0000ff", duration: 1 }).build();
    const ra = renderRaw(scene);
    const angled = JSON.parse(JSON.stringify(scene)) as SceneDocument;
    angled.settings.background.gradientAngle = 0;
    const rb = renderRaw(angled);
    // top-right: vertical gradient is near red, horizontal angle-0 gradient is near blue
    expect(pixel(rb, 160, 150, 5)[2]!).toBeGreaterThan(pixel(ra, 160, 150, 5)[2]!);
    expect(pixel(rb, 160, 150, 60)[2]!).toBeGreaterThan(pixel(rb, 160, 10, 60)[2]!);
  });

  it("light nodes brighten their neighborhood according to intensity, radius and kind", () => {
    const base = SceneBuilder.create({ width: 160, height: 120, fps: 24, background: "#202020", duration: 1 }).build();
    const lit = parseScene({
      version: 3, name: "lit", seed: 1, settings: { width: 160, height: 120, fps: 24, background: { color: "#202020" } },
      nodes: [{ id: "lamp", type: "light", light: { kind: "point", color: "#ffffff", intensity: 1, radius: 70, softness: 0.4 }, transform: { x: 80, y: 60 } }],
    });
    const r0 = renderRaw(base), r1 = renderRaw(lit);
    expect(pixel(r1, 160, 80, 60)[0]!).toBeGreaterThan(pixel(r0, 160, 80, 60)[0]! + 40);
    expect(pixel(r1, 160, 5, 5)[0]!).toBe(pixel(r0, 160, 5, 5)[0]);
    expect(renderRaw(lit).equals(r1)).toBe(true);
    const ambient = parseScene({
      version: 3, name: "amb", seed: 1, settings: { width: 160, height: 120, fps: 24, background: { color: "#202020" } },
      nodes: [{ id: "amb", type: "light", light: { kind: "ambient", color: "#ffffff", intensity: 0.6 } }],
    });
    expect(pixel(renderRaw(ambient), 160, 5, 5)[0]!).toBeGreaterThan(pixel(r0, 160, 5, 5)[0]!);
  });

  it("camera lens effects apply deterministic vignette, DOF and bloom", () => {
    const base = SceneBuilder.create({ width: 160, height: 120, fps: 24, background: "#404040", duration: 1 })
      .shape("box", { kind: "rect", points: [[60, 40], [100, 40], [100, 80], [60, 80]], fill: "#ffffff" })
      .camera("camera", { x: 80, y: 60, rot: 0 }, 1)
      .build();
    const r0 = renderRaw(base);
    const withLens = (lens: Record<string, number>): Buffer => {
      const s = JSON.parse(JSON.stringify(base)) as SceneDocument;
      const cam = s.nodes.find((n) => n.type === "camera")!;
      if (cam.type === "camera") cam.lens = { vignette: 0, dof: 0, focusY: 0.5, focusRange: 0.25, bloom: 0, bloomRadius: 10, ...lens };
      return renderRaw(s);
    };
    const vig = withLens({ vignette: 0.8 });
    expect(pixel(vig, 160, 2, 2)[0]!).toBeLessThan(pixel(r0, 160, 2, 2)[0]!);
    expect(pixel(vig, 160, 80, 60)[0]!).toBe(pixel(r0, 160, 80, 60)[0]);
    const dof = withLens({ dof: 4, focusY: 0.1, focusRange: 0.05 });
    // away from focus (y=60 is near focusY=0.5? focusY=0.1 -> center is out of focus): box edge bleeds into background
    expect(pixel(dof, 160, 58, 60)[0]!).toBeGreaterThan(pixel(r0, 160, 58, 60)[0]!);
    expect(pixel(dof, 160, 58, 60)[0]!).toBeLessThan(255);
    const bloom = withLens({ bloom: 0.8, bloomRadius: 8 });
    expect(pixel(bloom, 160, 40, 60)[0]!).toBeGreaterThan(pixel(r0, 160, 40, 60)[0]!);
    expect(withLens({ vignette: 0.8 }).equals(vig)).toBe(true);
    const h = hashFrames(base, [0.2], { width: 160, height: 120 });
    const b2 = JSON.parse(JSON.stringify(base)) as SceneDocument;
    (b2.nodes.find((n) => n.type === "camera") as { lens?: unknown }).lens = { vignette: 0.8, dof: 0, focusY: 0.5, focusRange: 0.25, bloom: 0, bloomRadius: 10 };
    expect(hashFrames(b2, [0.2], { width: 160, height: 120 })[0]).not.toBe(h[0]);
  });
});

describe("postfx deterministic fast path (v4 P2)", () => {
  it("posterize + bloom deterministic, bloom strength 0 is identity on opaque frames", () => {
    const w = 64, h = 48;
    const raw = Buffer.alloc(w * h * 4);
    for (let i = 0; i < raw.length; i += 4) {
      const p = i / 4, x = p % w, y = Math.floor(p / w);
      raw[i] = x < w / 2 ? 255 : 40; raw[i + 1] = y < h / 2 ? 220 : 80; raw[i + 2] = 120; raw[i + 3] = 255;
    }
    const stack = [{ effect: "bloom", threshold: 0.5, strength: 0.6, radius: 3 }, { effect: "posterize", levels: 4 }];
    const a = applyPostFx(raw, w, h, stack);
    const b = applyPostFx(raw, w, h, stack);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(raw)).toBe(false);
    const zero = applyPostFx(raw, w, h, [{ effect: "bloom", threshold: 0.5, strength: 0, radius: 3 }]);
    expect(zero.equals(raw)).toBe(true);
    const blur0 = applyPostFx(raw, w, h, [{ effect: "blur", radius: 0 }]);
    expect(blur0.equals(raw)).toBe(true);
  });
});

describe("agent tools v3 look/light (add_light, set_camera_lens, style_node)", () => {
  const fresh = async () => {
    const ex = createFullExecutor("/tmp/opencode");
    const r = await ex.execute("create_project", { name: "look", width: 320, height: 180, fps: 24 });
    expect(r.ok).toBe(true);
    return ex;
  };
  it("add_light + set_camera_lens happy paths, snapping undo, and failure paths", async () => {
    const ex = await fresh();
    const added = await ex.execute("add_light", { id: "key", kind: "spot", x: 50, y: 60, intensity: 0.9, radius: 150, color: "#ffd166" });
    expect(added.ok).toBe(true);
    const dup = await ex.execute("add_light", { id: "key" });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("DUPLICATE_ID");
    const lightNode = ex.project.scene.nodes.find((n) => n.id === "key")!;
    expect(lightNode.type).toBe("light");
    const lens = await ex.execute("set_camera_lens", { vignette: 0.25, dof: 3, bloom: 0.4, bloomRadius: 9 });
    expect(lens.ok).toBe(true);
    if (lens.ok) expect((lens.result as { lens: { vignette: number } }).lens.vignette).toBe(0.25);
    const bad = await ex.execute("set_camera_lens", { vignette: 2 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("VALIDATION");
    const empty = await ex.execute("set_camera_lens", {});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("VALIDATION");
    const undo = await ex.execute("undo", {});
    expect(undo.ok).toBe(true);
    const cam = ex.project.scene.nodes.find((n) => n.type === "camera")!;
    expect(cam.type === "camera" && cam.lens).toBeFalsy();
    const cleared = await ex.execute("set_camera_lens", { clear: true });
    expect(cleared.ok).toBe(true);
    const missing = await ex.execute("set_camera_lens", { camera: "nope", vignette: 0.2 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("CAMERA_NOT_FOUND");
  });

  it("style_node applies gradient/filter/mask/blend, clears, and rejects invalid targets", async () => {
    const ex = await fresh();
    await ex.execute("add_prop", { id: "box", kind: "box", x: 100, y: 80, scale: 1, color: "#22c55e" });
    let found = false;
    for (const n of ex.project.scene.nodes) if (n.type === "shape") found = true;
    if (!found) await ex.execute("apply_patch", { ops: [{ op: "add", path: "/nodes/-", value: { id: "flat", type: "shape", transform: { x: 0, y: 0 }, shape: { kind: "rect", points: [[0, 0], [50, 0], [50, 50], [0, 50]], fill: "#22c55e" } } }] });
    const styled = await ex.execute("style_node", {
      id: "flat", blendMode: "screen", filter: { brightness: 1.2, blur: 1 },
      mask: { kind: "ellipse", cx: 25, cy: 25, rx: 20, ry: 20 },
      fillGradient: { kind: "linear", stops: [{ at: 0, color: "#ff0000" }, { at: 1, color: "#0000ff" }] },
    });
    expect(styled.ok).toBe(true);
    const flat = ex.project.scene.nodes.find((n) => n.id === "flat")!;
    expect((flat as { blendMode?: string }).blendMode).toBe("screen");
    expect((flat as { mask?: { kind: string } }).mask?.kind).toBe("ellipse");
    expect(flat.type === "shape" && flat.shape.fillGradient?.stops.length).toBe(2);
    const cleared = await ex.execute("style_node", { id: "flat", clear: true });
    expect(cleared.ok).toBe(true);
    expect((flat as { blendMode?: string }).blendMode).toBeUndefined();
    expect(flat.type === "shape" && flat.shape.fillGradient).toBeUndefined();
    const empty = await ex.execute("style_node", { id: "flat" });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("VALIDATION");
    const missing = await ex.execute("style_node", { id: "ghost", blendMode: "multiply" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("NOT_FOUND");
    const cam = await ex.execute("style_node", { id: "camera", blendMode: "multiply" });
    expect(cam.ok).toBe(false);
    if (!cam.ok) expect(cam.error.code).toBe("NOT_STYLABLE");
    await ex.execute("add_character", { id: "hero", look: "rafi-student", x: 100, y: 160, height: 120 });
    const notShape = await ex.execute("style_node", { id: "hero", fillGradient: { kind: "linear", stops: [{ at: 0, color: "#fff" }, { at: 1, color: "#000" }] } });
    expect(notShape.ok).toBe(false);
    if (!notShape.ok) expect(notShape.error.code).toBe("NOT_SHAPE");
  });
});
