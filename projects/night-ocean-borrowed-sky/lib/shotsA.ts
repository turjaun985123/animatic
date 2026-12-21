// Scenes 01-02: The Empty Sky / The Keeper's Lie.
import type { Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rect, poly, ell, line, grad, grp, light, particles } from "./core.js";
import { addSky, addClouds, addSea, addMist, addRain, addLightShafts, GOLD, WARM, BLUE } from "./env.js";
import { addLighthouse, addTown } from "./lighthouse.js";
import { addCharacter } from "./characters.js";
import { addCompass, addPip } from "./props.js";
import { addGear } from "./undersea.js";
import type { ShotCtx } from "./types.js";

function machineryBackdrop(c: ShotCtx, bright = 1): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("wall", 0, 0, W, H, [[0, "#081320"], [0.55, "#0e1e30"], [1, "#060d16"]], { z: -90 }));
  // Wall plates and seams.
  for (let i = 0; i < 6; i++) b.addNode(rect(`plate${i}`, 40 + i * 320, 70, 290, 720, "#0c1b2b", { z: -84, opacity: 0.7 }));
  for (let i = 0; i < 5; i++) b.addNode(line(`seam${i}`, [[0, 170 + i * 160], [W, 170 + i * 160]], "#16293d", 2, { opacity: 0.55, z: -83 }));
  addGear(b, tracks, { id: "gearA", x: 420, y: 390, r: 190, teeth: 16, dur, spin: 0.24, color: "#102235", stroke: "#2d4a66", z: -72, opacity: 0.9 * bright });
  addGear(b, tracks, { id: "gearB", x: 1560, y: 340, r: 140, teeth: 12, dur, spin: -0.34, color: "#0f2032", stroke: "#29445f", z: -72, opacity: 0.88 * bright });
  addGear(b, tracks, { id: "gearC", x: 1210, y: 260, r: 74, teeth: 10, dur, spin: 0.55, color: "#12263a", stroke: "#31506c", z: -71, opacity: 0.8 * bright });
  // Pipes and chains.
  b.addNode(rect("pipe1", 0, 470, W, 34, "#1b3147", { z: -70 }));
  b.addNode(rect("pipe1h", 0, 478, W, 7, "#3a5c7c", { z: -69, opacity: 0.6 }));
  b.addNode(rect("pipe2", 0, 610, W, 24, "#152a3e", { z: -70 }));
  b.addNode(rect("pipeV1", 250, 0, 34, 780, "#162c41", { z: -70 }));
  b.addNode(rect("pipeV2", 1650, 0, 30, 780, "#162c41", { z: -70 }));
  for (let i = 0; i < 7; i++) {
    const x = 120 + i * 60;
    b.addNode(line(`chain${i}`, [[x, 0], [x + (i % 2 ? 8 : -6), 150 + (i % 3) * 34]], "#3b536b", 3, { z: -68, opacity: 0.55 }));
  }
  // Floor and glowing glass chamber under the floor.
  b.addNode(rect("floor", 0, 880, W, 200, "#08121e", { z: -60 }));
  b.addNode(line("floorEdge", [[0, 880], [W, 880]], "#2a435c", 4, { z: -59 }));
  b.addNode(ell("chamberGlow", 1230, 900, 330, 74, BLUE, { z: -58, opacity: 0.22, blendMode: "screen" }));
  b.addNode(ell("chamberCore", 1230, 900, 180, 42, "#bae6fd", { z: -57, opacity: 0.2, blendMode: "screen" }));
  tracks.push(scalarTrack("chamberGlow.opacity", [
    { t: 0, v: 0.16 }, { t: dur * 0.22, v: 0.3 }, { t: dur * 0.4, v: 0.14 },
    { t: dur * 0.58, v: 0.28 }, { t: dur * 0.78, v: 0.15 }, { t: dur, v: 0.24 },
  ] as never) as unknown as Track);
  // Weak amber oil lamp behind Elias.
  b.addNode(ell("lampGlow", 600, 520, 150, 150, WARM, { z: -56, opacity: 0.2, blendMode: "screen" }));
  b.addNode(ell("lampCore", 600, 520, 13, 17, "#ffe0a0", { z: -55 }));
  b.addNode(line("lampCord", [[600, 0], [600, 506]], "#2d4257", 3, { z: -56 }));
  light(b, "lampLight", { x: 600, y: 520, color: WARM, intensity: 0.38, radius: 520, mode: "screen" });
  light(b, "blueLight", { x: 1230, y: 760, color: BLUE, intensity: 0.36, radius: 760, mode: "screen" });
}

export function shot01A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 0, top: "#030714", mid: "#081a31", bottom: "#0f3352" });
  addClouds(b, tracks, dur, { y: 250, drift: -55, opacity: 0.3 });
  addSea(b, tracks, dur, { horizon: 780, top: "#0d2a43", bottom: "#04101d" });
  b.addNode(poly("cliffbase", [[360, 1100], [440, 985], [560, 936], [1340, 930], [1470, 964], [1640, 1100]], "#07101d", { z: -58 }));
  addTown(b, { x0: 580, x1: 1340, baseY: 932, count: 20, seed: 12, scale: 0.62, litRatio: 0.42 });
  addLighthouse(b, tracks, { x: 960, baseY: 908, scale: 0.82, beam: true, dur, beamAngle0: -0.7 });
  addMist(b, tracks, dur, { y: 870, opacity: 0.16 });
  // One faint blue pulse on the water.
  b.addNode(ell("pulse", 960, 990, 240, 26, BLUE, { z: -50, opacity: 0.12, blendMode: "screen" }));
}

export function shot01B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  addSky(b, { stars: 0, top: "#040918", mid: "#0a1f38", bottom: "#113756" });
  addClouds(b, tracks, dur, { y: 210, drift: -40, seed: "c1b" });
  addSea(b, tracks, dur, { horizon: 850, top: "#0c2841", bottom: "#040d18" });
  // Long lens view: lighthouse large in mist.
  b.addNode(poly("farcliff", [[0, 1100], [0, 840], [380, 800], [760, 850], [1140, 812], [1500, 840], [W, 820], [W, 1100]], "#081120", { z: -58 }));
  addLighthouse(b, tracks, { x: 1140, baseY: 880, scale: 1.28, beam: true, dur, beamAngle0: 2.35, beamOpacity: 0.8 });
  addMist(b, tracks, dur, { y: 760, opacity: 0.28, drift: 120 });
  addMist(b, tracks, dur, { id: "mist2", y: 890, opacity: 0.2, drift: -70 });
  // The last living spark falls from the beam toward the ocean.
  b.addNode(grp("spark", [
    ell("spark-glow", 0, 0, 34, 34, GOLD, { opacity: 0.35, blendMode: "screen" }),
    ell("spark-halo", 0, 0, 14, 14, "#fff1b8", { opacity: 0.6, blendMode: "screen" }),
    ell("spark-core", 0, 0, 5, 5, "#ffffff"),
  ], { z: 8, transform: { x: 1270, y: 430 }, opacity: 0.95 }));
  tracks.push(scalarTrack("spark.y", [{ t: 0, v: 400 }, { t: 2.6, v: 470 }, { t: 3.6, v: 560 }, { t: 4.4, v: 720 }, { t: 5.3, v: 1010 }, { t: 6.0, v: 1120 }] as never) as unknown as Track);
  tracks.push(scalarTrack("spark.x", [{ t: 0, v: 1260 }, { t: 4.2, v: 1210 }, { t: 6.0, v: 1180 }] as never) as unknown as Track);
  tracks.push(scalarTrack("spark.opacity", [{ t: 0, v: 0 }, { t: 2.2, v: 0 }, { t: 2.9, v: 1 }, { t: 5.5, v: 0.9 }, { t: 6.1, v: 0 }] as never) as unknown as Track);
  // Golden reflection in a window below (the match cut target).
  b.addNode(ell("reflect", 540, 930, 26, 20, GOLD, { z: -30, opacity: 0, blendMode: "screen" }));
  tracks.push(scalarTrack("reflect.opacity", [{ t: 0, v: 0 }, { t: 5.4, v: 0 }, { t: 6.2, v: 0.55 }, { t: 7.9, v: 0.8 }] as never) as unknown as Track);
  // A warm window frame around the reflection.
  b.addNode(rect("reflectWin", 498, 886, 86, 86, "none", { z: -31, stroke: "#3a2c1d", strokeWidth: 8, opacity: 0.8 }));
}

export function shot01C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("roomWall", 0, 0, W, H, [[0, "#0a1626"], [0.6, "#122438"], [1, "#08121e"]], { z: -90 }));
  // Empty night sky through the big window.
  b.addNode(grad("windowSky", 1010, 90, 600, 620, [[0, "#061226"], [0.55, "#0c2542"], [1, "#123a56"]], { z: -80 }));
  b.addNode(rect("windowSea", 1010, 560, 600, 150, "#0a2238", { z: -79 }));
  b.addNode(line("windowHorizon", [[1010, 560], [1610, 560]], "#2d5875", 3, { z: -78, opacity: 0.7 }));
  // Window frame.
  b.addNode(rect("frameT", 990, 70, 640, 26, "#2c2016", { z: -70 }));
  b.addNode(rect("frameB", 990, 710, 640, 34, "#3a2a1c", { z: -70 }));
  b.addNode(rect("frameL", 990, 70, 28, 674, "#2c2016", { z: -70 }));
  b.addNode(rect("frameR", 1602, 70, 28, 674, "#2c2016", { z: -70 }));
  b.addNode(rect("frameMullV", 1294, 74, 14, 666, "#2c2016", { z: -69 }));
  b.addNode(rect("frameMullH", 1000, 380, 620, 12, "#2c2016", { z: -69 }));
  b.addNode(rect("sill", 960, 744, 700, 28, "#3d2c1c", { z: -60 }));
  // Curtain edges.
  b.addNode(poly("curtainL", [[950, 60], [1030, 60], [1000, 760], [930, 760]], "#0d1b2c", { z: -65, opacity: 0.9 }));
  b.addNode(poly("curtainR", [[1580, 60], [1670, 60], [1690, 760], [1610, 760]], "#0d1b2c", { z: -65, opacity: 0.9 }));
  // Warm desk lamp at left.
  b.addNode(ell("deskGlow", 480, 720, 190, 150, WARM, { z: -58, opacity: 0.22, blendMode: "screen" }));
  b.addNode(ell("deskCore", 480, 700, 14, 20, "#ffe0a0", { z: -57 }));
  b.addNode(rect("desk", 320, 768, 330, 24, "#3a2a1c", { z: -56 }));
  b.addNode(rect("deskLeg1", 344, 792, 18, 170, "#2b1f14", { z: -56 }));
  b.addNode(rect("deskLeg2", 606, 792, 18, 170, "#2b1f14", { z: -56 }));
  light(b, "roomLight", { x: 480, y: 700, color: WARM, intensity: 0.34, radius: 560, mode: "screen" });
  // Rain outside the window only.
  particles(b, "winRain", {
    kind: "line", x: 1020, y: 70, x2: 1580, y2: 70, rate: 120, lifetime: [0.5, 0.9], speed: [330, 430],
    direction: Math.PI / 2 + 0.12, spread: 0.06, gravity: 420, drag: 0, turbulence: 0.04,
    size: [1.2, 2.2], colors: ["#9cc4dd", "#cfe6f5"], shape: "rect", seed: "winrain",
  }, { z: -77, opacity: 0.45 });
  // Falling golden spark seen through the window.
  b.addNode(grp("sparkOut", [
    ell("sparkOut-g", 0, 0, 20, 20, GOLD, { opacity: 0.3, blendMode: "screen" }),
    ell("sparkOut-c", 0, 0, 4.5, 4.5, "#ffe9b0"),
  ], { z: -76, transform: { x: 1320, y: 220 } }));
  tracks.push(scalarTrack("sparkOut.y", [{ t: 0, v: 0 }, { t: 2.2, v: 0 }, { t: 3.4, v: 160 }, { t: 4.2, v: 470 }, { t: 4.7, v: 520 }] as never) as unknown as Track);
  tracks.push(scalarTrack("sparkOut.x", [{ t: 0, v: 1320 }, { t: 3.4, v: 1280 }, { t: 4.7, v: 1230 }] as never) as unknown as Track);
  tracks.push(scalarTrack("sparkOut.opacity", [{ t: 0, v: 0 }, { t: 2.2, v: 0 }, { t: 2.7, v: 1 }, { t: 4.5, v: 0.8 }, { t: 4.8, v: 0 }] as never) as unknown as Track);
  // Mira at the window, holding the compass.
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 760, y: 990, dur, seed: 31, intensity: 0.5, actions: [{ action: "shrug", at: 2.4, duration: 1.1, intensity: 0.35 }] });
  addCompass(b, tracks, { x: 700, y: 830, scale: 0.22, needleKeys: [[0, 0.2], [dur, 0.2]], glow: 0.12, z: 15 });
  // The reflection in the glass hints at the empty sky behind her.
  b.addNode(ell("miraReflect", 1180, 610, 54, 74, "#d9a97f", { z: -75, opacity: 0.07 }));
}

export function shot02A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  machineryBackdrop(c);
  // Brass valve by the chamber.
  b.addNode(ell("valve", 1250, 590, 56, 56, "#7a5a2c", { z: 6, stroke: "#c99a4a", strokeWidth: 8 }));
  b.addNode(line("valveSpoke1", [[1194, 590], [1306, 590]], "#c99a4a", 7, { z: 7 }));
  b.addNode(line("valveSpoke2", [[1250, 534], [1250, 646]], "#c99a4a", 7, { z: 7 }));
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 1050, y: 890, dur, seed: 17, intensity: 0.45,
    actions: [{ action: "point", at: 0.5, duration: 1.5, direction: 1, intensity: 0.7 }, { action: "nod", at: 4.6, duration: 0.9, intensity: 0.5 }],
  });
  addMist(b, tracks, dur, { y: 850, opacity: 0.09, color: "#93c5fd", drift: 40 });
  tracks.push(scalarTrack("valve.rot", [{ t: 0, v: 0 }, { t: 2.2, v: 0.2 }, { t: 4.2, v: 1.35 }] as never) as unknown as Track);
}

export function shot02B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  machineryBackdrop(c, 0.85);
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 800, y: 900, dur, seed: 33, intensity: 0.5, actions: [{ action: "shrug", at: 0.7, duration: 1.0, intensity: 0.35 }] });
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 1190, y: 900, dur, seed: 19, intensity: 0.4, flipX: true,
    actions: [{ action: "headShake", at: 4.1, duration: 0.9, intensity: 0.7 }, { action: "point", at: 5.0, duration: 1.1, direction: -1, intensity: 0.6 }],
  });
  addCompass(b, tracks, { x: 748, y: 770, scale: 0.22, needleKeys: [[0, 0.2], [dur, 0.2]], glow: 0.12, z: 15 });
  // Slight foreground pipe framing for depth.
  b.addNode(rect("fgPipe", 0, 0, 150, H, "#0a1522", { z: 22, opacity: 0.85 }));
  b.addNode(rect("fgPipeHi", 126, 0, 14, H, "#1e3348", { z: 23, opacity: 0.6 }));
}

export function shot02C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  // Blurred machinery background.
  b.addNode(grad("bg", 0, 0, W, H, [[0, "#07111d"], [0.6, "#0e2033"], [1, "#060c15"]], { z: -90 }));
  addGear(b, tracks, { id: "bgGear", x: 380, y: 430, r: 220, teeth: 16, dur, spin: 0.3, color: "#0f2033", stroke: "#284560", z: -80, opacity: 0.7 });
  addGear(b, tracks, { id: "bgGear2", x: 1560, y: 330, r: 150, teeth: 12, dur, spin: -0.4, color: "#0f2033", stroke: "#284560", z: -80, opacity: 0.65 });
  b.addNode(rect("table", 0, 860, W, 220, "#0a1624", { z: -60 }));
  b.addNode(line("tableEdge", [[0, 860], [W, 860]], "#31506c", 5, { z: -59 }));
  // Elias, alarmed, behind the compass.
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 1400, y: 890, dur, seed: 23, intensity: 0.35,
    actions: [{ action: "surprisePop", at: 3.1, duration: 1.0, intensity: 0.8 }],
  });
  // Macro compass: needle spins, then points straight down.
  addCompass(b, tracks, {
    x: 760, y: 620, scale: 2.15, id: "compass", glow: 0.2, z: 14,
    needleKeys: [[0, 0.2], [1.7, 0.3], [2.1, 3.6], [2.5, 8.8], [2.9, 15.4], [3.25, 17.9], [3.6, 9.0], [3.95, 4.85], [4.4, Math.PI], [dur, Math.PI]],
    glowKeys: [[0, 0.12], [3.2, 0.2], [4.2, 0.46], [dur, 0.4]],
  });
  b.addNode(ell("compassBackGlow", 760, 620, 420, 420, BLUE, { z: -20, opacity: 0.07, blendMode: "screen" }));
  light(b, "macroBlue", { x: 760, y: 620, color: BLUE, intensity: 0.3, radius: 700, mode: "screen" });
  // A single resonant metallic line as the needle locks.
  b.addNode(line("needleLock", [[760, 620], [760, 1010]], GOLD, 3, { z: 10, opacity: 0 }));
  tracks.push(scalarTrack("needleLock.opacity", [{ t: 0, v: 0 }, { t: 3.9, v: 0 }, { t: 4.4, v: 0.6 }, { t: 5.2, v: 0 }] as never) as unknown as Track);
  void addLightShafts; void addRain; void addTown; void addCompass;
}
