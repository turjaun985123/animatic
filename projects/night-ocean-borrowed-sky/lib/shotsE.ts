// Scenes 09-12: The Storm / A Thousand Little Lights / What the Light Was For / The New Lighthouse.
import type { Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, grad, grp, light, particles } from "./core.js";
import { addSky, addClouds, addSea, addMist, addRain, addDust, GOLD, WARM, BLUE } from "./env.js";
import { addLighthouse, addTown, addLanternRow, addCliff } from "./lighthouse.js";
import { addCharacter } from "./characters.js";
import { addPip, addCompass, addLantern, addKey } from "./props.js";
import { addBoat, addHand } from "./undersea.js";
import type { ShotCtx } from "./types.js";

function stormSky(c: ShotCtx, opts: { seed?: string; drift?: number; stars?: number } = {}): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: opts.stars ?? 0, top: "#02060f", mid: "#081625", bottom: "#12293c", seed: `${c.shot.id}-stars` });
  addClouds(b, tracks, dur, { y: 210, drift: opts.drift ?? -140, seed: opts.seed ?? `s-${c.shot.id}`, opacity: 0.6, color: "#1f3044", count: 9 });
}

function lightning(c: ShotCtx, at: number, x = 520, id = "bolt"): void {
  const { b, tracks } = c;
  const pts: Array<[number, number]> = [[x, 0], [x + 40, 130], [x - 26, 190], [x + 30, 320], [x - 40, 400], [x + 10, 540]];
  b.addNode(grp(id, [
    ell(`${id}-flash`, x, 230, 520, 520, "#cfe6ff", { opacity: 0.22, blendMode: "screen" }),
    line(`${id}-core`, pts, "#eaf6ff", 7, { opacity: 0.95 }),
    line(`${id}-core2`, pts.map(([px, py]) => [px + 8, py + 4] as [number, number]), "#ffffff", 3, { opacity: 0.8 }),
  ], { z: 5, opacity: 0 }));
  tracks.push(scalarTrack(`${id}.opacity`, [
    { t: 0, v: 0 }, { t: Math.max(0, at - 0.06), v: 0 }, { t: at, v: 1 }, { t: at + 0.08, v: 0.25 },
    { t: at + 0.16, v: 0.9 }, { t: at + 0.42, v: 0 }, { t: c.dur, v: 0 },
  ] as never) as unknown as Track);
}

/** Row of unlit lantern posts (static, dark). */
function darkLanterns(b: any, opts: { id?: string; x0: number; x1: number; y: number; count?: number; seed?: string | number; scale?: number }): void {
  const r = rng(opts.seed ?? opts.id ?? "dark");
  const n = opts.count ?? 10, s = opts.scale ?? 0.85;
  const kids: any[] = [];
  for (let i = 0; i < n; i++) {
    const x = opts.x0 + (opts.x1 - opts.x0) * (i / Math.max(1, n - 1)) + (r() - 0.5) * 18;
    const y = opts.y + (r() - 0.5) * 16 + Math.sin(i * 1.7) * 10;
    kids.push(line(`dl${i}-post`, [[x, y], [x, y + 90 * s]], "#0d1b2a", 7 * s, { opacity: 0.9 }));
    kids.push(ell(`dl${i}-cap`, x, y - 22 * s, 10 * s, 8 * s, "#16263a"));
    kids.push(rect(`dl${i}-glass`, x - 9 * s, y - 16 * s, 18 * s, 26 * s, "#0b1826", { stroke: "#22364c", strokeWidth: 3 }));
  }
  b.addNode(grp(opts.id ?? "darkLanterns", kids, { z: -48 }));
}

export function shot09A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  stormSky(c, { seed: "s9a" });
  addSea(b, tracks, dur, { horizon: 640, storm: true, top: "#10293e", bottom: "#030b14" });
  addRain(b, { rate: 560, opacity: 0.55, seed: "s9a-rain" });
  addMist(b, tracks, dur, { y: 640, opacity: 0.22, drift: 140, color: "#8fa8bc" });
  // Greyhaven cliff and town on the left; the harbor opens to the right.
  b.addNode(poly("cliffmass", [[0, 760], [240, 716], [470, 730], [640, 764], [720, 812], [660, H], [0, H]], "#081120", { z: -58 }));
  addTown(b, { x0: 110, x1: 620, baseY: 786, count: 16, seed: 91, scale: 0.5, litRatio: 0.1, z: -56 });
  addLighthouse(b, tracks, { x: 540, baseY: 742, scale: 0.76, beam: false, dur, lightOn: false });
  // The blue beam flickers once and dies.
  b.addNode(grp("deadBeam", [
    poly("deadBeam-r", [[0, -12], [1500, -250], [1500, 250], [0, 12]], BLUE, { opacity: 0.24, blendMode: "screen" }),
    poly("deadBeam-ri", [[0, -5], [1050, -96], [1050, 96], [0, 5]], "#dff4ff", { opacity: 0.14, blendMode: "screen" }),
    poly("deadBeam-l", [[0, -12], [-1200, -210], [-1200, 210], [0, 12]], BLUE, { opacity: 0.15, blendMode: "screen" }),
  ], { z: -42, transform: { x: 540, y: 742 - 530 * 0.76, rot: -0.5 }, opacity: 1 }));
  tracks.push(scalarTrack("deadBeam.rot", [{ t: 0, v: -0.5 }, { t: 1.2, v: -0.2 }, { t: 3.2, v: 0.5 }, { t: dur, v: 0.5 }] as never) as unknown as Track);
  tracks.push(scalarTrack("deadBeam.opacity", [
    { t: 0, v: 0.95 }, { t: 0.5, v: 0.55 }, { t: 0.62, v: 0.9 }, { t: 1.4, v: 0.6 },
    { t: 1.62, v: 0.85 }, { t: 2.1, v: 0.35 }, { t: 2.42, v: 0.55 }, { t: 2.7, v: 0 }, { t: dur, v: 0 },
  ] as never) as unknown as Track);
  // Boats straining against their ropes in the rising swell.
  addBoat(b, { id: "boat1", x: 1180, y: 820, scale: 0.75, tilt: -0.08 });
  addBoat(b, { id: "boat2", x: 1520, y: 880, scale: 0.92, tilt: 0.1 });
  addBoat(b, { id: "boat3", x: 1780, y: 800, scale: 0.6, tilt: -0.05 });
  tracks.push(scalarTrack("boat1.rot", [{ t: 0, v: -0.05 }, { t: 1.6, v: 0.16 }, { t: 3.2, v: -0.2 }, { t: 4.8, v: 0.22 }, { t: 6.4, v: -0.18 }, { t: dur, v: 0.14 }] as never) as unknown as Track);
  tracks.push(scalarTrack("boat2.rot", [{ t: 0, v: 0.08 }, { t: 1.2, v: -0.18 }, { t: 2.8, v: 0.2 }, { t: 4.4, v: -0.22 }, { t: 6.0, v: 0.18 }, { t: dur, v: -0.12 }] as never) as unknown as Track);
  tracks.push(scalarTrack("boat1.y", [{ t: 0, v: 840 }, { t: 2.0, v: 800 }, { t: 4.0, v: 858 }, { t: 6.2, v: 790 }, { t: dur, v: 836 }] as never) as unknown as Track);
  tracks.push(scalarTrack("boat2.y", [{ t: 0, v: 900 }, { t: 1.8, v: 862 }, { t: 3.8, v: 918 }, { t: 6.0, v: 852 }, { t: dur, v: 896 }] as never) as unknown as Track);
  // Foreground swell rising over the harbor edge.
  const wave: Array<[number, number]> = [[-120, H + 120]];
  for (let x = -120; x <= W + 120; x += 48) wave.push([x, 980 + Math.sin(x / 190) * 44 + Math.sin(x / 83) * 18]);
  wave.push([W + 120, H + 120]);
  b.addNode(grp("fgSwell", [
    poly("fgSwell-poly", wave, "#07182a", { opacity: 0.96 }),
    line("fgSwell-foam", wave.slice(1, -1).map(([x, y]) => [x, y - 8] as [number, number]), "#c9ecff", 4, { opacity: 0.35 }),
  ], { z: 30, transform: { x: 0, y: 0 } }));
  tracks.push(scalarTrack("fgSwell.y", [{ t: 0, v: 120 }, { t: 1.4, v: 40 }, { t: 2.8, v: 96 }, { t: 4.2, v: 10 }, { t: 5.6, v: 80 }, { t: dur, v: 26 }] as never) as unknown as Track);
  lightning(c, 1.4, 420, "boltA");
  lightning(c, 5.4, 1320, "boltB");
  light(b, "stormCold", { x: 960, y: 420, color: "#9fc4e0", intensity: 0.26, radius: 1300, mode: "screen" });
}

export function shot09B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  stormSky(c, { seed: "s9b", drift: -110 });
  addSea(b, tracks, dur, { horizon: 760, storm: true, top: "#0f2638", bottom: "#030a13" });
  addRain(b, { rate: 500, opacity: 0.5, seed: "s9b-rain" });
  // Dark lighthouse on the cliff, its lantern room dead.
  b.addNode(poly("cliffL", [[0, 840], [180, 800], [430, 812], [560, 860], [600, H], [0, H]], "#070f1c", { z: -56 }));
  addLighthouse(b, tracks, { x: 360, baseY: 820, scale: 1.08, beam: false, dur, lightOn: false });
  // Cold dead lantern room tint.
  b.addNode(ell("deadLantern", 360, 820 - 530 * 1.08, 74, 60, "#0d1826", { z: -38, opacity: 0.55 }));
  // Dark town along the shore. No windows are lit.
  addTown(b, { x0: 640, x1: 1880, baseY: 870, count: 26, seed: 93, scale: 0.72, litRatio: 0, z: -55 });
  // Unlit lantern posts in the town square.
  darkLanterns(b, { id: "darkLanterns", x0: 720, x1: 1820, y: 790, count: 12, seed: 931, scale: 0.9 });
  // People look up, afraid: small dark figures with upturned heads.
  const r = rng("s9b-people");
  for (let i = 0; i < 9; i++) {
    const x = 720 + r() * 1080, s = 0.7 + r() * 0.3;
    b.addNode(grp(`person${i}`, [
      ell(`person${i}-head`, 0, -76 * s, 13 * s, 15 * s, "#0a1420"),
      poly(`person${i}-body`, [[-16 * s, 0], [-12 * s, -64 * s], [12 * s, -64 * s], [16 * s, 0]], "#09131f"),
    ], { z: -50, transform: { x, y: 880, rot: -0.08 } }));
  }
  // Mira and Elias appear on the cliff path in the distance.
  b.addNode(grp("distantMira", [
    poly("dm-coat", [[-7, 0], [-6, -24], [6, -24], [7, 0]], "#e2b13c"),
    rect("dm-scarf", -6, -26, 12, 4, "#c81e1e"),
    ell("dm-head", 0, -31, 6, 6.5, "#e9b58d"),
  ], { z: -49, transform: { x: 620, y: 922 } }));
  b.addNode(grp("distantElias", [
    poly("de-coat", [[-9, 0], [-7, -38], [7, -38], [9, 0]], "#22385c"),
    ell("de-head", 0, -45, 7, 7.5, "#d8a67f"),
    poly("de-beard", [[-5, -42], [5, -42], [0, -32]], "#cfd8e3"),
  ], { z: -49, transform: { x: 690, y: 918 } }));
  tracks.push(scalarTrack("distantMira.x", [{ t: 0, v: 560 }, { t: dur, v: 624 }] as never) as unknown as Track);
  tracks.push(scalarTrack("distantElias.x", [{ t: 0, v: 632 }, { t: dur, v: 694 }] as never) as unknown as Track);
  addMist(b, tracks, dur, { y: 840, opacity: 0.26, drift: 80, color: "#8fa8bc" });
  lightning(c, 2.2, 1400, "boltC");
  light(b, "coldTown", { x: 1200, y: 560, color: "#7f9cb8", intensity: 0.18, radius: 1200, mode: "screen" });
}

export function shot09C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  stormSky(c, { seed: "s9c", drift: -90, stars: 26 });
  addSea(b, tracks, dur, { horizon: 820, storm: true, top: "#0f2638", bottom: "#030a13" });
  addRain(b, { rate: 420, opacity: 0.42, seed: "s9c-rain" });
  // Distant dark town and its unlit lanterns, out of focus.
  addTown(b, { x0: 980, x1: 1820, baseY: 850, count: 16, seed: 99, scale: 0.56, litRatio: 0.04, z: -56 });
  darkLanterns(b, { id: "darkLanterns", x0: 1000, x1: 1780, y: 770, count: 10, seed: 991, scale: 0.8 });
  // A returning star catching the storm clouds above the town.
  b.addNode(grp("retStar", [
    ell("retStar-glow", 0, 0, 46, 46, GOLD, { opacity: 0.3, blendMode: "screen" }),
    ell("retStar-core", 0, 0, 6, 6, "#fff6d8"),
    line("retStar-h", [[-22, 0], [22, 0]], "#fff2c4", 2, { opacity: 0.6 }),
    line("retStar-v", [[0, -22], [0, 22]], "#fff2c4", 2, { opacity: 0.6 }),
  ], { z: -40, transform: { x: 1440, y: 250 }, opacity: 0 }));
  tracks.push(scalarTrack("retStar.opacity", [{ t: 0, v: 0 }, { t: 1.2, v: 0 }, { t: 2.0, v: 0.95 }, { t: dur, v: 0.9 }] as never) as unknown as Track);
  tracks.push(scalarTrack("retStar.y", [{ t: 0, v: 190 }, { t: 2.0, v: 250 }, { t: dur, v: 270 }] as never) as unknown as Track);
  // Mira close, lit warm on the right side by the compass.
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 760, y: 1030, dur, seed: 101, intensity: 0.45,
    actions: [{ action: "point", at: 3.2, duration: 1.4, direction: 1, intensity: 0.55 }],
  });
  addCompass(b, tracks, {
    x: 1000, y: 790, scale: 0.62, id: "compass", glow: 0.2, z: 16,
    needleKeys: [[0, 0.4], [1.8, 0.2], [dur, 0.2]],
    glowKeys: [[0, 0.12], [1.8, 0.18], [2.6, 0.56], [dur, 0.5]],
  });
  // Her hand lifts the compass toward the town.
  addHand(b, { id: "miraHand", x: 980, y: 930, scale: 0.8, rot: -0.14, sleeve: "#f2c23e", skin: "#e9b58d", z: 15 });
  tracks.push(scalarTrack("miraHand.y", [{ t: 0, v: 940 }, { t: 2.2, v: 930 }, { t: 3.6, v: 830 }, { t: dur, v: 812 }] as never) as unknown as Track);
  tracks.push(scalarTrack("compass.y", [{ t: 0, v: 800 }, { t: 2.2, v: 790 }, { t: 3.6, v: 712 }, { t: dur, v: 694 }] as never) as unknown as Track);
  tracks.push(scalarTrack("compass.x", [{ t: 0, v: 1000 }, { t: 3.6, v: 1050 }, { t: dur, v: 1054 }] as never) as unknown as Track);
  addPip(b, tracks, {
    x: 1120, y: 640, dur, scale: 0.9, at: 0.2, until: dur - 0.2, dim: 0.45, lightIntensity: 0.3,
    path: (t) => [1120 + Math.sin(t * 0.9) * 30, 640 + Math.sin(t * 1.4) * 14 - t * 4],
  });
  light(b, "ideaWarm", { x: 1010, y: 720, color: GOLD, intensity: 0.42, radius: 620, mode: "screen" });
  light(b, "ideaCold", { x: 500, y: 420, color: "#7f9cb8", intensity: 0.2, radius: 900, mode: "screen" });
}

export function shot10A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  stormSky(c, { seed: "s10a", drift: -80 });
  addSea(b, tracks, dur, { horizon: 760, storm: true, top: "#0f2638", bottom: "#030a13" });
  addRain(b, { rate: 300, opacity: 0.34, seed: "s10a-rain" });
  addTown(b, { x0: 120, x1: 1780, baseY: 800, count: 24, seed: 103, scale: 0.6, litRatio: 0.05, z: -56 });
  darkLanterns(b, { id: "darkLanterns", x0: 180, x1: 1720, y: 700, count: 12, seed: 1031, scale: 0.85 });
  // The elderly fisher, close.
  addCharacter(b, tracks, {
    id: "fisher", kind: "fisher", x: 880, y: 1050, dur, seed: 105, intensity: 0.42,
    actions: [{ action: "shrug", at: 4.5, duration: 0.9, intensity: 0.25 }],
  });
  // A storm lantern; the gust nearly puts it out.
  addLantern(b, tracks, { id: "fisherLantern", x: 1060, y: 810, scale: 1.6, litAt: 1.2, dur, dipAt: 4.6, glow: 1.05, z: 16 });
  // The fisher's hand comes across to shield the flame.
  addHand(b, { id: "shieldHand", x: 1500, y: 930, scale: 0.9, rot: 0.12, sleeve: "#5a4632", skin: "#c9956d", z: 18, flip: true });
  tracks.push(scalarTrack("shieldHand.x", [{ t: 0, v: 1540 }, { t: 4.2, v: 1500 }, { t: 4.9, v: 1110 }, { t: dur, v: 1100 }] as never) as unknown as Track);
  tracks.push(scalarTrack("shieldHand.y", [{ t: 0, v: 960 }, { t: 4.9, v: 880 }, { t: dur, v: 870 }] as never) as unknown as Track);
  // Warm glow rises on the fisher's face after the lantern catches.
  b.addNode(ell("faceWarm", 880, 720, 240, 260, WARM, { z: 10, opacity: 0, blendMode: "screen", }));
  tracks.push(scalarTrack("faceWarm.opacity", [{ t: 0, v: 0 }, { t: 1.1, v: 0 }, { t: 1.8, v: 0.22 }, { t: 4.4, v: 0.26 }, { t: 4.9, v: 0.12 }, { t: 5.7, v: 0.24 }, { t: dur, v: 0.22 }] as never) as unknown as Track);
  light(b, "fisherWarm", { x: 1040, y: 760, color: WARM, intensity: 0.46, radius: 680, mode: "screen" });
  light(b, "fisherCold", { x: 400, y: 400, color: "#7f9cb8", intensity: 0.2, radius: 900, mode: "screen" });
}

export function shot10B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  stormSky(c, { seed: "s10b", drift: -70, stars: 30 });
  addSea(b, tracks, dur, { horizon: 760, storm: true, top: "#0f2638", bottom: "#030a13" });
  addRain(b, { rate: 260, opacity: 0.3, seed: "s10b-rain" });
  // Street of Greyhaven, wide enough for a lateral track.
  b.addNode(rect("street", -120, 880, W + 240, 220, "#0a1420", { z: -54 }));
  b.addNode(line("streetEdge", [[-120, 880], [W + 120, 880]], "#1c3348", 5, { z: -53, opacity: 0.8 }));
  addTown(b, { x0: -80, x1: 2000, baseY: 900, count: 18, seed: 107, scale: 1.0, litRatio: 0.12, z: -55 });
  // Lantern posts light one by one on the beat.
  const beatTimes = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0];
  addLanternRow(b, tracks, { id: "chainLanterns", x0: 180, x1: 1820, y: 690, count: 11, seed: 1071, litKeyTimes: beatTimes, scale: 1.0, flicker: true, dur });
  // A child lights a candle.
  addCharacter(b, tracks, { id: "child", kind: "child", x: 330, y: 930, dur, seed: 109, intensity: 0.42 });
  addLantern(b, tracks, { id: "candle", x: 420, y: 840, scale: 0.62, litAt: 1.0, dur, glow: 0.8, z: 16 });
  // A shopkeeper opens a lantern.
  addCharacter(b, tracks, { id: "shopkeeper", kind: "shopkeeper", x: 730, y: 940, dur, seed: 111, intensity: 0.4, flipX: true, actions: [{ action: "point", at: 2.6, duration: 1.0, direction: 1, intensity: 0.5 }] });
  addLantern(b, tracks, { id: "shopLantern", x: 640, y: 800, scale: 1.05, litAt: 3.0, dur, glow: 0.9, z: 16 });
  // Fishers raise deck lights on the boats.
  addBoat(b, { id: "boat1", x: 1300, y: 810, scale: 0.8, tilt: -0.04 });
  addBoat(b, { id: "boat2", x: 1680, y: 840, scale: 0.7, tilt: 0.05 });
  addCharacter(b, tracks, { id: "fisher", kind: "fisher", x: 1140, y: 950, dur, seed: 113, intensity: 0.4 });
  addLantern(b, tracks, { id: "deck1", x: 1336, y: 760, scale: 0.7, litAt: 5.0, dur, glow: 0.9, z: -20 });
  addLantern(b, tracks, { id: "deck2", x: 1708, y: 792, scale: 0.62, litAt: 7.0, dur, glow: 0.85, z: -20 });
  // Neighbors pass flames.
  addCharacter(b, tracks, { id: "neighbor1", kind: "neighbor", x: 1560, y: 940, dur, seed: 115, intensity: 0.4, flipX: true });
  addCharacter(b, tracks, { id: "neighbor2", kind: "neighbor", x: 1840, y: 930, dur, seed: 117, intensity: 0.4, flipX: true });
  addLantern(b, tracks, { id: "pass1", x: 1640, y: 820, scale: 0.7, litAt: 9.0, dur, glow: 0.8, z: 16 });
  addLantern(b, tracks, { id: "pass2", x: 1900, y: 810, scale: 0.7, litAt: 11.0, dur, glow: 0.8, z: 16 });
  // Warm wash grows across the street.
  b.addNode(ell("streetWarm", 960, 760, 1200, 420, WARM, { z: -40, opacity: 0, blendMode: "screen" }));
  tracks.push(scalarTrack("streetWarm.opacity", [{ t: 0, v: 0.02 }, { t: 2.0, v: 0.07 }, { t: 5.0, v: 0.15 }, { t: 8.0, v: 0.24 }, { t: dur, v: 0.32 }] as never) as unknown as Track);
  light(b, "chainWarm", { x: 960, y: 720, color: WARM, intensity: 0.32, radius: 1100, mode: "screen" });
  light(b, "chainCold", { x: 300, y: 380, color: "#7f9cb8", intensity: 0.16, radius: 900, mode: "screen" });
}

export function shot10C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 150, top: "#041024", mid: "#0a2038", bottom: "#1c3a4e", seed: "s10c-stars" });
  // The storm clouds thin and part.
  addClouds(b, tracks, dur, { y: 210, drift: -60, seed: "s10c", opacity: 0.5, color: "#22364c", count: 8 });
  tracks.push(scalarTrack("clouds.opacity", [{ t: 0, v: 0.5 }, { t: 4.0, v: 0.34 }, { t: dur, v: 0.16 }] as never) as unknown as Track);
  addSea(b, tracks, dur, { horizon: 700, top: "#102c42", bottom: "#04121e", calm: true });
  addMist(b, tracks, dur, { y: 720, opacity: 0.14, drift: 50, color: "#c9d7e2" });
  // A few lingering raindrops at the start; the storm softens.
  particles(b, "lastRain", {
    kind: "rect", x: -20, y: -20, x2: W + 20, y2: 0, rate: 160, lifetime: [0.5, 0.9], speed: [300, 420],
    direction: Math.PI / 2 + 0.15, spread: 0.06, gravity: 360, drag: 0, turbulence: 0.03,
    size: [1.2, 2.2], colors: ["#9cc4dd", "#cfe6f5"], shape: "rect", seed: "s10c-rain",
  }, { z: 46, opacity: 0.5 });
  tracks.push(scalarTrack("lastRain.opacity", [{ t: 0, v: 0.5 }, { t: 3.0, v: 0.28 }, { t: 6.5, v: 0 }, { t: dur, v: 0 }] as never) as unknown as Track);
  // Left cliff with the lighthouse (warm now), and the whole town glowing.
  addCliff(b, "L", { top: 640, reach: 460, base: H + 40, color: "#081120", z: -52 });
  addLighthouse(b, tracks, { x: 250, baseY: 700, scale: 0.78, beam: false, warm: true, dur });
  addTown(b, { x0: 120, x1: 1760, baseY: 800, count: 30, seed: 119, scale: 0.66, litRatio: 0.94, winColor: "#ffc566", z: -55 });
  addLanternRow(b, tracks, { id: "townLanterns", x0: 140, x1: 1760, y: 724, count: 18, seed: 1191, litAllAt: 0, scale: 0.9, flicker: true });
  // Boats return, lit.
  addBoat(b, { id: "boat1", x: 1080, y: 836, scale: 0.7, lit: true, tilt: 0.03 });
  addBoat(b, { id: "boat2", x: 1430, y: 862, scale: 0.82, lit: true, tilt: -0.04 });
  addBoat(b, { id: "boat3", x: 700, y: 850, scale: 0.62, lit: true, tilt: 0.02 });
  // A combined warm path of light across the harbor.
  const pathKids: any[] = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = 300 + t * 1400, y = 900 - Math.sin(t * Math.PI) * 120;
    pathKids.push(ell(`lightPath${i}`, x, y, 80 - Math.abs(t - 0.5) * 60, 12, GOLD, { opacity: 0.22, blendMode: "screen" }));
  }
  b.addNode(grp("lightPath", pathKids, { z: -36, opacity: 0 }));
  tracks.push(scalarTrack("lightPath.opacity", [{ t: 0, v: 0.1 }, { t: 3.0, v: 0.4 }, { t: 8.0, v: 0.92 }, { t: dur, v: 1 }] as never) as unknown as Track);
  // Released stars settling back into the sky.
  const r = rng("s10c-settle");
  const settle: any[] = [];
  for (let i = 0; i < 16; i++) {
    const x = 120 + r() * (W - 240), yS = 60 + r() * 300, y0 = 640 + r() * 120, delay = r() * 4;
    settle.push(ell(`settle${i}`, x, y0, 4, 4, i % 4 === 0 ? "#ffffff" : "#ffe9b0", { opacity: 0 }));
    const id = `settle${i}`;
    tracks.push(scalarTrack(`${id}.y`, [{ t: 0, v: y0 }, { t: delay, v: y0 }, { t: delay + 3.4, v: yS }, { t: dur, v: yS }] as never) as unknown as Track);
    tracks.push(scalarTrack(`${id}.opacity`, [{ t: 0, v: 0 }, { t: delay + 0.4, v: 0.8 }, { t: dur, v: 0.9 }] as never) as unknown as Track);
  }
  b.addNode(grp("setters", settle, { z: -60 }));
  light(b, "harborWarm", { x: 960, y: 760, color: WARM, intensity: 0.3, radius: 1200, mode: "screen" });
  light(b, "harborStars", { x: 960, y: 220, color: "#bfe0ff", intensity: 0.18, radius: 1100, mode: "screen" });
}

export function shot11A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 130, top: "#050c1e", mid: "#0c2440", bottom: "#1c4058", seed: "s11a-stars" });
  addClouds(b, tracks, dur, { y: 220, drift: -30, seed: "s11a", opacity: 0.18, color: "#2b3f54", count: 6 });
  addSea(b, tracks, dur, { horizon: 660, top: "#113048", bottom: "#051422", calm: true });
  addMist(b, tracks, dur, { y: 690, opacity: 0.16, drift: 40, color: "#c9d7e2" });
  // Lit town and warm lighthouse below the cliff.
  addTown(b, { x0: 220, x1: 1700, baseY: 740, count: 26, seed: 123, scale: 0.62, litRatio: 0.94, winColor: "#ffc566", z: -55 });
  addLanternRow(b, tracks, { id: "townLanterns", x0: 240, x1: 1680, y: 668, count: 16, seed: 1231, litAllAt: 0, scale: 0.8, flicker: true });
  addLighthouse(b, tracks, { x: 1500, baseY: 700, scale: 0.72, beam: false, warm: true, dur });
  addBoat(b, { id: "boat1", x: 680, y: 800, scale: 0.55, lit: true, tilt: 0.02 });
  addBoat(b, { id: "boat2", x: 1180, y: 830, scale: 0.6, lit: true, tilt: -0.02 });
  // The cliff edge where they stand.
  b.addNode(poly("cliffEdge", [[-40, 920], [260, 880], [620, 890], [980, 900], [1360, 880], [1720, 900], [W + 40, 940], [W + 40, H + 40], [-40, H + 40]], "#081120", { z: -44 }));
  b.addNode(line("cliffGrass", [[-40, 920], [260, 880], [620, 890], [980, 900], [1360, 880], [1720, 900], [W + 40, 940]], "#1f3a52", 5, { z: -43, opacity: 0.7 }));
  // Two-shot: Elias and Mira watch the lit town.
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 740, y: 1040, dur, seed: 125, intensity: 0.4,
    actions: [{ action: "nod", at: 5.2, duration: 0.9, intensity: 0.35 }],
  });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 1140, y: 1040, dur, seed: 127, intensity: 0.42, flipX: true,
    actions: [{ action: "nod", at: 4.6, duration: 0.8, intensity: 0.4 }],
  });
  addCompass(b, tracks, { x: 1100, y: 900, scale: 0.3, id: "compass", glow: 0.2, z: 14, needleKeys: [[0, 0], [dur, 0]] });
  // The old lighthouse key passes from Elias to Mira.
  addKey(b, tracks, { id: "key", x: 950, y: 850, scale: 0.95, at: 2.8 });
  tracks.push(scalarTrack("key.x", [{ t: 0, v: 880 }, { t: 2.8, v: 892 }, { t: 4.4, v: 1000 }, { t: dur, v: 1010 }] as never) as unknown as Track);
  light(b, "twoWarm", { x: 960, y: 760, color: WARM, intensity: 0.32, radius: 1000, mode: "screen" });
  light(b, "twoCool", { x: 960, y: 200, color: "#bfe0ff", intensity: 0.18, radius: 900, mode: "screen" });
}

export function shot11B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 170, top: "#040b1c", mid: "#0a2138", bottom: "#163a54", seed: "s11b-stars" });
  addSea(b, tracks, dur, { horizon: 890, top: "#0e2b43", bottom: "#04121e", calm: true });
  addTown(b, { x0: 120, x1: 800, baseY: 980, count: 12, seed: 129, scale: 0.5, litRatio: 0.9, winColor: "#ffc566", z: -55 });
  addLighthouse(b, tracks, { x: 360, baseY: 970, scale: 0.6, beam: false, warm: true, dur });
  b.addNode(poly("shoulderCliff", [[-40, 980], [420, 950], [900, 960], [1400, 980], [W + 40, 1010], [W + 40, H + 40], [-40, H + 40]], "#081120", { z: -44 }));
  // Mira close, Pip on her shoulder.
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 620, y: 1030, dur, seed: 131, intensity: 0.4,
    actions: [{ action: "nod", at: 6.2, duration: 0.9, intensity: 0.35 }],
  });
  addPip(b, tracks, {
    x: 760, y: 850, dur, scale: 1.25, at: 0.1, until: dur - 0.2,
    opacityKeys: [[0, 0.9], [0.6, 0.95], [4.4, 0.9], [5.4, 0.6], [6.6, 0.15], [dur, 0]],
    path: (t) => {
      const rise = Math.max(0, t - 0.8);
      return [760 + rise * 26 + Math.sin(t * 2.2) * 14, 850 - rise * 98 + Math.sin(t * 2.8) * 10];
    },
  });
  // Pip becomes one bright star among thousands.
  b.addNode(grp("pipStar", [
    ell("pipStar-glow", 0, 0, 60, 60, GOLD, { opacity: 0.26, blendMode: "screen" }),
    ell("pipStar-halo", 0, 0, 22, 22, "#fff1b8", { opacity: 0.5, blendMode: "screen" }),
    ell("pipStar-core", 0, 0, 6, 6, "#ffffff"),
    line("pipStar-h", [[-26, 0], [26, 0]], "#fff2c4", 2, { opacity: 0.65 }),
    line("pipStar-v", [[0, -26], [0, 26]], "#fff2c4", 2, { opacity: 0.65 }),
  ], { z: -80, transform: { x: 1020, y: 170 }, opacity: 0 }));
  tracks.push(scalarTrack("pipStar.opacity", [{ t: 0, v: 0 }, { t: 5.2, v: 0 }, { t: 6.4, v: 0.95 }, { t: 7.2, v: 1 }, { t: dur, v: 0.95 }] as never) as unknown as Track);
  tracks.push(scalarTrack("pipStar.y", [{ t: 0, v: 240 }, { t: 6.4, v: 170 }, { t: dur, v: 164 }] as never) as unknown as Track);
  // The compass needle finally comes to rest.
  addCompass(b, tracks, {
    x: 1500, y: 850, scale: 0.86, id: "compass", glow: 0.22, z: 16,
    needleKeys: [[0, 0.9], [1.4, -0.4], [2.2, 0.25], [2.8, 0], [dur, 0]],
    glowKeys: [[0, 0.16], [2.4, 0.2], [2.8, 0.34], [dur, 0.3]],
  });
  addHand(b, { id: "compassHand", x: 1500, y: 990, scale: 0.9, rot: -0.02, sleeve: "#f2c23e", skin: "#e9b58d", z: 15 });
  light(b, "skyCool", { x: 960, y: 260, color: "#bfe0ff", intensity: 0.22, radius: 1100, mode: "screen" });
  light(b, "shoulderWarm", { x: 820, y: 900, color: GOLD, intensity: 0.36, radius: 560, mode: "screen" });
}

export function shot12A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 210, top: "#040a1c", mid: "#0a1e36", bottom: "#143652", seed: "s12a-stars" });
  addSea(b, tracks, dur, { horizon: 690, top: "#0f2b42", bottom: "#04121e", calm: true });
  addMist(b, tracks, dur, { y: 700, opacity: 0.14, drift: 36, color: "#c9d7e2" });
  // Greyhaven from above: cliff, warm lighthouse, lit town, lantern shimmer.
  b.addNode(poly("cliffmass", [[260, H], [360, 850], [560, 790], [960, 780], [1380, 792], [1580, 860], [1680, H]], "#081120", { z: -52 }));
  addTown(b, { x0: 520, x1: 1420, baseY: 820, count: 26, seed: 133, scale: 0.56, litRatio: 0.94, winColor: "#ffc566", z: -54 });
  addLanternRow(b, tracks, { id: "townLanterns", x0: 540, x1: 1400, y: 752, count: 16, seed: 1331, litAllAt: 0, scale: 0.8, flicker: true });
  addLighthouse(b, tracks, { x: 960, baseY: 790, scale: 0.82, beam: false, warm: true, dur });
  // Warm windows glow (no cold blue beam).
  b.addNode(ell("lhWarmHalo", 960, 790 - 530 * 0.82, 420, 340, WARM, { z: -36, opacity: 0.2, blendMode: "screen" }));
  addBoat(b, { id: "boat1", x: 560, y: 910, scale: 0.62, lit: true, tilt: 0.02 });
  addBoat(b, { id: "boat2", x: 1320, y: 940, scale: 0.68, lit: true, tilt: -0.02 });
  // One star twinkles slightly brighter.
  b.addNode(grp("brightStar", [
    ell("brightStar-glow", 0, 0, 46, 46, "#fff6d8", { opacity: 0.24, blendMode: "screen" }),
    ell("brightStar-core", 0, 0, 5, 5, "#ffffff"),
    line("brightStar-h", [[-22, 0], [22, 0]], "#fff6d8", 2, { opacity: 0.6 }),
    line("brightStar-v", [[0, -22], [0, 22]], "#fff6d8", 2, { opacity: 0.6 }),
  ], { z: -84, transform: { x: 1180, y: 190 }, opacity: 0.95 }));
  tracks.push(scalarTrack("brightStar.opacity", [
    { t: 0, v: 0.9 }, { t: 1.8, v: 0.85 }, { t: 2.4, v: 1 }, { t: 3.2, v: 0.88 },
    { t: 4.0, v: 1 }, { t: 5.0, v: 0.9 }, { t: 5.8, v: 1 }, { t: dur, v: 0.92 },
  ] as never) as unknown as Track);
  tracks.push(scalarTrack("brightStar-glow.opacity", [
    { t: 0, v: 0.2 }, { t: 2.4, v: 0.44 }, { t: 3.2, v: 0.22 }, { t: 4.0, v: 0.42 }, { t: 5.8, v: 0.46 }, { t: dur, v: 0.26 },
  ] as never) as unknown as Track);
  // Gentle shimmer on the harbor.
  particles(b, "harborShimmer", {
    kind: "rect", x: 360, y: 880, x2: 1560, y2: 980, rate: 26, lifetime: [1.2, 2.2], speed: [4, 16],
    direction: -Math.PI / 2, spread: 0.5, gravity: -6, drag: 0.1, turbulence: 0.2,
    size: [1.5, 3.5], colors: [GOLD, WARM, "#ffe9b0"], shape: "circle", seed: "s12a-shimmer",
  }, { z: -30, opacity: 0.55 });
  for (let i = 0; i < 7; i++) {
    const x = 620 + i * 100 + (i % 2) * 20;
    b.addNode(ell(`shimmer${i}`, x, 918 + (i % 3) * 14, 46, 5, GOLD, { z: -34, opacity: 0.24, blendMode: "screen" }));
  }
  light(b, "finalWarm", { x: 960, y: 760, color: WARM, intensity: 0.4, radius: 1100, mode: "screen" });
  light(b, "finalStars", { x: 960, y: 200, color: "#bfe0ff", intensity: 0.22, radius: 1100, mode: "screen" });
  void addDust;
}
