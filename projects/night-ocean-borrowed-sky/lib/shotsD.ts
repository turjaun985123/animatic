// Scenes 07-08: The Engine Fails / Let the Stars Go.
import type { Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, grad, grp, light, particles } from "./core.js";
import { addBubbles, addDust, addLightShafts, addMist, GOLD, WARM, BLUE } from "./env.js";
import { addCharacter } from "./characters.js";
import { addPip, addCompass, addLantern } from "./props.js";
import { addGear, addUnderwaterCity, addGlobes, addHand } from "./undersea.js";
import type { ShotCtx } from "./types.js";

function uw(c: ShotCtx, shaftOp = 0.12, top = "#0d3d5c"): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("uwSky", 0, 0, W, H, [[0, top], [0.35, "#0a2f4d"], [0.75, "#061c33"], [1, "#030e1b"]], { z: -100 }));
  addLightShafts(b, tracks, dur, { color: "#8fd8f5", opacity: shaftOp, y1: H + 60 });
  addBubbles(b, { rate: 22, opacity: 0.4, seed: c.shot.id });
  addDust(b, { rate: 18, opacity: 0.36, color: ["#bfe9ff", "#ffe9b0"], seed: c.shot.id + "d" });
}

export function shot07A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  uw(c, 0.14);
  addUnderwaterCity(b, tracks, { baseY: 950, dur, seed: "s7a" });
  // A gear breaks loose and tumbles.
  addGear(b, tracks, {
    id: "looseGear", x: 560, y: 330, r: 170, teeth: 16, dur, color: "#17344c", stroke: "#5b90ad", z: -20,
    rotKeys: [[0, 0], [0.7, 0.2], [1.8, 2.6], [3.2, 6.2], [dur, 10.5]],
  });
  tracks.push(scalarTrack("looseGear.x", [{ t: 0, v: 560 }, { t: 0.8, v: 560 }, { t: 2.2, v: 660 }, { t: 3.6, v: 840 }, { t: dur, v: 960 }] as never) as unknown as Track);
  tracks.push(scalarTrack("looseGear.y", [{ t: 0, v: 330 }, { t: 0.8, v: 330 }, { t: 2.4, v: 520 }, { t: 3.8, v: 880 }, { t: dur, v: 1040 }] as never) as unknown as Track);
  // Glass globes swinging from their supports.
  const globeKids: any[] = [];
  const items = [{ id: "sg0", x: 350, y: 420, r: 58, bright: 0.4 }, { id: "sg1", x: 1180, y: 380, r: 66, bright: 0.55 }, { id: "sg2", x: 1520, y: 470, r: 54, bright: 0.3 }, { id: "sg3", x: 820, y: 520, r: 46, bright: 0.65 }];
  for (const it of items) {
    globeKids.push(line(`${it.id}-rope`, [[it.x, it.y - it.r * 3.4], [it.x, it.y - it.r]], "#2a4258", 4, { opacity: 0.7 }));
    globeKids.push(ell(`${it.id}-glass`, it.x, it.y, it.r, it.r, "#0c2740", { opacity: 0.55, stroke: "#9fd8ef", strokeWidth: 5 }));
    globeKids.push(ell(`${it.id}-glow`, it.x, it.y, it.r * 2, it.r * 2, GOLD, { opacity: 0.16 + it.bright * 0.2, blendMode: "screen" }));
    globeKids.push(ell(`${it.id}-star`, it.x, it.y, it.r * 0.16, it.r * 0.16, "#ffe08a", { opacity: 0.8 }));
  }
  b.addNode(grp("swingGlobes", globeKids, { z: -26, transform: { rot: 0 } }));
  tracks.push(scalarTrack("swingGlobes.rot", [{ t: 0, v: 0 }, { t: 1.2, v: 0 }, { t: 2.0, v: 0.19 }, { t: 3.0, v: -0.2 }, { t: 4.2, v: 0.26 }, { t: 5.6, v: -0.22 }, { t: 7.0, v: 0.16 }, { t: dur, v: -0.1 }] as never) as unknown as Track);
  // Water surges through the streets.
  const surgeKids: any[] = [];
  for (let i = 0; i < 3; i++) {
    const pts: Array<[number, number]> = [[-200, 760 + i * 70]];
    for (let x = -200; x <= W + 200; x += 60) pts.push([x, 760 + i * 70 + Math.sin(x / 140 + i * 1.7) * 46]);
    pts.push([W + 200, H + 100], [-200, H + 100]);
    surgeKids.push(poly(`surgeBand${i}`, pts, i === 0 ? "#1d5b80" : i === 1 ? "#154866" : "#0f3852", { opacity: 0.7 }));
  }
  surgeKids.push(line("surgeFoam", Array.from({ length: 26 }, (_, i) => [i * 80 - 40, 760 + Math.sin(i * 0.9) * 42] as [number, number]), "#c9ecff", 4, { opacity: 0.4 }));
  b.addNode(grp("surge", surgeKids, { z: -10, transform: { x: 0 } }));
  tracks.push(scalarTrack("surge.x", [{ t: 0, v: 200 }, { t: dur, v: -260, ease: "linear" }] as never) as unknown as Track);
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 1420, y: 1010, dur, seed: 75, intensity: 0.6,
    actions: [{ action: "fearShake", at: 2.8, duration: 1.4, intensity: 0.5 }],
  });
  addPip(b, tracks, { x: 1340, y: 880, dur, scale: 0.9, at: 0.2, until: dur - 0.2, dim: 0.3, path: (t) => [1340 + Math.sin(t * 2.2) * 44, 880 + Math.sin(t * 2.9) * 26] });
  light(b, "chaosBlue", { x: 960, y: 500, color: BLUE, intensity: 0.36, radius: 1100, mode: "screen" });
}

export function shot07B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  uw(c, 0.08);
  b.addNode(ell("bgGlow", 960, 520, 600, 420, BLUE, { z: -50, opacity: 0.14, blendMode: "screen" }));
  addGear(b, tracks, { id: "bgGear", x: 310, y: 400, r: 230, teeth: 16, dur, spin: 0.18, color: "#0c2338", stroke: "#2d5674", z: -48, opacity: 0.65 });
  addGear(b, tracks, { id: "bgGear2", x: 1640, y: 360, r: 160, teeth: 12, dur, spin: -0.25, color: "#0c2338", stroke: "#2d5674", z: -48, opacity: 0.6 });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 960, y: 1070, dur, seed: 77, intensity: 0.55,
    actions: [{ action: "nod", at: 4.0, duration: 1.0, intensity: 0.5 }, { action: "nod", at: 6.6, duration: 0.9, intensity: 0.45 }],
  });
  // Both hands cupped to catch Pip.
  addHand(b, { id: "handL", x: 850, y: 900, scale: 0.82, rot: 0.32, sleeve: "#f2c23e", skin: "#e9b58d", z: 18 });
  addHand(b, { id: "handR", x: 1070, y: 900, scale: 0.82, rot: -0.32, sleeve: "#f2c23e", skin: "#e9b58d", z: 18, flip: true });
  b.addNode(ell("catchGlow", 960, 852, 170, 120, GOLD, { z: 19, opacity: 0, blendMode: "screen" }));
  tracks.push(scalarTrack("catchGlow.opacity", [{ t: 0, v: 0 }, { t: 2.8, v: 0 }, { t: 3.1, v: 0.5 }, { t: 4.2, v: 0.32 }, { t: dur, v: 0.26 }] as never) as unknown as Track);
  addPip(b, tracks, {
    x: 1000, y: 420, dur, scale: 1.1, at: 0.1, until: dur, dim: 0.16, lightIntensity: 0.26,
    opacityKeys: [[0, 0.02], [0.3, 0.75], [1.8, 0.55], [2.6, 0.28], [3.1, 0.62], [4.4, 0.45], [dur, 0.42]],
    path: (t) => [1000 + Math.sin(t * 1.7) * 24 * Math.max(0, 1 - t / 3), 420 + Math.max(0, Math.min(3.0, t)) * 144 - Math.sin(t * 2.6) * 8],
  });
  light(b, "catchLight", { x: 960, y: 860, color: GOLD, intensity: 0.42, radius: 560, mode: "screen" });
  light(b, "coolRim", { x: 960, y: 300, color: BLUE, intensity: 0.26, radius: 900, mode: "screen" });
}

export function shot07C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  uw(c, 0.1);
  b.addNode(ell("engineBack", 960, 500, 620, 440, BLUE, { z: -52, opacity: 0.15, blendMode: "screen" }));
  addGear(b, tracks, { id: "bgGear", x: 960, y: 500, r: 310, teeth: 22, dur, spin: 0.22, color: "#0b2338", stroke: "#35617f", z: -50, opacity: 0.62 });
  // Control platform and the lever between them.
  b.addNode(poly("platform", [[-40, H], [220, 880], [1700, 880], [W + 40, H]], "#081a2b", { z: -40 }));
  b.addNode(line("platformEdge", [[220, 880], [1700, 880]], "#35617f", 6, { z: -39 }));
  b.addNode(rect("leverBase", 900, 820, 120, 70, "#12283c", { z: -30, stroke: "#4a7b9a", strokeWidth: 5 }));
  const arm: any = grp("leverArm", [
    rect("leverShaft", -9, -190, 18, 190, "#6b8aa3"),
    ell("leverKnob", 0, -198, 34, 34, "#b5483a", { stroke: "#e2b24f", strokeWidth: 6 }),
  ], { z: -29, transform: { x: 960, y: 840, rot: -0.55 } });
  b.addNode(arm);
  tracks.push(scalarTrack("leverArm.rot", [{ t: 0, v: -0.55 }, { t: 2.6, v: -0.55 }, { t: 3.2, v: -0.32 }, { t: 4.6, v: -0.32 }, { t: 5.6, v: -0.55 }] as never) as unknown as Track);
  // The release-lock symbol that matches Mira's compass.
  b.addNode(poly("lockSymbol", [[960, 818], [972, 840], [996, 848], [972, 856], [960, 878], [948, 856], [924, 848], [948, 840]], GOLD, { z: -28, opacity: 0.55, stroke: "#fff0c0", strokeWidth: 2 }));
  tracks.push(scalarTrack("lockSymbol.opacity", [{ t: 0, v: 0.25 }, { t: 5.4, v: 0.3 }, { t: 6.2, v: 0.95 }, { t: dur, v: 0.85 }] as never) as unknown as Track);
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 700, y: 1000, dur, seed: 79, intensity: 0.42,
    actions: [{ action: "point", at: 1.2, duration: 1.4, direction: 1, intensity: 0.75 }, { action: "point", at: 3.4, duration: 1.2, direction: 1, intensity: 0.7 }],
  });
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 1240, y: 1000, dur, seed: 81, intensity: 0.5, flipX: true,
    actions: [{ action: "point", at: 5.0, duration: 1.3, direction: -1, intensity: 0.75 }],
  });
  addCompass(b, tracks, {
    x: 1160, y: 790, scale: 0.34, id: "compass", glow: 0.24, z: 15,
    needleKeys: [[0, 0.4], [5.4, 0.4], [6.2, Math.PI], [dur, Math.PI]],
    glowKeys: [[0, 0.16], [5.4, 0.2], [6.2, 0.5], [dur, 0.42]],
  });
  addPip(b, tracks, { x: 860, y: 700, dur, scale: 0.85, at: 0.2, until: dur - 0.2, dim: 0.3, path: (t) => [860 + Math.sin(t * 1.0) * 26, 700 + Math.sin(t * 1.6) * 12] });
  light(b, "leverBlue", { x: 960, y: 500, color: BLUE, intensity: 0.32, radius: 880, mode: "screen" });
  light(b, "leverGold", { x: 960, y: 840, color: GOLD, intensity: 0.28, radius: 420, mode: "screen" });
}

export function shot08A(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("console", 0, 0, W, H, [[0, "#06111d"], [0.6, "#0b2236"], [1, "#040c15"]], { z: -90 }));
  addGear(b, tracks, { id: "bgGear", x: 260, y: 300, r: 180, teeth: 14, dur, spin: 0.2, color: "#0c2134", stroke: "#2c506c", z: -80, opacity: 0.6 });
  // The release lock ring.
  b.addNode(ell("lockOuter", 960, 550, 290, 290, "#102639", { z: -30, stroke: "#4a7b9a", strokeWidth: 18 }));
  b.addNode(ell("lockMid", 960, 550, 230, 230, "#0c1f31", { z: -29, stroke: "#6aa8c4", strokeWidth: 8 }));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.addNode(line(`lockTick${i}`, [[960 + Math.cos(a) * 202, 550 + Math.sin(a) * 202], [960 + Math.cos(a) * 250, 550 + Math.sin(a) * 250]], "#6aa8c4", 5, { z: -28, opacity: 0.65 }));
  }
  b.addNode(poly("lockStar", [[960, 420], [996, 500], [1076, 550], [996, 600], [960, 680], [924, 600], [844, 550], [924, 500]], "#0a1a2b", { z: -27, stroke: GOLD, strokeWidth: 5 }));
  b.addNode(ell("lockGlow", 960, 550, 400, 400, GOLD, { z: -31, opacity: 0.08, blendMode: "screen" }));
  tracks.push(scalarTrack("lockGlow.opacity", [{ t: 0, v: 0.08 }, { t: 2.4, v: 0.14 }, { t: 4.8, v: 0.3 }, { t: 5.8, v: 0.5 }, { t: dur, v: 0.44 }] as never) as unknown as Track);
  b.addNode(ell("lockBlue", 960, 550, 460, 460, BLUE, { z: -32, opacity: 0.06, blendMode: "screen" }));
  // Macro compass fitting into the lock.
  addCompass(b, tracks, {
    x: 990, y: 590, scale: 1.95, id: "compass", glow: 0.34, z: 12,
    needleKeys: [[0, 0.15], [2.6, 0.15], [4.0, 1.4], [4.8, 1.5], [5.4, 0.9], [dur, 0.9]],
    glowKeys: [[0, 0.2], [2.4, 0.24], [4.8, 0.46], [5.8, 0.62], [dur, 0.58]],
  });
  tracks.push(scalarTrack("compass.x", [{ t: 0, v: 1010 }, { t: 2.8, v: 1000 }, { t: 4.2, v: 960 }, { t: dur, v: 960 }] as never) as unknown as Track);
  tracks.push(scalarTrack("compass.y", [{ t: 0, v: 610 }, { t: 2.8, v: 600 }, { t: 4.2, v: 550 }, { t: dur, v: 550 }] as never) as unknown as Track);
  // Tiny vibration builds: jitter the compass a little from 3.0s.
  const jx: Array<{ t: number; v: number }> = [], jy: Array<{ t: number; v: number }> = [];
  for (let i = 0; i <= 54; i++) {
    const t = i * 0.16;
    const amp = t < 3.0 ? 0 : (t > 5.6 ? 2.2 : 3.6);
    jx.push({ t, v: 960 + Math.sin(i * 2.7) * amp });
    jy.push({ t, v: 550 + Math.cos(i * 3.1) * amp });
  }
  tracks.push(scalarTrack("compass.x", jx as never) as unknown as Track);
  tracks.push(scalarTrack("compass.y", jy as never) as unknown as Track);
  // Mira's hand (yellow sleeve) turning the compass; Elias's hand comes over hers.
  addHand(b, { id: "miraHand", x: 1100, y: 900, scale: 1.15, rot: -0.22, sleeve: "#f2c23e", skin: "#e9b58d", z: 17 });
  addHand(b, { id: "eliasHand", x: 760, y: 880, scale: 1.3, rot: 0.26, sleeve: "#22385c", skin: "#d8a67f", z: 18, flip: true });
  tracks.push(scalarTrack("eliasHand.x", [{ t: 0, v: 520 }, { t: 4.6, v: 540 }, { t: 5.5, v: 800 }, { t: dur, v: 800 }] as never) as unknown as Track);
  tracks.push(scalarTrack("eliasHand.y", [{ t: 0, v: 920 }, { t: 4.6, v: 910 }, { t: 5.5, v: 866 }, { t: dur, v: 866 }] as never) as unknown as Track);
  addPip(b, tracks, { x: 350, y: 780, dur, scale: 0.9, at: 0.1, until: dur - 0.1, dim: 0.22, lightIntensity: 0.22, path: (t) => [350 + Math.sin(t * 1.1) * 20, 780 + Math.sin(t * 1.7) * 10] });
  light(b, "releaseBlue", { x: 960, y: 550, color: BLUE, intensity: 0.3, radius: 800, mode: "screen" });
  light(b, "releaseGold", { x: 960, y: 550, color: GOLD, intensity: 0.32, radius: 560, mode: "screen" });
}

export function shot08B(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  uw(c, 0.06);
  b.addNode(ell("bgEngine", 960, 520, 620, 420, BLUE, { z: -50, opacity: 0.12, blendMode: "screen" }));
  addGear(b, tracks, { id: "bgGear", x: 960, y: 540, r: 300, teeth: 20, dur, spin: 0.12, color: "#0b2237", stroke: "#2e5878", z: -48, opacity: 0.6 });
  // Lever low in frame.
  b.addNode(rect("leverBase", 910, 940, 100, 80, "#102538", { z: -30, stroke: "#4a7b9a", strokeWidth: 5 }));
  b.addNode(grp("leverArm", [rect("leverShaft", -8, -170, 16, 170, "#6b8aa3"), ell("leverKnob", 0, -178, 30, 30, "#b5483a")], { z: -29, transform: { x: 960, y: 960, rot: -0.55 } }));
  tracks.push(scalarTrack("leverArm.rot", [{ t: 0, v: -0.55 }, { t: 4.6, v: -0.55 }, { t: 5.6, v: 0.4 }, { t: dur, v: 0.4 }] as never) as unknown as Track);
  addCharacter(b, tracks, {
    id: "mira", kind: "mira", x: 790, y: 1040, dur, seed: 83, intensity: 0.45,
    actions: [{ action: "nod", at: 2.4, duration: 1.0, intensity: 0.7 }, { action: "point", at: 5.0, duration: 1.3, direction: 1, intensity: 0.75 }],
  });
  addCharacter(b, tracks, {
    id: "elias", kind: "elias", x: 1190, y: 1010, dur, seed: 85, intensity: 0.4, flipX: true,
    actions: [{ action: "nod", at: 2.9, duration: 1.0, intensity: 0.6 }, { action: "point", at: 5.2, duration: 1.3, direction: -1, intensity: 0.7 }],
  });
  b.addNode(ell("bubbleField", 1190, 720, 250, 380, "none", { z: 4, stroke: "#bae6fd", strokeWidth: 4, opacity: 0.2 }));
  // The engine stops: darkness falls, then one warm chime glows in the dark.
  addPip(b, tracks, { x: 640, y: 920, dur, scale: 0.85, at: 0.1, until: dur - 0.1, dim: 0.25, lightIntensity: 0.2, path: (t) => [640 + Math.sin(t * 0.9) * 16, 920 + Math.sin(t * 1.4) * 8] });
  b.addNode(ell("warmChime", 960, 520, 220, 220, GOLD, { z: 30, opacity: 0, blendMode: "screen" }));
  tracks.push(scalarTrack("warmChime.opacity", [{ t: 0, v: 0 }, { t: 7.5, v: 0 }, { t: 7.85, v: 0.38 }, { t: 8.6, v: 0.2 }, { t: dur, v: 0.26 }] as never) as unknown as Track);
  // Full-frame fade to near-black for the silent beat.
  b.addNode(rect("blackout", -40, -40, W + 80, H + 80, "#000000", { z: 40, opacity: 0 }));
  tracks.push(scalarTrack("blackout.opacity", [{ t: 0, v: 0 }, { t: 5.9, v: 0 }, { t: 6.35, v: 0.9 }, { t: 7.45, v: 0.9 }, { t: 7.85, v: 0.78 }, { t: dur, v: 0.76 }] as never) as unknown as Track);
  light(b, "choiceBlue", { x: 960, y: 420, color: BLUE, intensity: 0.28, radius: 960, mode: "screen" });
  light(b, "choiceWarm", { x: 960, y: 520, color: WARM, intensity: 0.22, radius: 620, mode: "screen" });
}

export function shot08C(c: ShotCtx): void {
  const { b, tracks, dur } = c;
  b.addNode(grad("riseSky", 0, 0, W, H, [[0, "#8fd8f5"], [0.16, "#2a7ea6"], [0.42, "#0b3657"], [0.78, "#061d35"], [1, "#030d1a"]], { z: -100 }));
  addLightShafts(b, tracks, dur, { color: "#ffe9b0", opacity: 0.2, y1: H + 40 });
  addLightShafts(b, tracks, dur, { color: "#bfe9ff", opacity: 0.1, y1: H + 40, seed: "shafts2" });
  addBubbles(b, { rate: 34, opacity: 0.5, seed: "s8c" });
  // Opened globes releasing their stars.
  const items = [{ id: "ob0", x: 330, y: 720, r: 84, bright: 1 }, { id: "ob1", x: 720, y: 820, r: 76, bright: 1 }, { id: "ob2", x: 1120, y: 760, r: 90, bright: 1 }, { id: "ob3", x: 1530, y: 820, r: 80, bright: 1 }];
  addGlobes(b, items, -30);
  for (const it of items) {
    b.addNode(grp(`${it.id}-lid`, [
      ell(`${it.id}-lidGlass`, 0, 0, it.r * 0.75, it.r * 0.34, "#0c2740", { opacity: 0.6, stroke: "#9fd8ef", strokeWidth: 6 }),
    ], { z: -28, transform: { x: it.x, y: it.y - it.r - 6 }, rot: 0 }));
    tracks.push(scalarTrack(`${it.id}-lid.y`, [{ t: 0, v: it.y - it.r }, { t: 0.4, v: it.y - it.r - 30 }, { t: 2.4, v: it.y - it.r - 230 }, { t: dur, v: it.y - it.r - 300 }] as never) as unknown as Track);
    tracks.push(scalarTrack(`${it.id}-lid.opacity`, [{ t: 0, v: 1 }, { t: 2.6, v: 1 }, { t: 3.6, v: 0 }] as never) as unknown as Track);
    tracks.push(scalarTrack(`${it.id}-glass.opacity`, [{ t: 0, v: 0.6 }, { t: 1.6, v: 0.4 }, { t: 2.8, v: 0.08 }, { t: dur, v: 0.04 }] as never) as unknown as Track);
  }
  // Thousands of golden lights streaming toward the surface.
  const r = rng("s8c-stars");
  const kids: any[] = [];
  for (let i = 0; i < 34; i++) {
    const x = 60 + r() * (W - 120), y0 = 520 + r() * 520, delay = r() * 2.6, speed = 95 + r() * 120, sz = 3 + r() * 7;
    const id = `sl${i}`;
    kids.push(grp(id, [
      ell(`${id}-glow`, 0, 0, sz * 4.2, sz * 4.2, GOLD, { opacity: 0.2, blendMode: "screen" }),
      ell(`${id}-core`, 0, 0, sz, sz, i % 5 === 0 ? "#ffffff" : "#ffe9b0"),
      line(`${id}-trail`, [[0, 0], [0, 70 + sz * 6]], GOLD, Math.max(1.5, sz * 0.35), { opacity: 0.25 }),
    ], { z: -14, transform: { x, y: y0 }, opacity: 0 }));
    const yEnd = 40 + r() * 220;
    tracks.push(scalarTrack(`${id}.y`, [{ t: 0, v: y0 }, { t: delay, v: y0 }, { t: dur, v: yEnd }] as never) as unknown as Track);
    tracks.push(scalarTrack(`${id}.x`, [{ t: 0, v: x }, { t: dur, v: x + Math.sin(i * 1.7) * 90 }] as never) as unknown as Track);
    tracks.push(scalarTrack(`${id}.opacity`, [{ t: 0, v: 0 }, { t: delay, v: 0 }, { t: delay + 0.35, v: 0.95 }, { t: dur * 0.85, v: 0.9 }, { t: dur, v: 0.55 }] as never) as unknown as Track);
    kids.push(ell(`${id}-end`, x + Math.sin(i * 1.7) * 90, yEnd, 2.4, 2.4, "#fff6d8", { z: -60, opacity: 0 }));
  }
  b.addNode(grp("stream", kids, { z: -14 }));
  // Particle stream for density.
  particles(b, "starStream", {
    kind: "rect", x: -40, y: H - 60, x2: W + 40, y2: H + 20, rate: 120, lifetime: [2.6, 4.4], speed: [180, 420],
    direction: -Math.PI / 2, spread: 0.45, gravity: -110, drag: 0.05, turbulence: 0.5,
    size: [2, 6], colors: [GOLD, "#ffe9b0", "#ffffff"], shape: "star", seed: "s8c-stars",
  }, { z: -12, opacity: 0.85 });
  // One star followed through the water surface.
  b.addNode(grp("leadStar", [
    ell("leadStar-glow", 0, 0, 42, 42, GOLD, { opacity: 0.3, blendMode: "screen" }),
    ell("leadStar-core", 0, 0, 7, 7, "#ffffff"),
    line("leadStar-trail", [[0, 0], [0, 120]], GOLD, 3, { opacity: 0.3 }),
  ], { z: 20, transform: { x: 960, y: 620 } }));
  tracks.push(scalarTrack("leadStar.y", [{ t: 0, v: 640 }, { t: 1.2, v: 560 }, { t: 5.8, v: 180 }, { t: 7.4, v: -20 }, { t: dur, v: -40 }] as never) as unknown as Track);
  tracks.push(scalarTrack("leadStar.x", [{ t: 0, v: 960 }, { t: 4.0, v: 900 }, { t: 7.4, v: 960 }, { t: dur, v: 960 }] as never) as unknown as Track);
  // Surface band brightening.
  b.addNode(grad("surfaceBloom", 0, 0, W, 160, [[0, "#e6f8ff"], [1, "#8fd8f5"]], { z: 22, opacity: 0.2 }));
  tracks.push(scalarTrack("surfaceBloom.opacity", [{ t: 0, v: 0.06 }, { t: 4.0, v: 0.2 }, { t: 7.4, v: 0.65 }, { t: dur, v: 0.78 }] as never) as unknown as Track);
  // Mira small below, watching them go.
  addCharacter(b, tracks, { id: "mira", kind: "mira", x: 960, y: 1080, dur, seed: 87, intensity: 0.4 });
  light(b, "riseBlue", { x: 960, y: 300, color: "#bfe9ff", intensity: 0.36, radius: 1100, mode: "screen" });
  light(b, "riseGold", { x: 960, y: 780, color: GOLD, intensity: 0.42, radius: 1000, mode: "screen" });
  addMist(b, tracks, dur, { y: 940, opacity: 0.1, color: "#ffe9b0", drift: 0 });
  void addUnderwaterCity; void addLantern; void addCompass;
}
