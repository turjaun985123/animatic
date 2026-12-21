// Underwater city, glass star globes, clockwork gears, boats and simple hands.
import type { SceneNode, Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { rng, rect, poly, ell, line, grp } from "./core.js";
import type { AnyBuilder } from "./core.js";
import { GOLD, WARM } from "./env.js";

export function globeNodes(id: string, x: number, y: number, r: number, bright: number): SceneNode[] {
  const core = bright <= 0.02 ? "#4b5563" : bright < 0.35 ? "#c9a45a" : "#ffe08a";
  return [
    ell(`${id}-glow`, x, y, r * 1.9, r * 1.9, GOLD, { opacity: 0.08 + bright * 0.24, blendMode: "screen" }),
    ell(`${id}-glass`, x, y, r, r, "#0c2740", { opacity: 0.55, stroke: "#9fd8ef", strokeWidth: Math.max(2, r * 0.055) }),
    ell(`${id}-glassHi`, x - r * 0.5, y - r * 0.62, r * 0.55, r * 0.35, "#dff4ff", { opacity: 0.12 }),
    line(`${id}-starH`, [[x - r * 0.32, y], [x + r * 0.32, y]], core, Math.max(1.5, r * 0.07), { opacity: 0.55 + bright * 0.4 }),
    line(`${id}-starV`, [[x, y - r * 0.32], [x, y + r * 0.32]], core, Math.max(1.5, r * 0.07), { opacity: 0.55 + bright * 0.4 }),
    ell(`${id}-core`, x, y, 2 + r * 0.14, 2 + r * 0.14, core, { opacity: 0.45 + bright * 0.55 }),
    line(`${id}-cap`, [[x - r * 0.35, y - r - r * 0.22], [x + r * 0.35, y - r - r * 0.22]], "#3c5670", Math.max(2, r * 0.06)),
    line(`${id}-cable`, [[x, y - r - r * 0.2], [x, y - r * 3.2]], "#2a4258", Math.max(1.5, r * 0.035), { opacity: 0.65 }),
  ];
}

export function addGlobes(b: AnyBuilder, items: Array<{ id: string; x: number; y: number; r: number; bright: number }>, z = -20): Record<string, string> {
  const kids: SceneNode[] = [];
  const ids: Record<string, string> = {};
  for (const it of items) {
    kids.push(...globeNodes(it.id, it.x, it.y, it.r, it.bright));
    ids[it.id] = it.id;
  }
  b.addNode(grp("globes", kids, { z }));
  return ids;
}

export function addGear(b: AnyBuilder, tracks: Track[], opts: {
  id: string; x: number; y: number; r: number; teeth?: number; dur: number; spin?: number;
  color?: string; stroke?: string; z?: number; opacity?: number; rotKeys?: Array<[number, number]>;
}): void {
  const n = opts.teeth ?? 12;
  const color = opts.color ?? "#132a3f", stroke = opts.stroke ?? "#39556f";
  const kids: SceneNode[] = [
    ell(`${opts.id}-body`, 0, 0, opts.r, opts.r, color, { stroke, strokeWidth: Math.max(3, opts.r * 0.045) }),
    ell(`${opts.id}-hub`, 0, 0, opts.r * 0.26, opts.r * 0.26, "#0b1c2c", { stroke, strokeWidth: Math.max(2, opts.r * 0.03) }),
    ell(`${opts.id}-hub2`, 0, 0, opts.r * 0.1, opts.r * 0.1, stroke),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    kids.push(line(`${opts.id}-spoke${i}`, [[Math.cos(a) * opts.r * 0.26, Math.sin(a) * opts.r * 0.26], [Math.cos(a) * opts.r * 0.9, Math.sin(a) * opts.r * 0.9]], stroke, Math.max(3, opts.r * 0.055), { opacity: 0.85 }));
  }
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, w = (Math.PI / n) * 0.55, r0 = opts.r * 0.94, r1 = opts.r * 1.12;
    const pts: Array<[number, number]> = [
      [Math.cos(a - w) * r0, Math.sin(a - w) * r0], [Math.cos(a - w * 0.7) * r1, Math.sin(a - w * 0.7) * r1],
      [Math.cos(a + w * 0.7) * r1, Math.sin(a + w * 0.7) * r1], [Math.cos(a + w) * r0, Math.sin(a + w) * r0],
    ];
    kids.push(poly(`${opts.id}-tooth${i}`, pts, color, { stroke, strokeWidth: Math.max(1.5, opts.r * 0.02) }));
  }
  b.addNode(grp(opts.id, kids, { z: opts.z ?? -18, opacity: opts.opacity ?? 1, transform: { x: opts.x, y: opts.y } }));
  if (opts.rotKeys) {
    tracks.push(scalarTrack(`${opts.id}.rot`, opts.rotKeys.map(([t, v]) => ({ t, v })) as never) as unknown as Track);
  } else if (opts.spin !== undefined) {
    tracks.push(scalarTrack(`${opts.id}.rot`, [{ t: 0, v: 0 }, { t: opts.dur, v: opts.spin, ease: "linear" }] as never) as unknown as Track);
  }
}

export function addUnderwaterCity(b: AnyBuilder, tracks: Track[], opts: { baseY?: number; seed?: string | number; dur: number; glow?: number } = { dur: 10 }): void {
  const r = rng(opts.seed ?? "city");
  const baseY = opts.baseY ?? 900;
  const kids: SceneNode[] = [];
  // Distant towers with domes and broken bridges.
  for (let i = 0; i < 13; i++) {
    const x = 60 + i * 148 + (r() - 0.5) * 50, h = 130 + r() * 260, w = 48 + r() * 60;
    kids.push(rect(`city-t${i}`, x, baseY - h, w, h + 120, "#0a2135", { opacity: 0.95 }));
    kids.push(ell(`city-d${i}`, x + w / 2, baseY - h, w * 0.52, w * 0.42, "#0c263e", { opacity: 0.95 }));
    kids.push(rect(`city-sh${i}`, x + w * 0.62, baseY - h, w * 0.38, h + 120, "#071728", { opacity: 0.6 }));
    for (let k = 0; k < 3; k++) {
      if (r() < 0.72) {
        const wx = x + w * (0.25 + r() * 0.5), wy = baseY - h + 24 + r() * Math.max(40, h - 80);
        kids.push(rect(`city-w${i}-${k}`, wx, wy, 7, 10, r() < 0.45 ? "#d8ae5e" : "#3f7fa0", { opacity: 0.55 }));
      }
    }
    if (i < 12) {
      const nx = 60 + (i + 1) * 148 + (r() - 0.5) * 50;
      const by = baseY - 80 - r() * 60;
      kids.push(line(`city-br${i}`, [[x + w, by], [nx, by + (r() - 0.5) * 30]], "#123049", 7, { opacity: 0.9 }));
    }
  }
  // Broken bridge arches in the midground.
  for (const [bx, bw] of [[320, 420], [1120, 500]] as const) {
    kids.push(poly(`city-arch${bx}`, [[bx, baseY - 30], [bx, baseY - 88], [bx + bw * 0.32, baseY - 112], [bx + bw * 0.5, baseY - 86], [bx + bw * 0.62, baseY - 108], [bx + bw, baseY - 80], [bx + bw, baseY - 30]], "#0c263d"));
  }
  b.addNode(grp("city", kids, { z: -50 }));
  // Distant slow gears behind the city.
  addGear(b, tracks, { id: "citygear1", x: 380, y: 690, r: 190, teeth: 16, dur: opts.dur, spin: 0.5, color: "#0d263b", stroke: "#21425c", z: -64, opacity: 0.7 });
  addGear(b, tracks, { id: "citygear2", x: 1500, y: 730, r: 250, teeth: 20, dur: opts.dur, spin: -0.38, color: "#0b2135", stroke: "#1d3b54", z: -65, opacity: 0.65 });
  addGear(b, tracks, { id: "citygear3", x: 1010, y: 760, r: 120, teeth: 12, dur: opts.dur, spin: 0.7, color: "#0e2a41", stroke: "#244764", z: -63, opacity: 0.6 });
}

export function addBoat(b: AnyBuilder, opts: { x: number; y: number; scale?: number; lit?: boolean; id: string; tilt?: number }): void {
  const s = opts.scale ?? 1;
  const kids: SceneNode[] = [
    poly(`${opts.id}-hull`, [[-110, 0], [-84, 44], [92, 44], [120, 0]], "#0a1525"),
    line(`${opts.id}-mast`, [[0, 0], [0, -150]], "#0e1d30", 7),
    line(`${opts.id}-boom`, [[0, -140], [86, -118]], "#0e1d30", 5),
    poly(`${opts.id}-sail`, [[6, -136], [74, -122], [54, -24], [8, -18]], "#152a40", { opacity: 0.85 }),
    line(`${opts.id}-rope`, [[-96, 4], [-30, -78]], "#516b82", 2, { opacity: 0.5 }),
  ];
  if (opts.lit) {
    kids.push(ell(`${opts.id}-glow`, 42, -12, 120, 100, WARM, { opacity: 0.2, blendMode: "screen" }));
    kids.push(ell(`${opts.id}-lamp`, 42, -12, 9, 10, "#ffe6a8"));
  }
  b.addNode(grp(opts.id, kids, { z: -28, transform: { x: opts.x, y: opts.y, scaleX: s, scaleY: s, rot: opts.tilt ?? 0 } }));
}

export function addHand(b: AnyBuilder, opts: {
  id: string; x: number; y: number; scale?: number; rot?: number; sleeve?: string; skin?: string; flip?: boolean; z?: number; opacity?: number;
}): void {
  const s = opts.scale ?? 1;
  const sleeve = opts.sleeve ?? "#f2c23e", skin = opts.skin ?? "#e9b58d";
  const fingers: SceneNode[] = [];
  for (let i = 0; i < 4; i++) {
    const fx = -48 + i * 32;
    fingers.push(grp(`${opts.id}-f${i}`, [
      ell(`${opts.id}-f${i}-a`, 0, -44, 15, 46, skin, { stroke: "#b98560", strokeWidth: 2 }),
    ], { transform: { x: fx, y: 6, rot: (i - 1.5) * 0.1 } }));
  }
  const kids: SceneNode[] = [
    poly(`${opts.id}-sleeve`, [[-132, 40], [132, 40], [118, 190], [-118, 190]], sleeve),
    rect(`${opts.id}-cuff`, -126, 26, 252, 28, sleeve === "#f2c23e" ? "#d9a92d" : "#16283f"),
    ...fingers,
    ell(`${opts.id}-thumb`, -88, 32, 17, 42, skin, { stroke: "#b98560", strokeWidth: 2 }),
    ell(`${opts.id}-palm`, 0, 32, 86, 46, skin, { stroke: "#b98560", strokeWidth: 2 }),
  ];
  b.addNode(grp(opts.id, kids, {
    z: opts.z ?? 16, opacity: opts.opacity ?? 1,
    transform: { x: opts.x, y: opts.y, scaleX: s * (opts.flip ? -1 : 1), scaleY: s, rot: opts.rot ?? 0 },
  }));
}
