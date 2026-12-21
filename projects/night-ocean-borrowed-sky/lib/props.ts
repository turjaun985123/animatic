// Story props: Pip (star-moth), brass star compass, oil lanterns.
import type { SceneNode, Track } from "@animatic/core";
import { scalarTrack, discreteTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, radial, grp, light } from "./core.js";
import type { AnyBuilder } from "./core.js";
import { GOLD, WARM } from "./env.js";

export function addPip(b: AnyBuilder, tracks: Track[], opts: {
  x: number; y: number; dur: number; scale?: number; at?: number; until?: number;
  opacityKeys?: Array<[number, number]>; path?: (t: number) => [number, number]; light?: boolean; lightIntensity?: number;
  dim?: number; bob?: number; seed?: number;
}): void {
  const s = opts.scale ?? 1;
  const at = opts.at ?? 0, until = opts.until ?? opts.dur;
  const kids: SceneNode[] = [
    ell("pip-glow", 0, 0, 54, 54, GOLD, { opacity: 0.34, blendMode: "screen" }),
    ell("pip-halo", 0, 0, 26, 26, "#fff1b8", { opacity: 0.35, blendMode: "screen" }),
    grp("pip-wingL", [ell("pip-wingL-a", -17, -4, 18, 8, "#fff1b8", { opacity: 0.62 }), line("pip-wingL-v", [[-4, 0], [-28, -6]], "#ffd166", 1.5, { opacity: 0.6 })], { transform: { x: -4, y: -4 } }),
    grp("pip-wingR", [ell("pip-wingR-a", 17, -4, 18, 8, "#fff1b8", { opacity: 0.62 }), line("pip-wingR-v", [[4, 0], [28, -6]], "#ffd166", 1.5, { opacity: 0.6 })], { transform: { x: 4, y: -4 } }),
    ell("pip-body", 0, 0, 6, 9, "#fffbe8"),
    ell("pip-core", 0, 0, 3.6, 4.4, "#ffffff"),
    line("pip-ant1", [[-2, -7], [-8, -16]], GOLD, 1.3, { opacity: 0.7 }),
    line("pip-ant2", [[2, -7], [8, -16]], GOLD, 1.3, { opacity: 0.7 }),
  ];
  b.addNode(grp("pip", kids, { z: 12, transform: { x: opts.x, y: opts.y, scaleX: s, scaleY: s }, opacity: 1 }));
  if (opts.opacityKeys) {
    tracks.push(scalarTrack("pip.opacity", opts.opacityKeys.map(([t, v]) => ({ t, v })) as never) as unknown as Track);
  } else {
    const keys: Array<{ t: number; v: number }> = [{ t: 0, v: 0 }];
    if (at > 0) keys.push({ t: Math.max(0, at - 0.15), v: 0 });
    keys.push({ t: at + 0.25, v: 0.95 });
    if (opts.dim !== undefined) keys.push({ t: at + (until - at) * 0.55, v: opts.dim }, { t: until - 0.2, v: 0.95 });
    keys.push({ t: Math.min(opts.dur, Math.max(at + 0.3, until)), v: 0.9 }, { t: Math.min(opts.dur, until + 0.2), v: 0 });
    tracks.push(scalarTrack("pip.opacity", keys as never) as unknown as Track);
  }
  // Position: optional path function or gentle hover bob.
  if (opts.path) {
    const xs: Array<{ t: number; v: number }> = [], ys: Array<{ t: number; v: number }> = [];
    const steps = Math.max(2, Math.ceil(opts.dur / 0.2));
    for (let i = 0; i <= steps; i++) {
      const t = (opts.dur * i) / steps;
      const [px, py] = opts.path(t);
      xs.push({ t, v: px }); ys.push({ t, v: py });
    }
    tracks.push(scalarTrack("pip.x", xs as never) as unknown as Track);
    tracks.push(scalarTrack("pip.y", ys as never) as unknown as Track);
  } else {
    const bob = opts.bob ?? 10;
    tracks.push(scalarTrack("pip.x", [{ t: 0, v: opts.x }, { t: opts.dur, v: opts.x }] as never) as unknown as Track);
    tracks.push(scalarTrack("pip.y", [
      { t: 0, v: opts.y }, { t: opts.dur * 0.25, v: opts.y - bob }, { t: opts.dur * 0.5, v: opts.y },
      { t: opts.dur * 0.75, v: opts.y + bob * 0.7 }, { t: opts.dur, v: opts.y },
    ] as never) as unknown as Track);
  }
  // Wing flutter (weakness makes the flap uneven).
  const wl: Array<{ t: number; v: number }> = [], wr: Array<{ t: number; v: number }> = [];
  const n = Math.ceil(opts.dur / 0.0625);
  for (let i = 0; i <= n; i++) {
    const t = (opts.dur * i) / n;
    const slow = opts.dim !== undefined ? 8.5 : 12;
    const amp = opts.dim !== undefined ? 0.42 : 0.58;
    const v = Math.sin(t * slow) * amp;
    wl.push({ t, v: -v }); wr.push({ t, v });
  }
  tracks.push(scalarTrack("pip-wingL.rot", wl as never) as unknown as Track);
  tracks.push(scalarTrack("pip-wingR.rot", wr as never) as unknown as Track);
  const glowBase = opts.dim !== undefined ? 0.2 : 0.34;
  tracks.push(scalarTrack("pip-glow.opacity", [
    { t: 0, v: glowBase }, { t: opts.dur * 0.3, v: glowBase * 1.3 }, { t: opts.dur * 0.6, v: glowBase },
    { t: opts.dur * 0.85, v: glowBase * 1.2 }, { t: opts.dur, v: glowBase },
  ] as never) as unknown as Track);
  if (opts.light !== false) {
    light(b, "pipLight", { x: opts.x, y: opts.y, color: GOLD, intensity: opts.lightIntensity ?? 0.42, radius: 460, mode: "screen" });
  }
  void discreteTrack;
}

export function addCompass(b: AnyBuilder, tracks: Track[], opts: {
  x: number; y: number; scale?: number; id?: string; needleKeys?: Array<[number, number]>;
  glow?: number; glowKeys?: Array<[number, number]>; z?: number; star?: boolean;
}): void {
  const id = opts.id ?? "compass";
  const s = opts.scale ?? 1;
  const gold = "#e2b24f", dark = "#111a2b", face = "#162338";
  const kids: SceneNode[] = [
    ell(`${id}-glow`, 0, 0, 170, 170, GOLD, { opacity: opts.glow ?? 0.16, blendMode: "screen" }),
    ell(`${id}-ring`, 0, 0, 108, 108, dark, { stroke: gold, strokeWidth: 12 }),
    ell(`${id}-rim`, 0, 0, 92, 92, face, { stroke: "#8f6b2b", strokeWidth: 4 }),
    ell(`${id}-inner`, 0, 0, 72, 72, "#0f1c30", { stroke: "rgba(226,178,79,0.45)", strokeWidth: 2 }),
    poly(`${id}-star`, [[0, -72], [15, -15], [72, 0], [15, 15], [0, 72], [-15, 15], [-72, 0], [-15, -15]], gold, { opacity: 0.92 }),
    ell(`${id}-hub`, 0, 0, 10, 10, "#2a2114", { stroke: gold, strokeWidth: 3 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kids.push(line(`${id}-tick${i}`, [[Math.sin(a) * 78, -Math.cos(a) * 78], [Math.sin(a) * 88, -Math.cos(a) * 88]], gold, 3, { opacity: 0.6 }));
  }
  const needle: SceneNode = poly(`${id}-needle`, [[0, -76], [6, 0], [0, 24], [-6, 0]], "#f2f4f8", { stroke: "#c81e1e", strokeWidth: 2 });
  const backNeedle: SceneNode = poly(`${id}-needleBack`, [[0, 76], [5, 0], [0, -24], [-5, 0]], "#c81e1e", { opacity: 0.85 });
  kids.push(grp(`${id}-needle`, [backNeedle, needle]));
  b.addNode(grp(id, kids, { z: opts.z ?? 14, transform: { x: opts.x, y: opts.y, scaleX: s, scaleY: s } }));
  if (opts.needleKeys) {
    tracks.push(scalarTrack(`${id}-needle.rot`, opts.needleKeys.map(([t, v]) => ({ t, v })) as never) as unknown as Track);
  }
  if (opts.glowKeys) {
    tracks.push(scalarTrack(`${id}-glow.opacity`, opts.glowKeys.map(([t, v]) => ({ t, v })) as never) as unknown as Track);
  }
  void radial;
}

export function addLantern(b: AnyBuilder, tracks: Track[], opts: {
  x: number; y: number; scale?: number; id?: string; litAt?: number; initial?: number; dur: number;
  glow?: number; z?: number; dipAt?: number;
}): void {
  const id = opts.id ?? "lantern";
  const s = opts.scale ?? 1;
  const kids: SceneNode[] = [
    line(`${id}-handle`, [[-24, -46], [-16, -64], [0, -70], [16, -64], [24, -46]], "#6d5a3d", 4),
    rect(`${id}-cap`, -26, -50, 52, 10, "#5b4a33"),
    rect(`${id}-glass`, -22, -42, 44, 64, "#2a2118", { stroke: "#7b633f", strokeWidth: 4 }),
    rect(`${id}-base`, -28, 22, 56, 10, "#5b4a33"),
  ];
  const flameKids: SceneNode[] = [
    ell(`${id}-glow`, 0, -12, 120, 140, WARM, { opacity: (opts.glow ?? 0.95) * 0.3, blendMode: "screen" }),
    ell(`${id}-glow2`, 0, -12, 56, 66, GOLD, { opacity: (opts.glow ?? 0.95) * 0.42, blendMode: "screen" }),
    ell(`${id}-flame`, 0, -10, 10, 20, "#ffb347"),
    ell(`${id}-flameCore`, 0, -8, 5, 11, "#fff3c4"),
  ];
  kids.push(grp(`${id}-flame`, flameKids, { transform: { x: 0, y: 0 }, opacity: opts.initial ?? 0 }));
  b.addNode(grp(id, kids, { z: opts.z ?? 14, transform: { x: opts.x, y: opts.y, scaleX: s, scaleY: s } }));
  const litAt = opts.litAt ?? 0;
  const init = opts.initial ?? 0;
  const keys: Array<{ t: number; v: number }> = [];
  if (init > 0) {
    keys.push({ t: 0, v: init }, { t: opts.dur * 0.4, v: init * 0.9 }, { t: opts.dur * 0.7, v: init }, { t: opts.dur, v: init * 0.92 });
  } else {
    keys.push({ t: 0, v: 0 }, { t: Math.max(0, litAt - 0.1), v: 0 }, { t: litAt + 0.35, v: 1 });
  }
  if (opts.dipAt !== undefined) {
    keys.push({ t: opts.dipAt, v: 0.95 }, { t: opts.dipAt + 0.28, v: 0.22 }, { t: opts.dipAt + 0.7, v: 0.9 }, { t: opts.dipAt + 0.95, v: 1 });
  }
  keys.sort((a, b) => a.t - b.t);
  tracks.push(scalarTrack(`${id}-flame.opacity`, keys as never) as unknown as Track);
  tracks.push(scalarTrack(`${id}-flame.rot`, [
    { t: 0, v: -0.05 }, { t: opts.dur * 0.2, v: 0.05 }, { t: opts.dur * 0.45, v: -0.04 },
    { t: opts.dur * 0.7, v: 0.06 }, { t: opts.dur, v: -0.02 },
  ] as never) as unknown as Track);
}

/** Small handheld key prop (the old lighthouse key). */
export function addKey(b: AnyBuilder, tracks: Track[], opts: { x: number; y: number; scale?: number; at: number; id?: string }): void {
  const id = opts.id ?? "key";
  const s = opts.scale ?? 1;
  const kids: SceneNode[] = [
    ell(`${id}-glow`, 0, 0, 60, 60, GOLD, { opacity: 0.2, blendMode: "screen" }),
    ell(`${id}-bow`, -24, 0, 18, 18, "none", { stroke: "#e2b24f", strokeWidth: 8 }),
    rect(`${id}-shaft`, -8, -6, 82, 12, "#e2b24f"),
    rect(`${id}-bit1`, 58, 6, 12, 22, "#e2b24f"),
    rect(`${id}-bit2`, 38, 6, 12, 16, "#e2b24f"),
  ];
  b.addNode(grp(id, kids, { z: 15, transform: { x: opts.x, y: opts.y, scaleX: s, scaleY: s }, opacity: 0 }));
  tracks.push(scalarTrack(`${id}.opacity`, [{ t: 0, v: 0 }, { t: Math.max(0, opts.at - 0.15), v: 0 }, { t: opts.at + 0.25, v: 1 }] as never) as unknown as Track);
  tracks.push(scalarTrack(`${id}.x`, [{ t: 0, v: opts.x + 60 }, { t: opts.at + 0.4, v: opts.x }] as never) as unknown as Track);
  tracks.push(scalarTrack(`${id}.y`, [{ t: 0, v: opts.y + 20 }, { t: opts.at + 0.4, v: opts.y }] as never) as unknown as Track);
}
