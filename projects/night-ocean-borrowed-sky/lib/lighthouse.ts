// Lighthouse, town, lanterns and cliff silhouettes.
import type { SceneNode, Track } from "@animatic/core";
import { scalarTrack } from "@animatic/core";
import { W, H, rng, rect, poly, ell, line, radial, grp, light } from "./core.js";
import type { AnyBuilder } from "./core.js";
import { WARM, GOLD, BLUE } from "./env.js";

export function addLighthouse(b: AnyBuilder, tracks: Track[], opts: {
  x: number; baseY: number; scale?: number; beam?: boolean; warm?: boolean; dur: number; id?: string;
  beamAngle0?: number; beamOpacity?: number; windowsLit?: boolean; showBase?: boolean; lightOn?: boolean;
}): void {
  const id = opts.id ?? "lh";
  const s = opts.scale ?? 1;
  const beam = opts.beam ?? true;
  const warm = opts.warm ?? false;
  const kids: SceneNode[] = [];
  if (opts.showBase !== false) {
    kids.push(poly("lh-rock", [[-300, 80], [-250, 24], [-160, -6], [-92, 0], [-64, 46], [50, 56], [120, 14], [220, 26], [330, 88], [330, 170], [-300, 170]], "#0a1424", { opacity: 1 }));
    kids.push(poly("lh-rock2", [[-130, 18], [-60, 0], [20, 26], [70, 82], [-170, 96]], "#0d1a2c", { opacity: 0.9 }));
  }
  kids.push(poly("lh-tower", [[-90, 0], [-54, -430], [-40, -472], [40, -472], [54, -430], [90, 0]], "#182a42"));
  kids.push(poly("lh-tower-shade", [[8, 0], [10, -430], [40, -472], [54, -430], [90, 0]], "#0f1d31", { opacity: 0.85 }));
  kids.push(poly("lh-tower-light", [[-90, 0], [-54, -430], [-40, -472], [-18, -472], [-34, -430], [-66, 0]], "#223a56", { opacity: 0.55 }));
  for (const [yy, ww] of [[-150, 78], [-300, 68]] as const) {
    kids.push(poly("lh-band" + String(yy), [[-ww, yy], [-ww + 5, yy - 26], [ww - 5, yy - 26], [ww, yy]], "#0f1d31", { opacity: 0.7 }));
  }
  // Windows: warm and lit in the final shots, otherwise dim blue.
  const winFill = warm || opts.windowsLit ? "#ffc96b" : "#1d3a57";
  kids.push(rect("lh-win1", -18, -382, 16, 26, winFill, { opacity: warm || opts.windowsLit ? 0.95 : 0.8 }));
  kids.push(rect("lh-win2", 4, -250, 15, 24, winFill, { opacity: warm || opts.windowsLit ? 0.9 : 0.75 }));
  kids.push(rect("lh-win3", -24, -118, 16, 24, winFill, { opacity: warm || opts.windowsLit ? 0.9 : 0.7 }));
  kids.push(rect("lh-door", -17, -62, 34, 62, warm ? "#3a2c1c" : "#091321"));
  // Gallery.
  kids.push(rect("lh-gallery", -68, -496, 136, 15, "#13233a"));
  kids.push(rect("lh-rail", -62, -522, 124, 5, "#1c334e"));
  for (const px of [-58, -29, 0, 29, 58]) kids.push(line("lh-post" + px, [[px, -519], [px, -494]], "#1c334e", 3));
  // Lantern room and roof.
  const lanternFill = warm ? "#ffd98a" : beam ? "#a6e0f8" : "#0b192b";
  kids.push(rect("lh-lantern", -42, -566, 84, 72, lanternFill, { stroke: "#0b1829", strokeWidth: 7 }));
  for (const px of [-21, 0, 21]) kids.push(line("lh-mullion" + px, [[px, -562], [px, -498]], "#0b1829", 4, { opacity: 0.8 }));
  kids.push(line("lh-mullionH", [[-39, -532], [39, -532]], "#0b1829", 4, { opacity: 0.7 }));
  kids.push(poly("lh-roof", [[-60, -566], [0, -620], [60, -566]], "#0f1e33"));
  kids.push(line("lh-finial", [[0, -620], [0, -650]], "#1a314b", 5));
  kids.push(ell("lh-finialBall", 0, -652, 5, 5, "#27435f"));
  // Lantern glow.
  const glowColor = warm ? "#ffb347" : beam ? BLUE : "#1a3048";
  kids.push(ell("lh-glow", 0, -530, warm ? 150 : beam ? 120 : 70, warm ? 120 : beam ? 95 : 55, glowColor, { opacity: warm ? 0.28 : beam ? 0.22 : 0.12 }));
  if (beam) {
    const beamKids: SceneNode[] = [
      poly("lh-beamR", [[0, -10], [1500, -260], [1500, 260], [0, 10]], BLUE, { opacity: 0.2, blendMode: "screen" }),
      poly("lh-beamRi", [[0, -4], [1050, -100], [1050, 100], [0, 4]], "#dff4ff", { opacity: 0.12, blendMode: "screen" }),
      poly("lh-beamL", [[0, -10], [-1300, -220], [-1300, 220], [0, 10]], BLUE, { opacity: 0.14, blendMode: "screen" }),
    ];
    kids.push(grp("lh-beam", beamKids, { transform: { x: 0, y: -530, rot: opts.beamAngle0 ?? -0.4 }, opacity: opts.beamOpacity ?? 0.85 }));
  }
  if (warm) kids.push(ell("lh-warm-halo", 0, -530, 380, 300, WARM, { opacity: 0.1, blendMode: "screen" }));
  b.addNode(grp(id, kids, { z: -40, transform: { x: opts.x, y: opts.baseY, scaleX: s, scaleY: s } }));
  void radial;
  if (beam) {
    const a0 = opts.beamAngle0 ?? -0.4;
    tracks.push(scalarTrack(`${id}-beam.rot`, [{ t: 0, v: a0 }, { t: opts.dur, v: a0 + Math.PI * 1.9, ease: "linear" }] as never) as unknown as Track);
    // Flicker of the unnatural beam.
    const op = opts.beamOpacity ?? 0.85;
    tracks.push(scalarTrack(`${id}-beam.opacity`, [
      { t: 0, v: op }, { t: opts.dur * 0.22, v: op * 0.8 }, { t: opts.dur * 0.25, v: op },
      { t: opts.dur * 0.55, v: op * 0.88 }, { t: opts.dur * 0.58, v: op * 0.6 }, { t: opts.dur * 0.62, v: op },
      { t: opts.dur, v: op * 0.9 },
    ] as never) as unknown as Track);
  }
  if (opts.lightOn !== false) {
    const lx = opts.x, ly = opts.baseY - 530 * s;
    if (warm) light(b, `${id}-light`, { x: lx, y: ly, color: WARM, intensity: 0.5, radius: 720 * s, mode: "screen" });
    else if (beam) light(b, `${id}-light`, { x: lx, y: ly, color: BLUE, intensity: 0.42, radius: 700 * s, mode: "screen" });
  }
}

export function addTown(b: AnyBuilder, opts: {
  id?: string; x0: number; x1: number; baseY: number; count?: number; seed?: string | number;
  litRatio?: number; scale?: number; z?: number; color?: string; roofColor?: string; winColor?: string;
}): void {
  const id = opts.id ?? "town";
  const r = rng(opts.seed ?? id);
  const n = opts.count ?? 14;
  const s = opts.scale ?? 1;
  const lit = opts.litRatio ?? 0.2;
  const kids: SceneNode[] = [];
  const span = opts.x1 - opts.x0;
  for (let i = 0; i < n; i++) {
    const cx = opts.x0 + span * ((i + 0.5) / n) + (r() - 0.5) * (span / n) * 0.45;
    const hw = (34 + r() * 34) * s, hh = (48 + r() * 74) * s;
    const base = opts.baseY + (r() - 0.5) * 10 * s;
    kids.push(rect(`${id}-b${i}`, cx - hw, base - hh, hw * 2, hh, opts.color ?? "#101d30"));
    kids.push(rect(`${id}-sh${i}`, cx + hw * 0.2, base - hh, hw * 0.8, hh, "#0a1424", { opacity: 0.7 }));
    kids.push(poly(`${id}-r${i}`, [[cx - hw - 8 * s, base - hh], [cx, base - hh - (18 + r() * 16) * s], [cx + hw + 8 * s, base - hh]], opts.roofColor ?? "#0b1728"));
    const cols = hw > 44 * s ? 2 : 1;
    for (let c = 0; c < cols; c++) {
      for (let row = 0; row < 2; row++) {
        const wx = cx - hw * 0.42 + c * hw * 0.46, wy = base - hh + (10 + row * 24) * s;
        const on = r() < lit;
        kids.push(rect(`${id}-w${i}-${c}-${row}`, wx, wy, 10 * s, 14 * s, on ? (opts.winColor ?? "#ffc566") : "#0a1626", { opacity: on ? 0.95 : 0.85 }));
        if (on) kids.push(ell(`${id}-wg${i}-${c}-${row}`, wx + 5 * s, wy + 7 * s, 20 * s, 20 * s, opts.winColor ?? "#ffb347", { opacity: 0.18, blendMode: "screen" }));
      }
    }
  }
  b.addNode(grp(id, kids, { z: opts.z ?? -55 }));
}

export function addLanternRow(b: AnyBuilder, tracks: Track[], opts: {
  id?: string; x0: number; x1: number; y: number; count?: number; seed?: string | number;
  start?: number; litAllAt?: number; litKeyTimes?: number[]; scale?: number; color?: string; z?: number; flicker?: boolean; dur?: number;
}): string[] {
  const id = opts.id ?? "lanterns";
  const r = rng(opts.seed ?? id);
  const n = opts.count ?? 14;
  const s = opts.scale ?? 1;
  const color = opts.color ?? GOLD;
  const ids: string[] = [];
  const kids: SceneNode[] = [];
  for (let i = 0; i < n; i++) {
    const x = opts.x0 + (opts.x1 - opts.x0) * (i / Math.max(1, n - 1)) + (r() - 0.5) * 18;
    const y = opts.y + (r() - 0.5) * 16 + Math.sin(i * 1.7) * 10;
    const lid = `${id}-l${i}`;
    ids.push(lid);
    kids.push(grp(lid, [
      ell(`${lid}-glow`, 0, 0, 46 * s, 46 * s, color, { opacity: 0.22, blendMode: "screen" }),
      ell(`${lid}-core`, 0, 0, 6 * s, 8 * s, "#fff3c4"),
    ], { transform: { x, y }, opacity: 0.05 }));
  }
  b.addNode(grp(id, kids, { z: opts.z ?? -30 }));
  ids.forEach((lid, i) => {
    let at = opts.start ?? 0;
    if (opts.litKeyTimes && opts.litKeyTimes.length) at = opts.litKeyTimes[Math.min(i, opts.litKeyTimes.length - 1)]!;
    if (opts.litAllAt !== undefined) at = opts.litAllAt;
    const keys: Array<{ t: number; v: number }> = [{ t: 0, v: 0.03 }, { t: Math.max(0, at - 0.15), v: 0.03 }, { t: at + 0.25, v: 1 }].filter((k) => opts.dur === undefined || k.t <= opts.dur);
    if (opts.flicker !== false) {
      keys.push({ t: at + 0.8, v: 0.82 }, { t: at + 1.15, v: 1 }, { t: at + 2.0, v: 0.9 }, { t: at + 2.4, v: 1 });
    }
    const clamped = opts.dur !== undefined ? keys.filter((k) => k.t <= opts.dur!).map((k) => ({ t: k.t, v: k.v })) : keys;
    tracks.push(scalarTrack(`${lid}.opacity`, clamped as never) as unknown as Track);
  });
  return ids;
}

export function addCliff(b: AnyBuilder, side: "L" | "R", opts: { top?: number; base?: number; reach?: number; color?: string; id?: string; z?: number; rough?: number } = {}): void {
  const id = opts.id ?? `cliff${side}`;
  const r = rng(opts.id ?? id);
  const reach = opts.reach ?? 420;
  const top = opts.top ?? 560, base = opts.base ?? H + 40;
  const sign = side === "L" ? 1 : -1;
  const x0 = side === "L" ? 0 : W;
  const pts: Array<[number, number]> = [[x0, top + 60], [x0 + sign * reach * 0.35, top + 20]];
  for (let i = 1; i <= 5; i++) {
    const px = x0 + sign * reach * (0.35 + i * 0.13);
    pts.push([px, top + 20 + i * ((base - top) / 10) + (r() - 0.5) * 46]);
  }
  pts.push([x0 + sign * reach * 0.92, base], [x0, base]);
  b.addNode(poly(id, pts, opts.color ?? "#081120", { z: opts.z ?? -35 }));
  void line;
}
