import { describe, it, expect } from "vitest";
import { Mulberry32, SceneBuilder } from "@animatic/core";
import { autoRigImage, autoRigFlatSvg, doctorRig, type PixelImage } from "@animatic/autorig";
import { createRig } from "@animatic/rig";
import { generateAction, walkCycle } from "@animatic/motion";
import { lintScene } from "@animatic/agent";

type RGB = [number, number, number];
function makeCanvas(w: number, h: number, bg: RGB | null): { img: PixelImage; set: (x: number, y: number, c: RGB) => void } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (bg) { data[o] = bg[0]; data[o + 1] = bg[1]; data[o + 2] = bg[2]; data[o + 3] = 255; }
    else data[o + 3] = 0;
  }
  const set = (x: number, y: number, c: RGB) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = (y * w + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  };
  return { img: { width: w, height: h, data }, set };
}
function rect(set: (x: number, y: number, c: RGB) => void, x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = Math.floor(y); yy < y + h; yy++) for (let xx = Math.floor(x); xx < x + w; xx++) set(xx, yy, c);
}
function circle(set: (x: number, y: number, c: RGB) => void, cx: number, cy: number, r: number, c: RGB): void {
  for (let yy = Math.floor(cy - r); yy <= cy + r; yy++) for (let xx = Math.floor(cx - r); xx <= cx + r; xx++) {
    if (Math.hypot(xx - cx, yy - cy) <= r) set(xx, yy, c);
  }
}
interface Fixture { img: PixelImage; svg: string }
function makeFigure(seed: number): Fixture {
  const rnd = new Mulberry32(seed);
  const W = 240 + Math.floor(rnd.next() * 80);
  const H = 360 + Math.floor(rnd.next() * 90);
  const skin: RGB = [232, 190, 150];
  const hair: RGB = [38, 32, 28];
  const shirt: RGB = [Math.floor(rnd.next() * 200) + 30, Math.floor(rnd.next() * 200) + 30, Math.floor(rnd.next() * 200) + 30];
  const pants: RGB = [Math.floor(rnd.next() * 140) + 20, Math.floor(rnd.next() * 120) + 20, Math.floor(rnd.next() * 160) + 30];
  const shoe: RGB = [25, 25, 30];
  const alpha = rnd.next() < 0.3;
  const bg: RGB = [Math.floor(rnd.next() * 230) + 10, Math.floor(rnd.next() * 230) + 10, Math.floor(rnd.next() * 230) + 10];
  const { img, set } = makeCanvas(W, H, alpha ? null : bg);
  const cx = W / 2;
  const totalH = H * (0.62 + rnd.next() * 0.2);
  const top = (H - totalH) / 2;
  const headR = totalH * (0.085 + rnd.next() * 0.07); // chibi variance
  const headCy = top + headR;
  const torsoW = totalH * 0.24, torsoH = totalH * 0.3;
  const torsoY = top + headR * 2 - 4;
  const legH = totalH * 0.42;
  const legY = torsoY + torsoH - 4;
  const tPose = rnd.next() < 0.35;
  const armW = totalH * 0.055, upperL = totalH * 0.17, foreL = totalH * 0.155;
  // raster drawing (back to front)
  circle(set, cx, headCy - headR * 0.22, headR, hair);
  circle(set, cx, headCy, headR * 0.94, skin);
  rect(set, cx - torsoW / 2, torsoY, torsoW, torsoH, shirt);
  for (const s of [-1, 1]) {
    if (tPose) {
      const ay = torsoY + totalH * 0.04;
      rect(set, s < 0 ? cx - torsoW / 2 - upperL : cx + torsoW / 2, ay, upperL, armW, shirt);
      rect(set, s < 0 ? cx - torsoW / 2 - upperL - foreL : cx + torsoW / 2 + upperL, ay, foreL, armW * 0.85, skin);
      rect(set, s < 0 ? cx - torsoW / 2 - upperL - foreL - armW * 1.4 : cx + torsoW / 2 + upperL + foreL, ay - armW * 0.1, armW * 1.4, armW * 1.1, skin);
    } else {
      const ax = s < 0 ? cx - torsoW / 2 - armW : cx + torsoW / 2;
      rect(set, ax, torsoY + 4, armW, upperL, shirt);
      rect(set, ax, torsoY + 4 + upperL, armW * 0.9, foreL, skin);
      rect(set, ax - armW * 0.1, torsoY + 4 + upperL + foreL, armW * 1.1, armW * 1.2, skin);
    }
    const lx = s < 0 ? cx - torsoW * 0.36 : cx + torsoW * 0.14;
    rect(set, lx, legY, torsoW * 0.22, legH * 0.55, pants);
    rect(set, lx, legY + legH * 0.55, torsoW * 0.22, legH * 0.45, pants);
    rect(set, lx - 2, legY + legH - 3, torsoW * 0.3, totalH * 0.035, shoe);
  }
  // sprinkle noise (salt) on background
  const rand2 = new Mulberry32(seed * 7 + 1);
  for (let i = 0; i < W * H * 0.002; i++) set(Math.floor(rand2.next() * W), Math.floor(rand2.next() * H), [120, 120, 120]);
  // matching flat SVG (same layout, shapes only)
  const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  const shapes: string[] = [];
  shapes.push(`<circle cx="${cx}" cy="${headCy}" r="${headR * 0.94}" fill="${hex(skin)}"/>`);
  shapes.push(`<rect x="${cx - torsoW / 2}" y="${torsoY}" width="${torsoW}" height="${torsoH}" fill="${hex(shirt)}"/>`);
  for (const s of [-1, 1]) {
    const ax = s < 0 ? cx - torsoW / 2 - armW : cx + torsoW / 2;
    shapes.push(`<rect x="${ax}" y="${torsoY + 4}" width="${armW}" height="${upperL}" fill="${hex(shirt)}"/>`);
    shapes.push(`<rect x="${ax}" y="${torsoY + 4 + upperL}" width="${armW * 0.9}" height="${foreL}" fill="${hex(skin)}"/>`);
    const lx = s < 0 ? cx - torsoW * 0.36 : cx + torsoW * 0.14;
    shapes.push(`<rect x="${lx}" y="${legY}" width="${torsoW * 0.22}" height="${legH}" fill="${hex(pants)}"/>`);
    shapes.push(`<rect x="${lx - 2}" y="${legY + legH - 3}" width="${torsoW * 0.3}" height="${totalH * 0.035}" fill="${hex(shoe)}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${shapes.join("")}</svg>`;
  return { img, svg };
}

describe("autorig v3: raster/flat-SVG pipeline", () => {
  it("50 procedural raster fixtures: >=85% pass Rig Doctor with zero manual edits", () => {
    let passed = 0;
    const failures: string[] = [];
    for (let i = 0; i < 50; i++) {
      const { img } = makeFigure(1000 + i * 37);
      const report = autoRigImage(img);
      if (report.rigDoctor.ok) passed++;
      else failures.push(`fixture ${i}: ${report.rigDoctor.issues.filter((x) => x.severity === "error").map((x) => x.code).join(",")}`);
    }
    console.log(`autorig raster pass: ${passed}/50 failures: ${failures.slice(0, 6).join(" | ")}`);
    expect(passed / 50).toBeGreaterThanOrEqual(0.85);
  });
  it("determinism: same pixels -> identical rig JSON", () => {
    const { img } = makeFigure(4242);
    const a = JSON.stringify(autoRigImage(img).character);
    const b = JSON.stringify(autoRigImage(img).character);
    expect(a).toBe(b);
  });
  it("flat SVG fixtures: >=90% pass Rig Doctor", () => {
    let passed = 0;
    for (let i = 0; i < 10; i++) {
      const { svg } = makeFigure(5000 + i * 91);
      const report = autoRigFlatSvg(svg);
      if (report.rigDoctor.ok) passed++;
    }
    console.log(`autorig flat-svg pass: ${passed}/10`);
    expect(passed).toBeGreaterThanOrEqual(9);
  });
  it("RD codes: zero-length + missing limits flagged; valid rig clean of RD errors", () => {
    const { img } = makeFigure(777);
    const good = autoRigImage(img).character;
    expect(doctorRig(good).issues.filter((i) => i.code.startsWith("RD") && i.severity === "error")).toEqual([]);
    const broken = {
      ...good,
      params: {},
      rig: { bones: good.rig.bones.map((b) => b.name === "forearm_L" ? { ...b, length: 0 } : b) },
    };
    const codes = doctorRig(broken).issues.map((i) => i.code);
    expect(codes).toContain("RD005");
    expect(codes).toContain("RD013");
  });
  it("auto-rigged character passes motion QA on walk/wave/jump/sit", () => {
    const { img } = makeFigure(31337);
    const character = autoRigImage(img).character;
    const rig = createRig(character);
    for (const action of ["walk", "wave", "jump", "sit"] as const) {
      const gen = action === "walk"
        ? walkCycle("hero", rig, { distance: 200, start: { x: 220, y: 300 } })
        : generateAction(action, "hero", rig, { start: { x: 320, y: 300 }, duration: 2, fps: 30 });
      const scene = SceneBuilder.create({ width: 640, height: 360, fps: 30, background: "#dbeafe", duration: 3 })
        .shape("ground", { kind: "rect", points: [[0, 300], [640, 300], [640, 360], [0, 360]], fill: "#64748b" })
        .character("hero", character, { x: 0, y: 0 })
        .addTracks(gen.tracks as never)
        .build();
      const issues = lintScene(scene).filter((i: { severity: string }) => i.severity === "error");
      expect(issues, `${action}: ${issues.map((i) => i.code).join(",")}`).toEqual([]);
    }
  });
  it("refuses empty foreground with structured fixable error", () => {
    const { img } = makeCanvas(100, 100, [200, 200, 200]);
    expect(() => autoRigImage({ width: 100, height: 100, data: img.data })).toThrow(/Foreground/);
  });
});
