// Environment helpers: sky, stars, clouds, mist, sea, waves, light shafts, rain.
import type { SceneNode, Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, grad, radial, grp, kf } from "./core.js";
import type { AnyBuilder } from "./core.js";

export const NIGHT = { top: "#040817", mid: "#0a1c38", bottom: "#123a5c" };
export const OCEAN = { top: "#0d2d4a", bottom: "#051322", horizon: 700 };
export const WARM = "#ffb347";
export const GOLD = "#ffd166";
export const BLUE = "#7dd3fc";

export function addSky(b: AnyBuilder, opts: { top?: string; mid?: string; bottom?: string; stars?: number; seed?: string | number; starTop?: number; starBottom?: number; id?: string } = {}): void {
  const id = opts.id ?? "sky";
  const top = opts.top ?? NIGHT.top, mid = opts.mid ?? NIGHT.mid, bottom = opts.bottom ?? NIGHT.bottom;
  b.addNode(grad(id, 0, 0, W, H, [[0, top], [0.52, mid], [1, bottom]], { z: -100 }));
  if (opts.stars && opts.stars > 0) {
    const r = rng(opts.seed ?? "stars");
    const children: SceneNode[] = [];
    const topY = opts.starTop ?? 20, botY = opts.starBottom ?? 620;
    for (let i = 0; i < opts.stars; i++) {
      const x = r() * W, y = topY + r() * (botY - topY);
      const rad = 1.1 + r() * 2.3;
      const warm = r() > 0.72;
      children.push(ell(`st${i}`, x, y, rad, rad, warm ? "#ffe9c7" : "#dbeafe", { opacity: 0.45 + r() * 0.55 }));
    }
    // A few brighter stars with a small cross flare.
    for (let i = 0; i < Math.max(4, Math.floor(opts.stars / 30)); i++) {
      const x = 60 + r() * (W - 120), y = topY + 20 + r() * (botY - topY - 40);
      children.push(ell(`stg${i}`, x, y, 9, 9, "#fff6d8", { opacity: 0.18 }));
      children.push(ell(`stc${i}`, x, y, 3.2, 3.2, "#ffffff", { opacity: 0.95 }));
      children.push(line(`stl1${i}`, [[x - 16, y], [x + 16, y]], "#ffffff", 1.4, { opacity: 0.55 }));
      children.push(line(`stl2${i}`, [[x, y - 16], [x, y + 16]], "#ffffff", 1.4, { opacity: 0.55 }));
    }
    b.addNode(grp(`${id}-stars`, children, { z: -95 }));
  }
}

export function addClouds(b: AnyBuilder, tracks: Track[], dur: number, opts: { id?: string; y?: number; seed?: string | number; color?: string; opacity?: number; drift?: number; count?: number } = {}): void {
  const id = opts.id ?? "clouds";
  const r = rng(opts.seed ?? id);
  const y0 = opts.y ?? 200;
  const children: SceneNode[] = [];
  const n = opts.count ?? 7;
  for (let i = 0; i < n; i++) {
    const cx = -150 + (i / Math.max(1, n - 1)) * (W + 300) + (r() - 0.5) * 140;
    const cy = y0 + (r() - 0.5) * 190;
    const rw = 220 + r() * 300, rh = 34 + r() * 36;
    children.push(ell(`cl${i}a`, cx, cy, rw, rh, opts.color ?? "#28415f"));
    children.push(ell(`cl${i}b`, cx - rw * 0.45, cy + rh * 0.45, rw * 0.6, rh * 0.75, opts.color ?? "#28415f"));
    children.push(ell(`cl${i}c`, cx + rw * 0.42, cy + rh * 0.5, rw * 0.55, rh * 0.65, opts.color ?? "#223a56"));
  }
  b.addNode(grp(id, children, { z: -90, opacity: opts.opacity ?? 0.32 }));
  tracks.push(scalarTrack(`${id}.x`, [{ t: 0, v: 0 }, { t: dur, v: opts.drift ?? -70 }] as never) as unknown as Track);
}

export function addMist(b: AnyBuilder, tracks: Track[], dur: number, opts: { id?: string; y?: number; color?: string; opacity?: number; drift?: number } = {}): void {
  const id = opts.id ?? "mist";
  const y = opts.y ?? 640;
  const children: SceneNode[] = [
    ell(`${id}-a`, W * 0.25, y, 620, 60, opts.color ?? "#a9c6da"),
    ell(`${id}-b`, W * 0.62, y + 30, 740, 70, opts.color ?? "#b9d2e3"),
    ell(`${id}-c`, W * 0.9, y - 10, 520, 52, opts.color ?? "#9bb9cf"),
  ];
  b.addNode(grp(id, children, { z: -70, opacity: opts.opacity ?? 0.14, blendMode: "screen" }));
  tracks.push(scalarTrack(`${id}.x`, [{ t: 0, v: 0 }, { t: dur, v: opts.drift ?? 90 }] as never) as unknown as Track);
}

function wavePoly(id: string, y: number, amp: number, wavelength: number, phase: number, fill: string, opacity: number, z: number): SceneNode {
  const pts: Array<[number, number]> = [[-240, H + 80]];
  for (let x = -240; x <= W + 240; x += 36) {
    const yy = y + Math.sin(x / wavelength + phase) * amp + Math.sin(x / (wavelength * 0.47) + phase * 1.6) * amp * 0.42;
    pts.push([x, yy]);
  }
  pts.push([W + 240, H + 80]);
  return poly(id, pts, fill, { z, opacity });
}

export function addSea(b: AnyBuilder, tracks: Track[], dur: number, opts: { horizon?: number; top?: string; bottom?: string; storm?: boolean; calm?: boolean; id?: string; slides?: boolean; foam?: string; baseH?: number } = {}): void {
  const id = opts.id ?? "sea";
  const hz = opts.horizon ?? 700;
  const storm = opts.storm ?? false, calm = opts.calm ?? false;
  b.addNode(grad(`${id}-base`, 0, hz - 40, W, H - hz + 40, [[0, opts.top ?? OCEAN.top], [0.55, "#0a2238"], [1, opts.bottom ?? OCEAN.bottom]], { z: -88 }));
  // Horizon glow line.
  b.addNode(rect(`${id}-haze`, 0, hz - 46, W, 46, storm ? "#1d3247" : "#2b5670", { z: -87, opacity: 0.45 }));
  const layers = [
    { y: hz + 25, amp: storm ? 34 : calm ? 9 : 16, wl: 240, phase: 0.4, fill: storm ? "#122c44" : "#12344f", op: 0.95, sp: 74, z: -84 },
    { y: hz + 105, amp: storm ? 46 : calm ? 12 : 22, wl: 300, phase: 2.1, fill: storm ? "#0e2439" : "#0e2b44", op: 0.95, sp: -96, z: -82 },
    { y: hz + 205, amp: storm ? 54 : calm ? 14 : 26, wl: 360, phase: 4.0, fill: storm ? "#0a1c2e" : "#0a2238", op: 0.98, sp: 122, z: -80 },
  ];
  layers.forEach((ly, i) => {
    if (ly.y > H + 80) return;
    const g = grp(`${id}-wave${i}`, [wavePoly(`${id}-wp${i}`, ly.y, ly.amp, ly.wl, ly.phase, ly.fill, ly.op, 0)], { z: ly.z });
    b.addNode(g);
    if (opts.slides !== false) tracks.push(scalarTrack(`${id}-wave${i}.x`, [{ t: 0, v: 0 }, { t: dur, v: ly.sp * (dur / 8) }] as never) as unknown as Track);
    // Foam crest hints.
    if (!calm) {
      const fp: Array<[number, number]> = [];
      for (let x = 80; x <= W - 80; x += 60) {
        const yy = ly.y - ly.amp * 0.82 + Math.sin(x / ly.wl + ly.phase) * ly.amp * 0.5;
        fp.push([x, yy]);
      }
      b.addNode(line(`${id}-foam${i}`, fp, opts.foam ?? "#a8cfe6", storm ? 3.2 : 2, { z: ly.z + 0.5, opacity: storm ? 0.42 : 0.22 }));
    }
  });
}

export function addLightShafts(b: AnyBuilder, tracks: Track[], dur: number, opts: { color?: string; opacity?: number; y0?: number; y1?: number; seed?: string | number } = {}): void {
  const r = rng(opts.seed ?? "shafts");
  const color = opts.color ?? "#7dd3fc";
  const y0 = opts.y0 ?? -20, y1 = opts.y1 ?? 1040;
  const kids: SceneNode[] = [];
  for (let i = 0; i < 6; i++) {
    const x = 120 + i * 310 + (r() - 0.5) * 120;
    const wTop = 70 + r() * 80, wBot = 220 + r() * 190;
    const dx = 60 + r() * 120;
    kids.push(poly(`sh${i}`, [[x, y0], [x + wTop, y0], [x + dx + wBot, y1], [x + dx - wBot * 0.25, y1]], color, { opacity: 0.25 + r() * 0.3, blendMode: "screen" }));
  }
  b.addNode(grp("shafts", kids, { z: -60, opacity: opts.opacity ?? 0.16, blendMode: "screen" }));
  tracks.push(scalarTrack("shafts.opacity", [{ t: 0, v: (opts.opacity ?? 0.16) * 0.75 }, { t: dur * 0.5, v: opts.opacity ?? 0.16 }, { t: dur, v: (opts.opacity ?? 0.16) * 0.9 }] as never) as unknown as Track);
}

export function addRain(b: AnyBuilder, opts: { rate?: number; seed?: string | number; opacity?: number; color?: string } = {}): void {
  const id = "rain";
  b.addNode({
    id, type: "particles", z: 30,
    emitter: {
      kind: "line", x: -160, y: -40, x2: W + 160, y2: -40,
      rate: opts.rate ?? 360, lifetime: [0.55, 0.95], speed: [420, 560],
      direction: Math.PI / 2 + 0.14, spread: 0.08, gravity: 520, drag: 0, turbulence: 0.05,
      size: [1.4, 2.6], colors: [opts.color ?? "#a5c8dd", "#cfe6f5"], shape: "rect", seed: opts.seed ?? "rain",
    },
    opacity: opts.opacity ?? 0.55,
  } as never);
}

export function addBubbles(b: AnyBuilder, opts: { rate?: number; seed?: string | number; opacity?: number; y?: number; rect?: boolean; size?: [number, number] } = {}): void {
  const emitter: Record<string, unknown> = {
    kind: opts.rect === false ? "point" : "rect",
    rate: opts.rate ?? 26, lifetime: [3.2, 7.5], speed: [24, 90],
    direction: -Math.PI / 2, spread: 0.9, gravity: -80, drag: 0.12, turbulence: 0.9,
    size: opts.size ?? [3, 10], colors: ["#bae6fd", "#e0f2fe", "#7dd3fc"], shape: "circle", seed: opts.seed ?? "bubbles",
  };
  if (opts.rect !== false) { emitter["x"] = -40; emitter["y"] = H - 120; emitter["x2"] = W + 40; emitter["y2"] = H + 20; }
  else { emitter["x"] = opts.y ? W / 2 : W / 2; emitter["y"] = opts.y ?? H - 80; }
  b.addNode({ id: "bubbles", type: "particles", z: 25, emitter, opacity: opts.opacity ?? 0.55 } as never);
}

export function addDust(b: AnyBuilder, opts: { rate?: number; seed?: string | number; opacity?: number; color?: string[]; y?: number } = {}): void {
  b.addNode({
    id: "dust", type: "particles", z: 26, opacity: opts.opacity ?? 0.4,
    emitter: {
      kind: "rect", x: 0, y: opts.y ?? 120, x2: W, y2: H - 80, rate: opts.rate ?? 22,
      lifetime: [4, 9], speed: [4, 18], spread: Math.PI * 2, gravity: -8, drag: 0.4, turbulence: 0.8,
      size: [1.5, 4], colors: opts.color ?? ["#e0f2fe", "#fef3c7"], shape: "circle", seed: opts.seed ?? "dust",
    },
  } as never);
}

export function addShootingStar(b: AnyBuilder, tracks: Track[], at: number, from: [number, number], to: [number, number], color = "#fff2c4"): void {
  const g = grp("shootstar", [
    ell("shootstar-glow", 0, 0, 10, 10, color, { opacity: 0.22 }),
    ell("shootstar-core", 0, 0, 3, 3, "#ffffff"),
    line("shootstar-tail", [[-58, 0], [0, 0]], color, 2.5, { opacity: 0.6 }),
  ], { z: -80, opacity: 0, transform: { x: from[0], y: from[1] } });
  b.addNode(g);
  void kf; void radial;
  const dur = 1.1;
  tracks.push(scalarTrack("shootstar.x", [{ t: Math.max(0, at), v: from[0] }, { t: at + dur, v: to[0] }] as never) as unknown as Track);
  tracks.push(scalarTrack("shootstar.y", [{ t: Math.max(0, at), v: from[1] }, { t: at + dur, v: to[1] }] as never) as unknown as Track);
  tracks.push(scalarTrack("shootstar.opacity", [{ t: Math.max(0, at - 0.02), v: 0 }, { t: at + 0.08, v: 0.95 }, { t: at + dur * 0.8, v: 0.9 }, { t: at + dur, v: 0 }] as never) as unknown as Track);
}
