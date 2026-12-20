import { mixHex, type FrameCharacter } from "@animatic/core";
import type { SkiaCtx } from "./skiaTypes.js";
import { limb, circle, ellipseAt, pathFromPoints } from "./drawHelpers.js";
import { craftInk, craftWidth } from "./craft.js";

/** Studio-only hair styles handled by the look renderer (legacy styles keep their original path). */
export const STUDIO_HAIR_STYLES = new Set(["bun", "curly", "long", "cap"]);

type Vec = { x: number; y: number };

export function hasAccessory(fc: FrameCharacter, id: string): boolean {
  const list = fc.params["accessories"];
  return Array.isArray(list) && (list as unknown[]).includes(id);
}
export function isStudioHair(fc: FrameCharacter): boolean {
  return STUDIO_HAIR_STYLES.has(String(fc.params["hairStyle"] ?? ""));
}
function add(a: Vec, b: Vec, k = 1): Vec { return { x: a.x + b.x * k, y: a.y + b.y * k }; }
function scale(a: Vec, k: number): Vec { return { x: a.x * k, y: a.y * k }; }
function norm(a: Vec): Vec { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; }

function hairArc(ctx: SkiaCtx, c: Vec, R: number, a0: number, fill: string, outer = 1.0, inner = 0.66, sweep = 4.1, line?: string, lw = 1.5): void {
  const pts: Vec[] = [];
  const start = a0 - sweep / 2;
  for (let i = 0; i <= 14; i++) { const a = start + (sweep * i) / 14; pts.push({ x: c.x + Math.cos(a) * R * outer, y: c.y + Math.sin(a) * R * outer }); }
  for (let i = 14; i >= 0; i--) { const a = start + (sweep * i) / 14; pts.push({ x: c.x + Math.cos(a) * R * inner, y: c.y + Math.sin(a) * R * inner }); }
  pathFromPoints(ctx, pts, true);
  ctx.fillStyle = fill; ctx.fill();
  if (line) { ctx.strokeStyle = line; ctx.lineWidth = craftWidth(lw); ctx.stroke(); }
}

/** Hair silhouettes drawn behind the head (bun knot, long side curtains, curls). */
export function drawStudioHairBack(ctx: SkiaCtx, fc: FrameCharacter, hairC: string, line: string): void {
  const style = String(fc.params["hairStyle"] ?? "");
  if (!STUDIO_HAIR_STYLES.has(style)) return;
  const { center, dir, right, radius: R } = fc.head;
  const angle = Math.atan2(right.y, right.x);
  if (style === "bun") {
    const knot = add(add(center, dir, R * 0.45), right, -R * 0.82);
    circle(ctx, knot, R * 0.46, hairC, line, Math.max(1.5, R * 0.05));
    circle(ctx, add(knot, right, R * 0.12), R * 0.2, mixHex(hairC, "#ffffff", 0.14));
  } else if (style === "long") {
    const back = add(center, dir, -R * 0.25);
    ellipseAt(ctx, back, R * 1.02, R * 1.12, angle, hairC, line, Math.max(1.5, R * 0.045));
    for (const side of [-1, 1]) {
      const curtain = add(add(center, right, side * R * 0.76), dir, -R * 0.72);
      ellipseAt(ctx, curtain, R * 0.42, R * 1.15, angle + side * 0.1, hairC, line, Math.max(1.5, R * 0.045));
    }
  } else if (style === "curly") {
    const puffs: Array<[number, number, number]> = [[-0.86, 0.16, 0.36], [-0.56, 0.58, 0.4], [0, 0.78, 0.42], [0.56, 0.58, 0.4], [0.86, 0.16, 0.36], [0, 0.12, 0.5]];
    for (const [rx, ry, rr] of puffs) {
      const c = { x: center.x + right.x * rx * R + dir.x * ry * R, y: center.y + right.y * rx * R + dir.y * ry * R };
      circle(ctx, c, R * rr, hairC, line, Math.max(1.5, R * 0.04));
    }
  } else if (style === "cap") {
    const back = add(center, dir, -R * 0.12);
    ellipseAt(ctx, back, R * 0.86, R * 0.7, angle, hairC, line, Math.max(1.5, R * 0.04));
  }
}

/** Studio hair foreground (arc/fringe/cap) + face dependents, drawn before facial features. */
export function drawStudioHairFront(ctx: SkiaCtx, fc: FrameCharacter, hairC: string, line: string): void {
  const style = String(fc.params["hairStyle"] ?? "");
  if (!STUDIO_HAIR_STYLES.has(style)) return;
  const { center, dir, right, radius: R } = fc.head;
  const a0 = Math.atan2(dir.y, dir.x);
  const angle = Math.atan2(right.y, right.x);
  if (style === "bun" || style === "long") {
    hairArc(ctx, center, R, a0, hairC, 1.0, 0.68, 4.1, line, Math.max(1.2, R * 0.03));
    if (style === "long") {
      const partA = add(center, dir, R * 0.98);
      const partB = add(center, dir, R * 0.52);
      limb(ctx, partA, partB, Math.max(1.2, R * 0.045), line);
    }
  } else if (style === "curly") {
    hairArc(ctx, center, R, a0, hairC, 1.0, 0.74, 4.3);
    const curls: Array<[number, number, number]> = [[-0.62, 0.62, 0.22], [-0.2, 0.76, 0.23], [0.24, 0.76, 0.23], [0.62, 0.6, 0.22]];
    for (const [rx, ry, rr] of curls) {
      const c = { x: center.x + right.x * rx * R + dir.x * ry * R, y: center.y + right.y * rx * R + dir.y * ry * R };
      circle(ctx, c, R * rr, hairC, line, Math.max(1.2, R * 0.035));
    }
  } else if (style === "cap") {
    const capC = add(add(center, dir, R * 0.78), right, -R * 0.05);
    const capColor = fc.colors["cap"] ?? fc.colors["accent"] ?? "#e11d48";
    ellipseAt(ctx, capC, R * 0.92, R * 0.36, angle, capColor, line, Math.max(1.5, R * 0.045));
    circle(ctx, add(capC, dir, R * 0.3), R * 0.09, mixHex(capColor, "#ffffff", 0.35));
    const brimC = add(add(center, dir, R * 0.54), right, R * 0.68);
    ellipseAt(ctx, brimC, R * 0.72, R * 0.14, angle, mixHex(capColor, "#000000", 0.22), line, Math.max(1.2, R * 0.035));
  }
}

/** Head silhouette: round (legacy circle), oval or chamfered square. Returns true when it drew a custom shape. */
export function drawStudioHeadShape(ctx: SkiaCtx, fc: FrameCharacter, skin: string, line: string, lw: number): boolean {
  const shape = fc.params["faceShape"];
  if (shape !== "oval" && shape !== "square") return false;
  const { center, dir, right, radius: R } = fc.head;
  const angle = Math.atan2(right.y, right.x);
  if (shape === "oval") {
    ellipseAt(ctx, center, R * 0.92, R * 1.09, angle, skin, line, lw);
    return true;
  }
  const outline: Array<[number, number]> = [
    [-0.9, -1.02], [0.9, -1.02], [1.02, -0.8], [1.02, 0.8], [0.9, 1.02], [-0.9, 1.02], [-1.02, 0.8], [-1.02, -0.8],
  ];
  const pts = outline.map(([x, y]) => ({ x: center.x + right.x * x * R + dir.x * y * R, y: center.y + right.y * x * R + dir.y * y * R }));
  pathFromPoints(ctx, pts, true);
  ctx.fillStyle = skin; ctx.fill();
  ctx.strokeStyle = line; ctx.lineWidth = craftWidth(lw); ctx.lineJoin = "round"; ctx.stroke();
  return true;
}

/** Bindi (forehead dot for saris/lehengas) — drawn with the face features. */
export function drawStudioBindi(ctx: SkiaCtx, fc: FrameCharacter): void {
  if (!hasAccessory(fc, "bindi")) return;
  const { center, dir, radius: R } = fc.head;
  const c = add(center, dir, R * 0.58);
  circle(ctx, c, Math.max(1.5, R * 0.08), fc.colors["bindi"] ?? "#dc2626", "rgba(0,0,0,0.25)", Math.max(1, R * 0.018));
}

/** Garment-specific layers drawn after the torso base: jacket lapels, hoodie, panjabi placket, dress sash. */
export function drawStudioGarment(ctx: SkiaCtx, fc: FrameCharacter): void {
  const outfit = String(fc.params["outfit"] ?? "shirt");
  if (outfit !== "jacket" && outfit !== "hoodie" && outfit !== "panjabi" && outfit !== "dress") return;
  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const hips = role("hips"), torso = role("torso");
  if (!hips || !torso) return;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const torsoW = (fc.params["torsoWidth"] as number) ?? fc.height * 0.2;
  const dirv = norm({ x: torso.tip.x - torso.origin.x, y: torso.tip.y - torso.origin.y });
  const perp = { x: -dirv.y, y: dirv.x };
  const len = Math.hypot(torso.tip.x - torso.origin.x, torso.tip.y - torso.origin.y) || 1;
  const p = (t: number, off: number): Vec => ({ x: torso.origin.x + dirv.x * len * t + perp.x * torsoW * off, y: torso.origin.y + dirv.y * len * t + perp.y * torsoW * off });
  const fillPoly = (pts: Vec[], fill: string, stroke?: string, lw = Math.max(1.2, limbW * 0.3)) => {
    pathFromPoints(ctx, pts, true); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = craftWidth(lw); ctx.stroke(); }
  };
  const outfitColor = fc.colors[outfit] ?? fc.colors["shirt"] ?? "#3b82f6";
  if (outfit === "jacket") {
    const inner = fc.colors["shirt"] ?? "#f8fafc";
    fillPoly([p(0.96, -0.2), p(0.96, 0.2), p(0.5, 0), p(0.04, 0.24), p(0.04, -0.24)], inner, line);
    // lapels fold out from the collar V
    fillPoly([p(0.95, -0.24), p(0.92, -0.52), p(0.5, -0.16), p(0.56, 0)], mixHex(outfitColor, "#ffffff", 0.16), line);
    fillPoly([p(0.95, 0.24), p(0.92, 0.52), p(0.5, 0.16), p(0.56, 0)], mixHex(outfitColor, "#ffffff", 0.16), line);
    for (const t of [0.36, 0.22, 0.08]) circle(ctx, p(t, 0.03), Math.max(1.2, limbW * 0.28), fc.colors["accent"] ?? "#f59e0b");
  } else if (outfit === "hoodie") {
    // hood bunched behind the neck + kangaroo pocket + drawstrings
    ellipseAt(ctx, add(torso.tip, dirv, -len * 0.04), torsoW * 0.56, limbW * 1.05, Math.atan2(perp.y, perp.x), mixHex(outfitColor, "#000000", 0.12), line, Math.max(1.4, limbW * 0.3));
    fillPoly([p(0.36, -0.34), p(0.36, 0.34), p(0.12, 0.42), p(0.12, -0.42)], mixHex(outfitColor, "#000000", 0.14), line);
    for (const side of [-1, 1]) {
      const a = p(0.92, side * 0.16);
      const b = p(0.62, side * 0.2);
      limb(ctx, a, b, Math.max(1.2, limbW * 0.24), fc.colors["accent"] ?? "#f8fafc");
      circle(ctx, b, Math.max(1.1, limbW * 0.2), fc.colors["accent"] ?? "#f8fafc");
    }
  } else if (outfit === "panjabi") {
    const placketColor = mixHex(outfitColor, "#000000", 0.22);
    limb(ctx, p(0.94, 0), p(0.16, 0), Math.max(1.5, limbW * 0.34), placketColor);
    for (const t of [0.78, 0.58, 0.38, 0.2]) circle(ctx, p(t, 0), Math.max(1.2, limbW * 0.26), fc.colors["accent"] ?? "#f59e0b", line, Math.max(0.8, limbW * 0.1));
  } else if (outfit === "dress") {
    const sash = fc.colors["accent"] ?? mixHex(outfitColor, "#000000", 0.32);
    fillPoly([p(0.14, -0.44), p(0.14, 0.44), p(0.02, 0.46), p(0.02, -0.46)], sash, line);
    circle(ctx, p(0.08, 0), Math.max(1.6, limbW * 0.36), mixHex(sash, "#ffffff", 0.25), line);
  }
}

/** Turban, earrings, necklace, scarf, apron and wristwatch overlays, called after the face is drawn. */
export function drawStudioAccessories(ctx: SkiaCtx, fc: FrameCharacter): void {
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const jewelry = fc.colors["jewelry"] ?? "#fbbf24";
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const torsoW = (fc.params["torsoWidth"] as number) ?? fc.height * 0.2;
  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const { center, dir, right, radius: R } = fc.head;
  const angle = Math.atan2(right.y, right.x);
  if (hasAccessory(fc, "turban")) {
    const turbanColor = fc.colors["turban"] ?? fc.colors["accent"] ?? "#f59e0b";
    const tc = add(center, dir, R * 0.92);
    ellipseAt(ctx, tc, R * 0.94, R * 0.36, angle, turbanColor, line, Math.max(1.5, R * 0.04));
    ellipseAt(ctx, add(tc, dir, -R * 0.14), R * 0.86, R * 0.22, angle, mixHex(turbanColor, "#000000", 0.16), line, Math.max(1.2, R * 0.03));
    ellipseAt(ctx, add(tc, dir, R * 0.14), R * 0.7, R * 0.2, angle, mixHex(turbanColor, "#ffffff", 0.18), line, Math.max(1.2, R * 0.03));
    circle(ctx, add(tc, dir, R * 0.04), Math.max(1.5, R * 0.11), fc.colors["accent"] ?? "#fde047", line, Math.max(1, R * 0.025));
  }
  if (hasAccessory(fc, "earrings")) {
    for (const side of [-1, 1]) {
      const ear = add(add(center, right, side * R * 0.96), dir, -R * 0.12);
      const drop = add(ear, dir, -R * 0.3);
      limb(ctx, ear, drop, Math.max(1.2, R * 0.045), jewelry);
      circle(ctx, drop, Math.max(1.8, R * 0.11), jewelry, line, Math.max(1, R * 0.022));
      circle(ctx, add(ear, dir, -R * 0.1), Math.max(1.2, R * 0.06), jewelry);
    }
  }
  const torso = role("torso"), hips = role("hips");
  if (torso && hips) {
    const dirv = norm({ x: torso.tip.x - torso.origin.x, y: torso.tip.y - torso.origin.y });
    const perp = { x: -dirv.y, y: dirv.x };
    const len = Math.hypot(torso.tip.x - torso.origin.x, torso.tip.y - torso.origin.y) || 1;
    const tp = (t: number, off: number): Vec => ({ x: torso.origin.x + dirv.x * len * t + perp.x * torsoW * off, y: torso.origin.y + dirv.y * len * t + perp.y * torsoW * off });
    if (hasAccessory(fc, "necklace")) {
      const base = tp(0.76, 0);
      const offs = [-0.36, -0.2, 0, 0.2, 0.36];
      for (const o of offs) {
        const drop = 0.16 * len * (1 - Math.abs(o) / 0.36);
        const pt = { x: base.x + perp.x * torsoW * o - dirv.x * drop, y: base.y + perp.y * torsoW * o - dirv.y * drop };
        circle(ctx, pt, Math.max(1.3, limbW * 0.3), jewelry, line, Math.max(0.8, limbW * 0.1));
      }
      const pendant = { x: base.x - dirv.x * 0.2 * len, y: base.y - dirv.y * 0.2 * len };
      circle(ctx, pendant, Math.max(2, limbW * 0.44), fc.colors["accent"] ?? "#ef4444", line, Math.max(0.8, limbW * 0.12));
    }
    if (hasAccessory(fc, "apron")) {
      const apronColor = fc.colors["apron"] ?? "#f8fafc";
      const pts = [tp(0.42, -0.3), tp(0.42, 0.3), tp(-0.62, 0.42), tp(-0.62, -0.42)];
      pathFromPoints(ctx, pts, true);
      ctx.fillStyle = apronColor; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.2, limbW * 0.3)); ctx.stroke();
      fillTie(ctx, tp(0.4, -0.3), tp(0.4, -0.56), line, limbW);
      fillTie(ctx, tp(0.4, 0.3), tp(0.4, 0.56), line, limbW);
    }
    if (hasAccessory(fc, "scarf")) {
      const scarfColor = fc.colors["scarf"] ?? fc.colors["accent"] ?? "#e11d48";
      const bandC = tp(0.92, 0);
      ellipseAt(ctx, bandC, torsoW * 0.46, limbW * 0.74, Math.atan2(perp.y, perp.x), scarfColor, line, Math.max(1.4, limbW * 0.3));
      const tail = [tp(0.9, 0.03), tp(0.9, 0.26), tp(0.14, 0.36), tp(0.1, 0.12)];
      pathFromPoints(ctx, tail, true);
      ctx.fillStyle = scarfColor; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.2, limbW * 0.28)); ctx.stroke();
      const stripe = [tp(0.52, 0.11), tp(0.52, 0.31), tp(0.44, 0.33), tp(0.44, 0.13)];
      pathFromPoints(ctx, stripe, true);
      ctx.fillStyle = mixHex(scarfColor, "#ffffff", 0.25); ctx.fill();
    }
  }
  if (hasAccessory(fc, "watch")) {
    for (const side of ["L", "R"] as const) {
      const hand = role(`hand_${side}`);
      if (!hand) continue;
      const bandC = add(hand.origin, norm({ x: hand.origin.x - (role(`forearm_${side}`)?.origin.x ?? hand.origin.x), y: hand.origin.y - (role(`forearm_${side}`)?.origin.y ?? hand.origin.y) }), -limbW * 0.4);
      circle(ctx, bandC, Math.max(1.8, limbW * 0.62), "#111827", line, Math.max(0.8, limbW * 0.16));
      circle(ctx, bandC, Math.max(1.1, limbW * 0.36), jewelry);
    }
  }
}
function fillTie(ctx: SkiaCtx, a: Vec, b: Vec, color: string, limbW: number): void {
  limb(ctx, a, b, Math.max(1.2, limbW * 0.26), color);
  void scale;
}
