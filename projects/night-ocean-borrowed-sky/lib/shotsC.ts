// Scenes 05-06: The City Beneath the Sea / The Truth.
import type { Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, grad, grp, light } from "./core.js";
import { addBubbles, addDust, addLightShafts, addMist, GOLD, WARM, BLUE } from "./env.js";
import { addCharacter } from "./characters.js";
import { addPip, addCompass, addLantern } from "./props.js";
import { addGear, addUnderwaterCity, addGlobes } from "./undersea.js";
import type { ShotCtx } from "./types.js";

function underwaterBase(c: ShotCtx, opts: { shafts?: number; bubbles?: number; dust?: boolean } = {}): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("uwSky", 0, 0, W, H, [[0, "#0d3d5c"], [0.35, "#0a2f4d"], [0.75, "#061c33"], [1, "#030e1b"]], { z: -100 }));
  b.addNode(grad("uwSurface", 0, 0, W, 200, [[0, "#5ab6d8"], [0.5, "#1f6b8d"], [1, "#0a2f4d"]], { z: -99, opacity: 0.4 }));
  addLightShafts(b, tracks, dur, { color: "#8fd8f5", opacity: opts.shafts ?? 0.16, y1: H + 60 });
  addBubbles(b, { rate: 22, opacity: 0.45, seed: c.shot.id });
  if (opts.dust !== false) addDust(b, { rate: 20, opacity: 0.4, color: ["#bfe9ff", "#ffe9b0"], seed: c.shot.id + "d" });
}

export function shot05A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.2 });
  addUnderwaterCity(b, tracks, { baseY: 930, dur, seed: "s5a" });
  // Foreground rocks and kelp at the bottom corners.
  b.addNode(poly("fgRockL", [[0, 1100], [0, 860], [180, 900], [320, 990], [420, 1100]], "#04101d", { z: -10 }));
  b.addNode(poly("fgRockR", [[W, 1100], [W, 880], [1740, 910], [1600, 1010], [1520, 1100]], "#04101d", { z: -10 }));
  for (let i = 0; i < 7; i++) {
    const x = 80 + i * 34, h = 140 + (i % 3) * 60;
    b.addNode(line(`kelp${i}`, [[x, 1080], [x + 16, 1080 - h * 0.5], [x - 8, 1080 - h]], "#0c3b45", 7, { z: -9, opacity: 0.8 }));
  }
  // Hundreds of dim trapped stars in globes.
  const r = rng("s5a-globes");
  const items: Array<{ id: string; x: number; y: number; r: number; bright: number }> = [];
  for (let i = 0; i < 14; i++) {
    items.push({ id: `g${i}`, x: 120 + r() * 1680, y: 420 + r() * 300, r: 20 + r() * 18, bright: 0.15 + r() * 0.35 });
  }
  addGlobes(b, items, -24);
  // Mira small, near the bottom.
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 960, y: 1040, dur, seed: 61, intensity: 0.45 });
  addPip(b, tracks, { x: 1040, y: 900, dur, scale: 0.9, at: 0.4, until: dur - 0.2, path: (t) => [1040 + Math.sin(t * 0.8) * 34, 900 + Math.sin(t * 1.3) * 14 - 10] });
  b.addNode(ell("cityGlow", 960, 760, 620, 240, "#2b8fb5", { z: -30, opacity: 0.1, blendMode: "screen" }));
  light(b, "uwLight", { x: 960, y: 380, color: "#8fd8f5", intensity: 0.3, radius: 1100, mode: "screen" });
}

export function shot05B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.14 });
  // Background towers and arches.
  addUnderwaterCity(b, tracks, { baseY: 1020, dur, seed: "s5b" });
  addMist(b, tracks, dur, { y: 880, opacity: 0.1, color: "#9fd8ef", drift: 50 });
  // A chain of large glass globes with tiny living stars inside.
  const items: Array<{ id: string; x: number; y: number; r: number; bright: number }> = [
    { id: "gb0", x: 260, y: 500, r: 118, bright: 0.22 },
    { id: "gb1", x: 620, y: 590, r: 102, bright: 0.55 },
    { id: "gb2", x: 960, y: 480, r: 112, bright: 0.2 },
    { id: "gb3", x: 1320, y: 570, r: 104, bright: 0.72 },
    { id: "gb4", x: 1700, y: 500, r: 120, bright: 0.3 },
  ];
  const kids: any[] = [];
  for (const it of items) {
    const core = it.bright < 0.3 ? "#a98644" : "#ffe08a";
    kids.push(ell(`${it.id}-glow`, it.x, it.y, it.r * 2.2, it.r * 2.2, GOLD, { opacity: 0.07 + it.bright * 0.24, blendMode: "screen" }));
    kids.push(ell(`${it.id}-glass`, it.x, it.y, it.r, it.r, "#0c2740", { opacity: 0.5, stroke: "#9fd8ef", strokeWidth: 7 }));
    kids.push(ell(`${it.id}-glassHi`, it.x - it.r * 0.5, it.y - it.r * 0.62, it.r * 0.55, it.r * 0.35, "#dff4ff", { opacity: 0.14 }));
    kids.push(ell(`${it.id}-innerStar`, it.x, it.y, it.r * 0.13, it.r * 0.13, core, { opacity: 0.35 + it.bright * 0.6 }));
    kids.push(line(`${it.id}-h`, [[it.x - it.r * 0.28, it.y], [it.x + it.r * 0.28, it.y]], core, 4, { opacity: 0.35 + it.bright * 0.5 }));
    kids.push(line(`${it.id}-v`, [[it.x, it.y - it.r * 0.28], [it.x, it.y + it.r * 0.28]], core, 4, { opacity: 0.35 + it.bright * 0.5 }));
    kids.push(line(`${it.id}-cable`, [[it.x, it.y - it.r], [it.x, it.y - it.r * 4]], "#2a4258", 4, { opacity: 0.6 }));
    kids.push(ell(`${it.id}-cap`, it.x, it.y - it.r - 12, it.r * 0.32, 6, "#3c5670"));
  }
  b.addNode(grp("globes", kids, { z: -20 }));
  // Pip reaches toward one, and that star pulses in response.
  tracks.push(scalarTrack("gb3-glow.opacity", [
    { t: 0, v: 0.2 }, { t: 4.8, v: 0.2 }, { t: 5.3, v: 0.62 }, { t: 5.8, v: 0.28 }, { t: 6.4, v: 0.66 }, { t: 7.2, v: 0.3 },
  ] as never) as unknown as Track);
  tracks.push(scalarTrack("gb3-innerStar.opacity", [
    { t: 0, v: 0.75 }, { t: 4.8, v: 0.7 }, { t: 5.3, v: 0.4 }, { t: 5.8, v: 0.95 }, { t: 6.4, v: 0.55 }, { t: 7.2, v: 0.95 },
  ] as never) as unknown as Track);
  addPip(b, tracks, {
    x: 760, y: 660, dur, scale: 1.05, at: 0.2, until: dur - 0.2,
    path: (t) => {
      const u = t / dur;
      return [700 + u * 640, 650 - Math.sin(u * Math.PI) * 80 + Math.sin(t * 2.1) * 14];
    },
  });
  // Foreground bubbles for depth.
  b.addNode(ell("fgBubble1", 360, 860, 26, 26, "none", { z: 22, stroke: "#bfe9ff", strokeWidth: 4, opacity: 0.35 }));
  b.addNode(ell("fgBubble2", 1580, 920, 34, 34, "none", { z: 22, stroke: "#bfe9ff", strokeWidth: 5, opacity: 0.3 }));
  b.addNode(ell("fgBubble3", 700, 1000, 18, 18, "none", { z: 22, stroke: "#bfe9ff", strokeWidth: 3, opacity: 0.35 }));
  light(b, "globeLight", { x: 1200, y: 600, color: GOLD, intensity: 0.34, radius: 760, mode: "screen" });
}

export function shot05C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.12, dust: true });
  // Colossal central engine, wide and symmetrical.
  b.addNode(grad("beamUp", 860, -20, 200, 620, [[0, "#bae6fd"], [0.5, "#7dd3fc"], [1, "#38bdf8"]], { z: -62, opacity: 0.34, blendMode: "screen" }));
  b.addNode(grad("beamCore", 930, -20, 60, 600, [[0, "#ffffff"], [1, "#bae6fd"]], { z: -61, opacity: 0.32, blendMode: "screen" }));
  tracks.push(scalarTrack("beamUp.opacity", [{ t: 0, v: 0.24 }, { t: dur * 0.3, v: 0.4 }, { t: dur * 0.6, v: 0.28 }, { t: dur, v: 0.38 }] as never) as unknown as Track);
  b.addNode(ell("engineGlow", 960, 560, 520, 460, BLUE, { z: -66, opacity: 0.13, blendMode: "screen" }));
  addGear(b, tracks, { id: "engineGearBig", x: 960, y: 570, r: 330, teeth: 26, dur, spin: 0.38, color: "#102b42", stroke: "#4a7b9a", z: -62 });
  addGear(b, tracks, { id: "engineGearMid", x: 960, y: 570, r: 210, teeth: 18, dur, spin: -0.62, color: "#0d2438", stroke: "#6aa8c4", z: -61 });
  addGear(b, tracks, { id: "engineGearIn", x: 960, y: 570, r: 116, teeth: 12, dur, spin: 1.0, color: "#0a1c2c", stroke: "#9fd8ef", z: -60 });
  b.addNode(ell("engineCore", 960, 570, 62, 62, "#dff4ff", { z: -59, opacity: 0.9 }));
  b.addNode(ell("engineCoreHalo", 960, 570, 150, 150, "#7dd3fc", { z: -60, opacity: 0.3, blendMode: "screen" }));
  tracks.push(scalarTrack("engineCoreHalo.opacity", [{ t: 0, v: 0.22 }, { t: dur * 0.25, v: 0.42 }, { t: dur * 0.5, v: 0.2 }, { t: dur * 0.75, v: 0.4 }, { t: dur, v: 0.26 }] as never) as unknown as Track);
  // Side supports.
  for (const sx of [250, 1670]) {
    b.addNode(rect(`support${sx}`, sx - 70, 260, 140, 720, "#0b2236", { z: -60 }));
    b.addNode(rect(`supportHi${sx}`, sx + 34, 260, 36, 720, "#163a55", { z: -59, opacity: 0.7 }));
    addGear(b, tracks, { id: `sideGear${sx}`, x: sx, y: 440, r: 92, teeth: 12, dur, spin: sx === 250 ? -0.7 : 0.7, color: "#0d2538", stroke: "#355f7c", z: -58 });
  }
  // Trapped star globes around the lower sides.
  const items: Array<{ id: string; x: number; y: number; r: number; bright: number }> = [];
  for (let i = 0; i < 8; i++) {
    items.push({ id: `e${i}`, x: i < 4 ? 160 + i * 150 : 1260 + (i - 4) * 150, y: 760 + (i % 2) * 70, r: 38, bright: 0.25 + (i % 3) * 0.16 });
  }
  addGlobes(b, items, -26);
  // Floor platform and Mira, small at lower left.
  b.addNode(poly("platform", [[420, 1080], [520, 960], [1400, 960], [1500, 1080]], "#071727", { z: -40 }));
  b.addNode(line("platformEdge", [[520, 960], [1400, 960]], "#2c5d7c", 5, { z: -39 }));
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 560, y: 1020, dur, seed: 63, intensity: 0.45 });
  addPip(b, tracks, { x: 660, y: 880, dur, scale: 0.95, at: 0.5, until: dur - 0.2, dim: 0.35, path: (t) => [660 + Math.sin(t * 1.1) * 30, 880 + Math.sin(t * 1.7) * 14] });
  light(b, "engineLight", { x: 960, y: 560, color: BLUE, intensity: 0.5, radius: 1000, mode: "screen" });
  light(b, "beamLight", { x: 960, y: 160, color: "#bae6fd", intensity: 0.36, radius: 640, mode: "screen" });
  addMist(b, tracks, dur, { y: 930, opacity: 0.1, color: "#9fd8ef", drift: 40 });
}

export function shot06A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.12 });
  // Back of the engine at left; side passage at right with blue glow.
  b.addNode(poly("engineEdge", [[0, 0], [520, 0], [620, 300], [560, 700], [680, H], [0, H]], "#081b2c", { z: -50 }));
  addGear(b, tracks, { id: "sideGearA", x: 250, y: 470, r: 170, teeth: 14, dur, spin: 0.3, color: "#0e2438", stroke: "#3a6480", z: -46 });
  b.addNode(poly("passage", [[1380, 260], [1720, 220], [1820, 960], [1480, 980]], "#061728", { z: -52 }));
  b.addNode(ell("passageGlow", 1620, 560, 240, 360, BLUE, { z: -51, opacity: 0.14, blendMode: "screen" }));
  addGlobes(b, [{ id: "gg0", x: 900, y: 420, r: 44, bright: 0.3 }, { id: "gg1", x: 1080, y: 560, r: 34, bright: 0.2 }, { id: "gg2", x: 760, y: 620, r: 30, bright: 0.45 }], -30);
  // Elias emerges with his old lantern, inside a faint bubble field.
  b.addNode(ell("bubbleField", 1330, 640, 210, 310, "none", { z: 4, stroke: "#bae6fd", strokeWidth: 4, opacity: 0.28 }));
  tracks.push(scalarTrack("bubbleField.opacity", [{ t: 0, v: 0.05 }, { t: 2.0, v: 0.2 }, { t: 3.2, v: 0.32 }, { t: dur, v: 0.24 }] as never) as unknown as Track);
  addCharacter(b, tracks, { id: "elias", kind: "elias", x: 1330, y: 940, dur, seed: 65, intensity: 0.5 });
  addLantern(b, tracks, { x: 1470, y: 610, scale: 1.25, id: "lantern", initial: 1, dur, glow: 0.8 });
  tracks.push(scalarTrack("lantern.x", [{ t: 0, v: 1540 }, { t: 2.4, v: 1470 }, { t: dur, v: 1470 }] as never) as unknown as Track);
  tracks.push(scalarTrack("lantern.y", [{ t: 0, v: 640 }, { t: 2.4, v: 610 }, { t: dur, v: 610 }] as never) as unknown as Track);
  // Mira watching from the left.
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 700, y: 1000, dur, seed: 67, intensity: 0.4 });
  addPip(b, tracks, { x: 600, y: 900, dur, scale: 0.9, at: 0.2, until: dur - 0.2, dim: 0.3, path: (t) => [600 + Math.sin(t * 0.9) * 22, 900 + Math.sin(t * 1.5) * 10] });
  light(b, "lanternWarm", { x: 1430, y: 600, color: WARM, intensity: 0.42, radius: 640, mode: "screen" });
  light(b, "passageBlue", { x: 1600, y: 560, color: BLUE, intensity: 0.28, radius: 700, mode: "screen" });
  addMist(b, tracks, dur, { y: 920, opacity: 0.09, color: "#9fd8ef", drift: -40 });
}

export function shot06B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.08 });
  b.addNode(ell("bgEngine", 960, 560, 620, 420, BLUE, { z: -50, opacity: 0.13, blendMode: "screen" }));
  addGear(b, tracks, { id: "bgGear", x: 960, y: 580, r: 290, teeth: 20, dur, spin: 0.2, color: "#0c2338", stroke: "#2f5878", z: -48, opacity: 0.7 });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 760, y: 1040, dur, seed: 69, intensity: 0.5,
    actions: [{ action: "surprisePop", at: 5.9, duration: 0.9, intensity: 0.55 }, { action: "nod", at: 8.6, duration: 0.8, intensity: 0.4 }],
  });
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 1190, y: 1010, dur, seed: 71, intensity: 0.45,
    actions: [{ action: "shrug", at: 5.2, duration: 1.2, intensity: 0.3 }, { action: "nod", at: 6.6, duration: 0.8, intensity: 0.45 }],
  });
  b.addNode(ell("bubbleField", 1190, 720, 250, 380, "none", { z: 4, stroke: "#bae6fd", strokeWidth: 4, opacity: 0.22 }));
  addPip(b, tracks, { x: 640, y: 950, dur, scale: 0.8, at: 0.2, until: dur - 0.2, dim: 0.25, lightIntensity: 0.24, path: (t) => [640 + Math.sin(t * 0.8) * 16, 950 + Math.sin(t * 1.4) * 8] });
  light(b, "confessBlue", { x: 960, y: 420, color: BLUE, intensity: 0.32, radius: 1000, mode: "screen" });
  light(b, "confessWarm", { x: 1200, y: 800, color: WARM, intensity: 0.22, radius: 480, mode: "screen" });
}

export function shot06C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  underwaterBase(c, { shafts: 0.1 });
  // A nearly extinguished globe, large.
  b.addNode(ell("globeGlowBig", 620, 520, 420, 420, GOLD, { z: -30, opacity: 0.06, blendMode: "screen" }));
  b.addNode(ell("globeGlassBig", 620, 520, 220, 220, "#0c2740", { z: -20, opacity: 0.55, stroke: "#9fd8ef", strokeWidth: 11 }));
  b.addNode(ell("globeHi", 500, 380, 110, 60, "#dff4ff", { z: -19, opacity: 0.13 }));
  b.addNode(ell("globeStarCore", 620, 520, 24, 24, "#c9a45a", { z: -18, opacity: 0.6 }));
  b.addNode(line("globeStarH", [[540, 520], [700, 520]], "#c9a45a", 8, { z: -18, opacity: 0.5 }));
  b.addNode(line("globeStarV", [[620, 440], [620, 600]], "#c9a45a", 8, { z: -18, opacity: 0.5 }));
  tracks.push(scalarTrack("globeStarCore.opacity", [{ t: 0, v: 0.55 }, { t: 2.2, v: 0.4 }, { t: 3.2, v: 0.12 }, { t: dur, v: 0.06 }] as never) as unknown as Track);
  b.addNode(ell("globeCapTop", 620, 286, 70, 12, "#3c5670", { z: -17 }));
  // Cracks appear at 2.6s.
  const crackPts: Array<Array<[number, number]>> = [
    [[660, 360], [700, 420], [680, 480], [720, 540], [700, 620]], [[700, 420], [760, 440]], [[680, 480], [610, 500], [580, 560]],
    [[620, 700], [650, 640], [700, 620]], [[520, 430], [560, 470], [540, 520]],
  ];
  crackPts.forEach((pts, i) => {
    b.addNode(line(`crack${i}`, pts, "#d9f4ff", 4, { z: -16, opacity: 0 }));
    tracks.push(scalarTrack(`crack${i}.opacity`, [{ t: 0, v: 0 }, { t: 2.55, v: 0 }, { t: 2.75 + i * 0.04, v: 0.9 }, { t: dur, v: 0.75 }] as never) as unknown as Track);
  });
  // A wave of darkness sweeps through the engine.
  b.addNode(ell("darkWave", 120, 560, 160, 640, "#02060c", { z: 6, opacity: 0 }));
  tracks.push(scalarTrack("darkWave.x", [{ t: 0, v: 120 }, { t: 2.9, v: 120 }, { t: 4.2, v: 1900 }, { t: dur, v: 1900 }] as never) as unknown as Track);
  tracks.push(scalarTrack("darkWave.opacity", [{ t: 0, v: 0 }, { t: 2.9, v: 0 }, { t: 3.2, v: 0.72 }, { t: 4.3, v: 0.55 }, { t: 5.0, v: 0 }] as never) as unknown as Track);
  // Mira's face on the right; focus shifts toward her.
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 1380, y: 1010, dur, seed: 73, intensity: 0.4,
    actions: [{ action: "surprisePop", at: 2.9, duration: 0.8, intensity: 0.5 }],
  });
  // Pip falls.
  addPip(b, tracks, {
    x: 500, y: 600, dur, scale: 0.95, at: 0.2, until: dur - 0.1, dim: 0.15, lightIntensity: 0.2,
    opacityKeys: [[0, 0.1], [0.5, 0.85], [2.8, 0.65], [3.2, 0.25], [4.4, 0.2], [dur, 0.15]],
    path: (t) => [500 + t * 14, 600 + Math.max(0, t - 2.8) * 86 + Math.min(t, 2.8) * 4],
  });
  addMist(b, tracks, dur, { y: 930, opacity: 0.1, color: "#9fd8ef", drift: -40 });
  light(b, "globeDim", { x: 620, y: 520, color: GOLD, intensity: 0.26, radius: 620, mode: "screen" });
  void addDust; void WARM; void addCompass;
}
