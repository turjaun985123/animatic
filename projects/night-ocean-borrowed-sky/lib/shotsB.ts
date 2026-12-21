// Scenes 03-04: The Star-Moth / Down to the Water.
import type { Track } from "@animatic/core";
import { scalarTrack, discreteTrack } from "@animatic/core";
import { W, H, rect, poly, ell, line, grad, grp, light } from "./core.js";
import { addSky, addClouds, addSea, addMist, addRain, addBubbles, GOLD, WARM, BLUE } from "./env.js";
import { addLighthouse, addTown } from "./lighthouse.js";
import { addCharacter } from "./characters.js";
import { addPip, addCompass } from "./props.js";
import { addHand } from "./undersea.js";
import type { ShotCtx } from "./types.js";

function nightExterior(c: ShotCtx, opts: { horizon?: number; id?: string; storm?: boolean } = {}): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 0, top: "#040918", mid: "#0a203a", bottom: "#123d5e" });
  addClouds(b, tracks, dur, { y: 220, drift: -60, seed: c.shot.id });
  addSea(b, tracks, dur, { horizon: opts.horizon ?? 680, top: "#0d2a43", bottom: "#04101d", storm: opts.storm });
}

export function shot03A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  nightExterior(c, { horizon: 650 });
  // Lighthouse wall and balcony on the right.
  b.addNode(poly("towerWall", [[0, 0], [470, 0], [430, H], [0, H]], "#0d1b2c", { z: -50 }));
  b.addNode(poly("towerShade", [[150, 0], [470, 0], [430, H], [220, H]], "#091524", { z: -49, opacity: 0.8 }));
  b.addNode(rect("wallWin", 150, 250, 150, 200, "#ffc96b", { z: -46, opacity: 0.9 }));
  b.addNode(rect("wallWinFrameT", 140, 240, 170, 12, "#2c2016", { z: -45 }));
  b.addNode(rect("wallWinFrameB", 140, 450, 170, 12, "#2c2016", { z: -45 }));
  b.addNode(line("wallWinV", [[225, 250], [225, 450]], "#2c2016", 8, { z: -45 }));
  // Balcony floor and railing.
  b.addNode(rect("balcony", -20, 880, W + 40, 230, "#0a1626", { z: -44 }));
  b.addNode(rect("balconyEdge", -20, 872, W + 40, 16, "#1c3048", { z: -43 }));
  b.addNode(rect("railTop", 430, 790, W - 400, 16, "#1a2d45", { z: -32 }));
  b.addNode(rect("railMid", 430, 832, W - 400, 8, "#15263b", { z: -32 }));
  for (let i = 0; i < 13; i++) b.addNode(rect(`railPost${i}`, 450 + i * 118, 786, 12, 94, "#16283e", { z: -31 }));
  // Warm doorway glow behind Mira.
  b.addNode(ell("doorGlow", 250, 600, 190, 280, WARM, { z: -47, opacity: 0.16, blendMode: "screen" }));
  light(b, "balconyLight", { x: 260, y: 480, color: WARM, intensity: 0.35, radius: 700, mode: "screen" });
  addRain(b, { rate: 380, opacity: 0.5, seed: "s3a" });
  addMist(b, tracks, dur, { y: 700, opacity: 0.2, drift: 80 });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 720, y: 900, dur, seed: 41, intensity: 0.55, flipX: true,
    actions: [{ action: "shrug", at: 1.2, duration: 1.0, intensity: 0.3 }],
  });
  // Pip circles the railing, weak and unstable.
  addPip(b, tracks, {
    x: 1320, y: 760, dur, scale: 0.95, at: 0.6, until: dur - 0.2, dim: 0.5,
    opacityKeys: [[0, 0], [0.5, 0], [0.9, 0.9], [1.7, 0.35], [2.1, 0.85], [3.2, 0.3], [3.7, 0.9], [5.4, 0.7], [6.6, 0.95], [dur, 0.9]],
    path: (t) => {
      const a = -0.4 + t * 0.9;
      return [1320 + Math.cos(a) * 210, 770 + Math.sin(a) * 70 - 20];
    },
  });
}

export function shot03B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  nightExterior(c, { horizon: 700 });
  // Soft bokeh lights behind.
  const bokeh: Array<[number, number, number, string, number]> = [[300, 260, 70, "#ffb347", 0.1], [1650, 320, 90, "#ffb347", 0.08], [1480, 180, 50, "#ffd166", 0.1], [420, 620, 60, "#7dd3fc", 0.06]];
  bokeh.forEach(([x, y, r, col, o], i) => b.addNode(ell(`bokeh${i}`, x, y, r, r, col, { z: -40, opacity: o, blendMode: "screen" })));
  b.addNode(ell("pipWarmWash", 960, 600, 760, 560, GOLD, { z: -30, opacity: 0.07, blendMode: "screen" }));
  // Mira soft in the background.
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 1280, y: 960, dur, seed: 43, intensity: 0.35 });
  // Her open palm (foreground).
  addHand(b, { id: "miraHand", x: 960, y: 880, scale: 1.35, sleeve: "#f2c23e", skin: "#e9b58d", z: 14 });
  light(b, "handGold", { x: 960, y: 720, color: GOLD, intensity: 0.5, radius: 620, mode: "screen" });
  // Pip hovers, lands, dims, then projects a small moving vision.
  addPip(b, tracks, {
    x: 960, y: 660, dur, scale: 1.45, at: 0.2, until: dur - 0.2, dim: 0.42,
    opacityKeys: [[0, 0.05], [0.4, 0.95], [3.6, 0.9], [4.4, 0.35], [5.6, 0.55], [7.2, 0.8], [9.6, 0.9], [dur, 0.9]],
    path: (t) => [960 + Math.sin(t * 0.65) * 46, 660 + Math.sin(t * 1.3) * 16 - 10],
  });
  // The tiny projected image: a star sinking under water.
  b.addNode(grp("vision", [
    ell("vision-glow", 0, 0, 110, 70, GOLD, { opacity: 0.12, blendMode: "screen" }),
    ell("vision-water", 0, 0, 96, 58, "#0e3a57", { opacity: 0.78, stroke: "#7dd3fc", strokeWidth: 3 }),
    line("vision-surface", [[-84, -26], [84, -26]], "#bae6fd", 2.5, { opacity: 0.6 }),
    grp("vision-star", [
      ell("vision-starGlow", 0, 0, 22, 22, GOLD, { opacity: 0.35, blendMode: "screen" }),
      ell("vision-starCore", 0, 0, 5, 5, "#fff3c4"),
      line("vision-starH", [[-12, 0], [12, 0]], "#ffe08a", 2),
      line("vision-starV", [[0, -12], [0, 12]], "#ffe08a", 2),
    ], { transform: { x: 0, y: -8 } }),
  ], { z: 16, transform: { x: 1180, y: 340 }, opacity: 0 }));
  tracks.push(scalarTrack("vision.opacity", [{ t: 0, v: 0 }, { t: 4.0, v: 0 }, { t: 4.6, v: 0.9 }, { t: 8.6, v: 0.9 }, { t: 9.2, v: 0 }] as never) as unknown as Track);
  tracks.push(scalarTrack("vision-star.y", [{ t: 0, v: -18 }, { t: 4.4, v: -18 }, { t: 5.6, v: 4 }, { t: 7.2, v: 14 }, { t: 8.8, v: 22 }] as never) as unknown as Track);
  tracks.push(scalarTrack("vision-star.opacity", [{ t: 0, v: 0 }, { t: 4.6, v: 1 }, { t: 6.0, v: 0.4 }, { t: 7.4, v: 0.1 }, { t: 8.8, v: 0 }] as never) as unknown as Track);
}

export function shot03C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  nightExterior(c, { horizon: 620 });
  // Cliff landmass on the left and a path sloping toward the shore on the right.
  b.addNode(poly("land", [[0, 420], [360, 440], [720, 600], [1120, 720], [1200, 1100], [0, 1100]], "#0a1526", { z: -50 }));
  b.addNode(poly("landHi", [[0, 420], [360, 440], [720, 600], [640, 640], [300, 520], [0, 500]], "#13253a", { z: -49, opacity: 0.9 }));
  b.addNode(poly("path", [[520, 640], [700, 630], [1080, 770], [1000, 830], [640, 720]], "#1e3146", { z: -47, opacity: 0.85 }));
  // Lighthouse far left on the cliff.
  addLighthouse(b, tracks, { x: 320, baseY: 500, scale: 0.56, beam: true, dur, beamAngle0: -0.2, showBase: false });
  // Door at the lighthouse base; opens then the wind shuts it.
  b.addNode(grp("doorway", [
    rect("doorway-light", 286, 470, 66, 46, "#ffc96b", { opacity: 0.95 }),
    rect("doorway-figure", 306, 474, 24, 42, "#0b1626"),
  ], { z: -35, opacity: 0 }));
  tracks.push(scalarTrack("doorway.opacity", [{ t: 0, v: 0 }, { t: 3.6, v: 0 }, { t: 4.0, v: 1 }, { t: 4.9, v: 1 }, { t: 5.05, v: 0 }, { t: dur, v: 0 }] as never) as unknown as Track);
  // Town lights far along the shore.
  addTown(b, { x0: 1180, x1: 1820, baseY: 800, count: 12, seed: 45, scale: 0.34, litRatio: 0.3, z: -58 });
  b.addNode(poly("shoreRock", [[1120, 830], [1500, 790], [W, 810], [W, H], [1000, H]], "#081120", { z: -55 }));
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 720, y: 760, dur, seed: 47, intensity: 0.45, flipX: true,
    actions: [{ action: "point", at: 0.8, duration: 1.1, direction: 1, intensity: 0.6 }],
  });
  addRain(b, { rate: 320, opacity: 0.45, seed: "s3c" });
  addMist(b, tracks, dur, { y: 690, opacity: 0.24, drift: 70 });
  // Pip flies toward the shore and crosses the lens at the end.
  addPip(b, tracks, {
    x: 900, y: 650, dur, scale: 1.05, at: 0.1, until: dur + 0.4,
    path: (t) => [900 + t * 78 + Math.sin(t * 2.2) * 24, 640 - t * 9 + Math.sin(t * 2.6) * 22],
    opacityKeys: [[0, 0], [0.15, 0.9], [6.6, 0.9], [7.3, 1], [dur, 1]],
  });
}

export function shot04A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 0, top: "#040918", mid: "#0a203a", bottom: "#123d5e" });
  addClouds(b, tracks, dur, { y: 180, drift: -50, seed: "s4a" });
  addSea(b, tracks, dur, { horizon: 640, top: "#0d2a43", bottom: "#04101d" });
  // High-angle cliff with zig-zag stone steps descending to the water.
  b.addNode(poly("cliffFace", [[0, 0], [420, 0], [980, 540], [1320, 760], [1400, H], [0, H]], "#0a1526", { z: -50 }));
  b.addNode(poly("cliffFace2", [[560, 0], [1240, 0], [1500, 330], [1640, 620], [1560, 780], [1280, 540], [880, 250]], "#0d1a2c", { z: -51 }));
  const stepPts: Array<[number, number, number]> = [[760, 660, 160], [700, 720, 140], [830, 780, 150], [770, 840, 130], [900, 900, 120]];
  stepPts.forEach(([x, y, w], i) => {
    b.addNode(poly(`step${i}`, [[x - w / 2, y], [x + w / 2, y - 8], [x + w / 2 + 14, y + 22], [x - w / 2 + 6, y + 30]], "#263c54", { z: -44 + i * 0.1 }));
    b.addNode(poly(`stepEdge${i}`, [[x - w / 2, y], [x + w / 2, y - 8], [x + w / 2, y + 2], [x - w / 2, y + 9]], "#3c5a76", { z: -43.8 + i * 0.1, opacity: 0.8 }));
  });
  // Rocks and foam at the shore.
  b.addNode(poly("rockA", [[1300, 880], [1420, 820], [1560, 870], [1620, 960], [1360, 1000]], "#0b1727", { z: -42 }));
  b.addNode(poly("rockB", [[1040, 940], [1140, 900], [1230, 950], [1260, 1040], [1060, 1060]], "#0b1727", { z: -42 }));
  b.addNode(ell("foamA", 1480, 960, 170, 26, "#bfe3f5", { z: -41, opacity: 0.32 }));
  b.addNode(ell("foamB", 1180, 1000, 140, 22, "#bfe3f5", { z: -41, opacity: 0.26 }));
  addRain(b, { rate: 300, opacity: 0.42, seed: "s4a" });
  addMist(b, tracks, dur, { y: 800, opacity: 0.24, drift: 40 });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 840, y: 700, dur, seed: 51, intensity: 0.65,
    actions: [{ action: "nod", at: 1.0, duration: 0.8, intensity: 0.5 }, { action: "nod", at: 4.6, duration: 0.8, intensity: 0.5 }],
  });
  // Pip lights the next step ahead of her.
  addPip(b, tracks, {
    x: 980, y: 740, dur, scale: 0.9, at: 0.3, until: dur - 0.2,
    path: (t) => {
      const steps = [[900, 700], [1020, 800], [930, 880], [1100, 950], [1020, 1020]];
      const k = Math.min(steps.length - 1, Math.floor((t / dur) * steps.length));
      const st = steps[k] ?? steps[0]!;
      return [st[0]! + Math.sin(t * 3) * 14, st[1]! + Math.sin(t * 4) * 10 - 20];
    },
  });
  light(b, "stepGold", { x: 1000, y: 880, color: GOLD, intensity: 0.35, radius: 420, mode: "screen" });
}

export function shot04B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 0, top: "#05101f", mid: "#0b2238", bottom: "#123d5e" });
  addSea(b, tracks, dur, { horizon: 840, top: "#0e2c46", bottom: "#051422", calm: true });
  addMist(b, tracks, dur, { y: 830, opacity: 0.24, drift: 60 });
  // Rock walls framing the low-tide pool.
  b.addNode(poly("rockL", [[0, 0], [430, 0], [520, 250], [490, 520], [600, 760], [460, H], [0, H]], "#0a1524", { z: -50 }));
  b.addNode(poly("rockL2", [[240, 60], [430, 0], [520, 250], [470, 520], [560, 700], [380, 760], [300, 400]], "#122236", { z: -49, opacity: 0.9 }));
  b.addNode(poly("rockR", [[W, 0], [1560, 0], [1460, 250], [1500, 600], [1400, 820], [1520, H], [W, H]], "#0a1524", { z: -50 }));
  b.addNode(poly("rockR2", [[1700, 60], [1560, 0], [1460, 250], [1500, 600], [1420, 800], [1660, 720], [1760, 380]], "#122236", { z: -49, opacity: 0.9 }));
  // The circular stone door exposed between the rocks.
  b.addNode(ell("doorOuter", 1160, 640, 196, 196, "#16283c", { z: -40, stroke: "#3a5874", strokeWidth: 14 }));
  b.addNode(ell("doorMid", 1160, 640, 164, 164, "#1a2f47", { z: -39, stroke: "#2d4a66", strokeWidth: 6 }));
  b.addNode(ell("doorInner", 1160, 640, 108, 108, "#14273d", { z: -38, stroke: "#3a5874", strokeWidth: 4 }));
  // Radiating runes (stone grooves) around the door.
  const grooveIds: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.addNode(line(`groove${i}`, [[1160 + Math.cos(a) * 46, 640 + Math.sin(a) * 46], [1160 + Math.cos(a) * 164, 640 + Math.sin(a) * 164]], BLUE, 4, { z: -37, opacity: 0 }));
    grooveIds.push(`groove${i}`);
  }
  // Star indentation.
  b.addNode(poly("indent", [[1160, 578], [1180, 620], [1222, 640], [1180, 660], [1160, 702], [1140, 660], [1098, 640], [1140, 620]], "#0d1c2d", { z: -36, stroke: BLUE, strokeWidth: 4 }));
  tracks.push(scalarTrack("indent.opacity", [{ t: 0, v: 0.45 }, { t: 4.8, v: 0.5 }, { t: 5.5, v: 1 }, { t: dur, v: 0.9 }] as never) as unknown as Track);
  grooveIds.forEach((gid, i) => {
    const at = 4.7 + i * 0.08;
    tracks.push(scalarTrack(`${gid}.opacity`, [{ t: 0, v: 0 }, { t: at, v: 0 }, { t: at + 0.35, v: 0.9 }, { t: dur, v: 0.72 }] as never) as unknown as Track);
  });
  tracks.push(scalarTrack("doorOuter.opacity", [{ t: 0, v: 0.12 }, { t: 4.6, v: 0.12 }, { t: 5.6, v: 0.5 }, { t: dur, v: 0.42 }] as never, { target: "doorOuter.opacity" } as never) as unknown as Track);
  b.addNode(ell("doorGlow", 1160, 640, 250, 250, BLUE, { z: -41, opacity: 0.08, blendMode: "screen" }));
  tracks.push(scalarTrack("doorGlow.opacity", [{ t: 0, v: 0.06 }, { t: 4.6, v: 0.08 }, { t: 5.8, v: 0.3 }, { t: dur, v: 0.24 }] as never) as unknown as Track);
  light(b, "doorBlue", { x: 1160, y: 640, color: BLUE, intensity: 0.34, radius: 620, mode: "screen" });
  // Mira approaches, compass in hand.
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 720, y: 910, dur, seed: 53, intensity: 0.55,
    actions: [{ action: "point", at: 2.4, duration: 1.4, direction: 1, intensity: 0.7 }],
  });
  addCompass(b, tracks, {
    x: 950, y: 720, scale: 0.55, id: "compass", glow: 0.2, z: 15,
    needleKeys: [[0, 0.2], [1.6, 1.45], [dur, 1.45]],
    glowKeys: [[0, 0.14], [4.6, 0.16], [5.6, 0.48], [dur, 0.4]],
  });
  tracks.push(scalarTrack("compass.x", [{ t: 0, v: 910 }, { t: 3.2, v: 920 }, { t: 4.6, v: 1120 }, { t: dur, v: 1120 }] as never) as unknown as Track);
  tracks.push(scalarTrack("compass.y", [{ t: 0, v: 740 }, { t: 4.6, v: 684 }, { t: dur, v: 684 }] as never) as unknown as Track);
  addPip(b, tracks, { x: 1040, y: 540, dur, scale: 0.85, at: 1.2, until: dur - 0.3, path: (t) => [1040 + Math.sin(t * 1.2) * 36, 540 + Math.sin(t * 1.7) * 16] });
}

export function shot04C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  // Dark tunnel seen as the circular door opens.
  b.addNode(grad("tunnel", 0, 0, W, H, [[0, "#020812"], [0.6, "#041424"], [1, "#030b14"]], { z: -60 }));
  // Door halves (stone slabs with a circular inner edge feel).
  b.addNode(grp("doorL", [
    rect("doorL-slab", 380, 60, 580, 960, "#1a2c40", { stroke: "#3b5874", strokeWidth: 10 }),
    rect("doorL-inner", 640, 200, 320, 680, "#16273a", { opacity: 0.85 }),
    line("doorL-rune1", [[700, 360], [860, 360]], BLUE, 4, { opacity: 0.5 }),
    line("doorL-rune2", [[700, 560], [860, 560]], BLUE, 4, { opacity: 0.5 }),
    line("doorL-rune3", [[700, 760], [860, 760]], BLUE, 4, { opacity: 0.5 }),
  ], { z: -30, transform: { x: 0, y: 0 } }));
  b.addNode(grp("doorR", [
    rect("doorR-slab", 960, 60, 580, 960, "#1a2c40", { stroke: "#3b5874", strokeWidth: 10 }),
    rect("doorR-inner", 960, 200, 320, 680, "#16273a", { opacity: 0.85 }),
    line("doorR-rune1", [[1060, 360], [1220, 360]], BLUE, 4, { opacity: 0.5 }),
    line("doorR-rune2", [[1060, 560], [1220, 560]], BLUE, 4, { opacity: 0.5 }),
    line("doorR-rune3", [[1060, 760], [1220, 760]], BLUE, 4, { opacity: 0.5 }),
  ], { z: -30, transform: { x: 0, y: 0 } }));
  tracks.push(scalarTrack("doorL.x", [{ t: 0, v: 0 }, { t: 1.8, v: -10 }, { t: 2.3, v: -70 }, { t: 3.6, v: -330 }, { t: dur, v: -360 }] as never) as unknown as Track);
  tracks.push(scalarTrack("doorR.x", [{ t: 0, v: 0 }, { t: 1.8, v: 10 }, { t: 2.3, v: 70 }, { t: 3.6, v: 330 }, { t: dur, v: 360 }] as never) as unknown as Track);
  // Flooded tunnel behind the gap.
  b.addNode(ell("tunnelGlow", 960, 600, 260, 420, "#0e3a57", { z: -45, opacity: 0.55 }));
  addBubbles(b, { rate: 16, opacity: 0.35, seed: "s4c" });
  // Mira close, hand with compass raised.
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 760, y: 1050, dur, seed: 55, intensity: 0.5,
    actions: [{ action: "point", at: 1.4, duration: 1.5, direction: 1, intensity: 0.7 }],
  });
  addCompass(b, tracks, { x: 880, y: 800, scale: 0.6, id: "compass", glow: 0.26, z: 15, needleKeys: [[0, 1.4], [2.2, 1.4], [3.0, Math.PI], [dur, Math.PI]] });
  // Pip slips inside the tunnel and nearly goes out.
  addPip(b, tracks, {
    x: 1000, y: 600, dur, scale: 1.0, at: 0.4, until: dur,
    dim: 0.25,
    opacityKeys: [[0, 0], [0.3, 0], [0.7, 0.95], [2.0, 0.9], [2.6, 0.55], [3.1, 0.25], [4.0, 0.32], [5.2, 0.6], [7.4, 0.78], [dur, 0.6]],
    path: (t) => [1000 + t * 12, 600 + t * 26],
  });
  light(b, "tunnelBlue", { x: 1000, y: 640, color: BLUE, intensity: 0.28, radius: 700, mode: "screen" });
  // Frame sinks underwater at the end.
  b.addNode(grad("submerge", 0, 0, W, H, [[0, "#0a3a57"], [1, "#031a2e"]], { z: 40, opacity: 0 }));
  tracks.push(scalarTrack("submerge.opacity", [{ t: 0, v: 0 }, { t: 6.2, v: 0 }, { t: 7.3, v: 0.72 }, { t: dur, v: 0.9 }] as never) as unknown as Track);
  // Darken edges as the doors open.
  tracks.push(discreteTrack("doorsOpen.flag", [{ t: 0, v: false }, { t: 2.0, v: true }] as never) as unknown as Track);
  void addTown; void WARM; void poly;
}
