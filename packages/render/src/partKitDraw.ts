import { mixHex, type FrameCharacter, type FrameNode } from "@animatic/core";
import { mouthGeometry } from "@animatic/assets";
import type { SkiaCtx } from "./skiaTypes.js";
import { limb, circle, ellipseAt, pathFromPoints } from "./drawHelpers.js";
import { drawStudioGarment, drawStudioAccessories } from "./characterLook.js";
import { craftInk, craftWidth } from "./craft.js";

type V = { x: number; y: number };
const add = (a: V, b: V, k = 1): V => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const norm = (a: V): V => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const lerpV = (a: V, b: V, t: number): V => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Rotate vector v by radians (2D screen rotation). */
function rotV(v: V, a: number): V {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

function quadPts(a: V, c: V, b: V, steps = 12): V[] {
  const out: V[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, it = 1 - t;
    out.push({ x: it * it * a.x + 2 * it * t * c.x + t * t * b.x, y: it * it * a.y + 2 * it * t * c.y + t * t * b.y });
  }
  return out;
}

function strokePts(ctx: SkiaCtx, pts: V[], color: string, width: number): void {
  if (pts.length < 2) return;
  ctx.strokeStyle = color; ctx.lineWidth = craftWidth(width); ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  ctx.stroke();
}

function fillPoly(ctx: SkiaCtx, pts: V[], fill: string, stroke?: string, lw = 2): void {
  pathFromPoints(ctx, pts, true);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = craftWidth(lw); ctx.lineJoin = "round"; ctx.stroke(); }
}

function paramNum(fc: FrameCharacter, k: string, fallback: number): number {
  const v = fc.params[k]; return typeof v === "number" ? v : fallback;
}
function paramStr(fc: FrameCharacter, k: string, fallback: string): string {
  const v = fc.params[k]; return typeof v === "string" ? v : fallback;
}
function paramBool(fc: FrameCharacter, k: string, def: boolean): boolean {
  const v = fc.params[k]; return typeof v === "boolean" ? v : def;
}
function accHas(fc: FrameCharacter, id: string): boolean {
  const a = fc.params["accessories"]; return Array.isArray(a) && a.includes(id);
}

/** Draw an outlined rounded finger segment (line halo then skin/glove capsule). */
function fingerSeg(ctx: SkiaCtx, a: V, b: V, w: number, col: string, line: string): void {
  limb(ctx, a, b, w + Math.max(1.4, w * 0.34), line);
  limb(ctx, a, b, w, col);
}

/**
 * Clean parametric cartoon hand built on the FK hand bone (wrist = ha.origin, fingers extend along ha bone).
 * Supports: open, relaxed, fist, point, thumbsUp, peace, pinch, grip — with thumb anatomically on the inner hand side.
 */
export function drawPartHand(ctx: SkiaCtx, fc: FrameCharacter, side: "L" | "R", back: boolean): void {
  const hn = fc.roles[`hand_${side}`] ?? `hand_${side}`;
  const ha = fc.bones[hn];
  if (!ha) return;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const gloves = fc.params["gloves"] === true;
  const skin0 = gloves ? (fc.colors["glove"] ?? "#374151") : (fc.colors["skin"] ?? "#f2c29b");
  const skin = back ? mixHex(skin0, "#000000", 0.14) : skin0;
  const variant = paramStr(fc, "handVariant", "five");
  const pose = paramStr(fc, side === "L" ? "handPoseL" : "handPoseR", "relaxed");
  const palmMul = paramNum(fc, "palmWidth", 1);
  const wrist = ha.origin;
  const hd = norm(sub(ha.tip, ha.origin)); // wrist -> fingers direction
  const upPerp = { x: -hd.y, y: hd.x };   // perpendicular
  const tDir = mulV(upPerp, side === "L" ? -1 : 1); // thumb points toward torso (inner side)
  const palmLen = limbW * 1.42;
  const palmW = limbW * 0.92 * palmMul;   // half-width-ish -> total palm width = 2*palmW
  const lw = Math.max(1.2, limbW * 0.14);

  if (variant === "mitten") {
    const thumbPos = add(add(wrist, hd, palmLen * 0.42), tDir, palmW * 0.78);
    fingerSeg(ctx, thumbPos, add(add(thumbPos, hd, palmW * 0.45), tDir, palmW * 0.52), limbW * 0.55, skin, line);
    const c = add(wrist, hd, palmLen * 0.62);
    ellipseAt(ctx, c, palmW * 0.98, palmLen * 0.72, Math.atan2(hd.y, hd.x) - Math.PI / 2, skin, line, lw * 1.1);
    return;
  }

  const knuckle = add(wrist, hd, palmLen);
  const fw = limbW * 0.46;

  const drawCurledKnuckles = (count: number, uStart: number, lift = 0) => {
    for (let i = 0; i < count; i++) {
      const lat = (uStart + i * 0.46) * palmW;
      const p = add(add(knuckle, hd, -palmLen * (0.16 + lift * 0.2)), tDir, lat);
      fingerSeg(ctx, add(p, hd, -fw * 0.35), add(p, hd, fw * 0.45), fw * 1.12, skin, line);
    }
  };

  if (pose === "open" || pose === "relaxed") {
    const lenMul = [0.95, 1.08, 0.98, 0.76];
    const bendMul = pose === "relaxed" ? [0.14, 0.1, 0.16, 0.24] : [0.03, 0.0, 0.03, 0.05];
    const fanDeg = pose === "open" ? [-0.18, -0.05, 0.08, 0.22] : [-0.1, -0.03, 0.04, 0.1];
    for (let i = 3; i >= 0; i--) {
      const lat = (-0.66 + i * 0.44) * palmW;
      const base = add(add(knuckle, hd, -fw * 0.35), tDir, lat);
      const dir1 = norm(add(rotV(hd, fanDeg[i]! * (side === "L" ? 1 : -1)), hd, bendMul[i]! * 0.3));
      const totalLen = fw * 3.15 * lenMul[i]!;
      const tip = add(base, dir1, totalLen);
      fingerSeg(ctx, base, tip, fw, skin, line);
    }
    // Open thumb fanning outward from inner palm side
    const tBase = add(add(wrist, hd, palmLen * 0.32), tDir, palmW * 0.68);
    const tMid = add(add(tBase, hd, palmW * 0.5), tDir, palmW * 0.72);
    const tTip = add(add(tMid, hd, palmW * 0.55), tDir, palmW * 0.42);
    fingerSeg(ctx, tBase, tMid, fw * 1.12, skin, line);
    fingerSeg(ctx, tMid, tTip, fw, skin, line);
    return;
  }

  if (pose === "point") {
    // Palm body first
    fillPoly(ctx, [add(wrist, tDir, -palmW * 0.75), add(wrist, tDir, palmW * 0.75), add(knuckle, tDir, palmW * 0.7), add(knuckle, tDir, -palmW * 0.7)], skin, line, lw);
    // Index finger extended cleanly toward tip on inner thumb side; 3 curled knuckles on outer side
    const idxBase = add(add(knuckle, hd, -fw * 0.3), tDir, -0.52 * palmW);
    const idxTip = add(idxBase, hd, fw * 3.2);
    fingerSeg(ctx, idxBase, idxTip, fw * 1.04, skin, line);
    drawCurledKnuckles(3, 0.0, 0.25);
    const tA = add(add(wrist, hd, palmLen * 0.48), tDir, palmW * 0.62);
    fingerSeg(ctx, tA, add(add(tA, hd, palmW * 0.45), tDir, -palmW * 0.65), fw * 1.05, skin, line);
    return;
  }

  if (pose === "thumbsUp") {
    // Fist block + big upright thumb pointing back along -hd (upward relative to hanging forearm)
    const fistC = add(wrist, hd, palmLen * 0.58);
    const fwHalf = palmW * 1.0;
    const fPts = [
      add(add(wrist, tDir, -fwHalf), hd, fw * 0.2), add(add(wrist, tDir, fwHalf), hd, fw * 0.2),
      add(add(wrist, tDir, fwHalf * 1.12), hd, palmLen * 1.08), add(add(wrist, tDir, -fwHalf * 1.05), hd, palmLen * 1.05),
    ];
    void fistC;
    fillPoly(ctx, fPts, skin, line, lw * 1.1);
    // Knuckle separator lines on front of fist
    for (let i = 0; i < 3; i++) {
      const off = (-0.4 + i * 0.4) * palmW;
      strokePts(ctx, [add(fistBase(0), tDir, off), add(fistBase(1), tDir, off)], line, lw * 0.85);
    }
    // Thumb extends upward along -hd from inner thumb side of fist
    const tRoot = add(add(wrist, hd, palmLen * 0.62), tDir, palmW * 0.85);
    const tTip = add(add(tRoot, hd, -palmLen * 1.95), tDir, palmW * 0.34);
    const tMid = lerpV(tRoot, tTip, 0.52);
    fingerSeg(ctx, tRoot, tMid, fw * 1.35, skin, line);
    fingerSeg(ctx, tMid, tTip, fw * 1.2, skin, line);
    return;

    function fistBase(i: number): V { return i === 0 ? add(wrist, hd, palmLen * 0.42) : add(wrist, hd, palmLen * 1.12); }
  }

  if (pose === "peace") {
    fillPoly(ctx, [add(wrist, tDir, -palmW * 0.68), add(wrist, tDir, palmW * 0.68), add(knuckle, tDir, palmW * 0.68), add(knuckle, tDir, -palmW * 0.68)], skin, line, lw);
    // V sign: index & middle extended in two clean prongs; ring/pinky curled below
    const pIdx = add(add(knuckle, hd, -fw * 0.4), tDir, -0.36 * palmW);
    const pMid = add(add(knuckle, hd, -fw * 0.4), tDir, 0.3 * palmW);
    const iTip2 = add(pIdx, rotV(hd, -0.26 * (side === "L" ? 1 : -1)), fw * 3.8);
    const iTip = add(pMid, rotV(hd, 0.24 * (side === "L" ? 1 : -1)), fw * 3.9);
    fingerSeg(ctx, pIdx, iTip2, fw, skin, line);
    fingerSeg(ctx, pMid, iTip, fw, skin, line);
    drawCurledKnuckles(2, 0.55, 0.3);
    const tA = add(add(wrist, hd, palmLen * 0.5), tDir, palmW * 0.62);
    fingerSeg(ctx, tA, add(add(tA, hd, palmW * 0.5), tDir, -palmW * 0.95), fw, skin, line);
    return;
  }

  if (pose === "pinch") {
    fillPoly(ctx, [add(wrist, tDir, -palmW * 0.66), add(wrist, tDir, palmW * 0.66), add(knuckle, tDir, palmW * 0.66), add(knuckle, tDir, -palmW * 0.66)], skin, line, lw);
    const iBase = add(add(knuckle, hd, -fw * 0.3), tDir, -0.56 * palmW);
    const pinchPoint = add(wrist, hd, palmLen * 1.55);
    fingerSeg(ctx, iBase, pinchPoint, fw, skin, line);
    for (let j = 0; j < 3; j++) {
      const b = add(add(knuckle, hd, 0), tDir, (0.08 + j * 0.42) * palmW);
      fingerSeg(ctx, b, add(b, hd, fw * 0.85), fw, skin, line);
    }
    const tBase = add(add(wrist, hd, palmLen * 0.36), tDir, palmW * 0.75);
    const tMid = add(add(tBase, hd, palmW * 0.55), tDir, palmW * 0.28);
    fingerSeg(ctx, tBase, tMid, fw * 1.2, skin, line);
    fingerSeg(ctx, tMid, pinchPoint, fw * 1.05, skin, line);
    return;
  }

  // fist / grip: clean rounded fist block with 4 knuckle bars and thumb wrap
  const body = [
    add(wrist, tDir, -palmW * 0.88), add(wrist, tDir, palmW * 0.88),
    add(knuckle, tDir, palmW * 0.98), add(knuckle, tDir, -palmW * 0.98),
  ];
  fillPoly(ctx, body, skin, line, lw * 1.1);
  for (let i = 0; i < 4; i++) {
    const lat = (-0.66 + i * 0.44) * palmW;
    const pA = add(add(knuckle, hd, -palmLen * 0.28), tDir, lat);
    const pB = add(add(knuckle, hd, palmLen * 0.18), tDir, lat);
    fingerSeg(ctx, pA, pB, fw * 1.08, skin, line);
  }
  const tA = add(add(wrist, hd, palmLen * 0.4), tDir, palmW * 0.95);
  fingerSeg(ctx, tA, add(add(tA, hd, palmW * 0.85), tDir, -palmW * 1.25), fw * 1.05, skin, line);
}

function mulV(a: V, k: number): V { return { x: a.x * k, y: a.y * k }; }

function drawCuff(ctx: SkiaCtx, cuffPos: V, alongDir: V, width: number, cuffStyle: string, fc: FrameCharacter, sleeveCol: string, back: boolean): void {
  if (cuffStyle === "none") return;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const a = add(cuffPos, alongDir, -width * 0.24), b = add(cuffPos, alongDir, width * 0.24);
  if (cuffStyle === "rolled") {
    limb(ctx, a, b, width * 1.3, line);
    limb(ctx, a, b, width * 1.05, back ? mixHex(sleeveCol, "#000000", 0.08) : mixHex(sleeveCol, "#ffffff", 0.26));
  } else if (cuffStyle === "wristband") {
    limb(ctx, a, b, width * 1.24, line);
    limb(ctx, a, b, width * 0.96, fc.colors["accent"] ?? "#f59e0b");
  } else {
    const col = cuffStyle === "cuff" ? mixHex(sleeveCol, "#ffffff", 0.5) : sleeveCol;
    limb(ctx, a, b, width * 1.18, line);
    limb(ctx, a, b, width * 0.92, col);
    if (cuffStyle === "buttoned") circle(ctx, cuffPos, Math.max(1.4, width * 0.12), fc.colors["accent"] ?? "#f59e0b", line, 1);
  }
}

function drawArm(ctx: SkiaCtx, fc: FrameCharacter, side: "L" | "R", back: boolean): void {
  const role = (r: string) => fc.bones[fc.roles[r] ?? r] ?? fc.bones[r];
  const up = role(`upperArm_${side}`), fo = role(`forearm_${side}`), ha = role(`hand_${side}`);
  if (!up || !fo || !ha) return;
  const outfit = paramStr(fc, "outfit", "shirt");
  const sleeveColBase = fc.colors[outfit] ?? fc.colors["shirt"] ?? "#3b82f6";
  const sleeveCol = back ? mixHex(sleeveColBase, "#000000", 0.16) : sleeveColBase;
  const skinBase = fc.colors["skin"] ?? "#f2c29b";
  const skin = back ? mixHex(skinBase, "#000000", 0.14) : skinBase;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const sleeve = paramStr(fc, "sleeveLength", "threeQuarter");
  const sh = up.origin, el = fo.origin, wr = ha.origin;
  const armW = limbW * 1.18;

  if (sleeve === "short") {
    const cut = lerpV(sh, el, 0.56);
    limb(ctx, sh, cut, armW * 1.1, sleeveCol, true);
    drawCuff(ctx, cut, norm(sub(el, sh)), armW, paramStr(fc, "cuffStyle", "none"), fc, sleeveCol, back);
    limb(ctx, cut, el, limbW * 0.94, skin, true);
    limb(ctx, el, wr, limbW * 0.9, skin, true);
  } else {
    const frac = sleeve === "long" ? 0.88 : 0.44;
    const end = lerpV(el, wr, frac);
    limb(ctx, sh, el, armW, sleeveCol, true);
    limb(ctx, el, end, armW * 0.92, sleeveCol, true);
    limb(ctx, end, wr, limbW * 0.86, skin, true);
    drawCuff(ctx, end, norm(sub(wr, el)), armW * 0.92, paramStr(fc, "cuffStyle", "none"), fc, sleeveCol, back);
  }
  drawPartHand(ctx, fc, side, back);
}

/** Ground-aligned shoe/foot (drawn in screen-aligned coords with horizontal facing flip, sole flat on ground). */
function drawFoot(ctx: SkiaCtx, fc: FrameCharacter, side: "L" | "R", back: boolean): void {
  const role = (r: string) => fc.bones[fc.roles[r] ?? r] ?? fc.bones[r];
  const ft = role(`foot_${side}`);
  if (!ft) return;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const style = paramStr(fc, "footStyle", "shoe");
  const footScale = paramNum(fc, "footScale", 1);
  const A = ft.origin; // ankle at ground line (fc.root.y)
  const faceSign = fc.flipX ? -1 : 1;
  const shoeLen = limbW * 1.72 * footScale; // ~30px shoe — neat on side-by-side feet
  const h = limbW * 0.92 * footScale;       // ~15px shoe height above ground
  const shoe0 = fc.colors["shoe"] ?? "#1f2937";
  const shoe = back ? mixHex(shoe0, "#000000", 0.18) : shoe0;
  const skin = back ? mixHex(fc.colors["skin"] ?? "#f2c29b", "#000000", 0.14) : (fc.colors["skin"] ?? "#f2c29b");
  const lw = Math.max(1.2, limbW * 0.11);
  const heelX = -shoeLen * 0.44;

  ctx.save();
  ctx.translate(A.x + (side === "L" ? -2.5 : 2.5), A.y);
  ctx.scale(faceSign, 1);

  if (style === "barefoot") {
    fillPoly(ctx, quadPts({ x: heelX, y: -h * 0.45 }, { x: shoeLen * 0.3, y: -h * 0.6 }, { x: shoeLen * 0.9, y: -h * 0.15 }, 8).concat([{ x: shoeLen * 0.95, y: 0 }, { x: heelX, y: 0 }]), skin, line, lw);
  } else if (style === "sandal") {
    ellipseAt(ctx, { x: shoeLen * 0.2, y: -h * 0.35 }, shoeLen * 0.56, h * 0.42, 0, skin, line, lw);
    fillPoly(ctx, [{ x: heelX, y: -h * 0.2 }, { x: shoeLen * 0.92, y: -h * 0.2 }, { x: shoeLen * 0.92, y: 0 }, { x: heelX, y: 0 }], shoe, line, lw);
    strokePts(ctx, [{ x: -shoeLen * 0.02, y: -h * 0.5 }, { x: shoeLen * 0.22, y: -h * 0.14 }], shoe, limbW * 0.32);
    strokePts(ctx, [{ x: shoeLen * 0.42, y: -h * 0.45 }, { x: shoeLen * 0.6, y: -h * 0.14 }], shoe, limbW * 0.28);
  } else if (style === "sneaker") {
    // Colored rounded upper
    fillPoly(ctx, [
      { x: heelX, y: -h * 0.26 }, { x: heelX + 1, y: -h * 0.98 }, { x: shoeLen * 0.26, y: -h * 1.0 },
      { x: shoeLen * 0.62, y: -h * 0.62 }, { x: shoeLen * 0.98, y: -h * 0.32 }, { x: shoeLen * 1.0, y: -h * 0.26 },
    ], shoe, line, lw);
    // White sole strip (thin, distinct from background)
    fillPoly(ctx, [{ x: heelX - 1, y: -h * 0.32 }, { x: shoeLen * 1.04, y: -h * 0.32 }, { x: shoeLen * 1.04, y: 0 }, { x: heelX - 1, y: 0 }], "#e2e8f0", line, lw);
    strokePts(ctx, [{ x: shoeLen * 0.05, y: -h * 0.72 }, { x: shoeLen * 0.36, y: -h * 0.58 }], "#ffffff", Math.max(1.2, limbW * 0.14));
    strokePts(ctx, [{ x: heelX * 0.9, y: -h * 0.8 }, { x: shoeLen * 0.14, y: -h * 0.78 }], fc.colors["accent"] ?? "#ef4444", limbW * 0.22);
  } else if (style === "boot") {
    fillPoly(ctx, [
      { x: heelX, y: -h * 2.1 }, { x: shoeLen * 0.28, y: -h * 2.05 }, { x: shoeLen * 0.32, y: -h * 0.95 },
      { x: shoeLen * 0.96, y: -h * 0.55 }, { x: shoeLen * 1.0, y: 0 }, { x: heelX, y: 0 },
    ], shoe, line, lw);
    strokePts(ctx, [{ x: heelX, y: -h * 0.05 }, { x: shoeLen, y: -h * 0.05 }], mixHex(shoe, "#000000", 0.6), h * 0.2);
    strokePts(ctx, [{ x: heelX + 2, y: -h * 1.9 }, { x: shoeLen * 0.26, y: -h * 1.85 }], fc.colors["accent"] ?? mixHex(shoe, "#ffffff", 0.35), limbW * 0.2);
  } else {
    // shoe / loafer
    fillPoly(ctx, [
      { x: heelX, y: -h * 0.9 }, { x: shoeLen * 0.3, y: -h * 0.92 },
      { x: shoeLen * 0.68, y: -h * 0.58 }, { x: shoeLen * 1.02, y: -h * 0.24 },
      { x: shoeLen * 1.02, y: 0 }, { x: heelX, y: 0 },
    ], shoe, line, lw);
    strokePts(ctx, [{ x: heelX, y: -h * 0.05 }, { x: shoeLen, y: -h * 0.05 }], mixHex(shoe, "#000000", 0.5), h * 0.12);
    if (style === "loafer") strokePts(ctx, [{ x: shoeLen * 0.12, y: -h * 0.62 }, { x: shoeLen * 0.38, y: -h * 0.52 }], mixHex(shoe, "#ffffff", 0.28), limbW * 0.16);
  }
  ctx.restore();
}

function drawLegSide(ctx: SkiaCtx, fc: FrameCharacter, side: "L" | "R", back: boolean): void {
  const role = (r: string) => fc.bones[fc.roles[r] ?? r] ?? fc.bones[r];
  const th = role(`thigh_${side}`), sh = role(`shin_${side}`), ft = role(`foot_${side}`);
  if (!th || !sh || !ft) return;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const fit = paramStr(fc, "trouserFit", "regular");
  const pants0 = fc.colors["pants"] ?? "#374151";
  const pants = back ? mixHex(pants0, "#000000", 0.12) : pants0;
  const mult = fit === "slim" ? [1.4, 1.15] : fit === "loose" ? [1.95, 1.8] : fit === "cuffed" ? [1.62, 1.42] : [1.62, 1.36];
  const thighW = limbW * mult[0]!, calfW = limbW * mult[1]!;
  const hip = th.origin, knee = sh.origin, ankle = ft.origin;
  const hem = lerpV(knee, ankle, 0.95);
  limb(ctx, hip, knee, thighW, pants, true);
  limb(ctx, knee, hem, calfW, pants, true);
  if (paramBool(fc, "legCrease", true)) {
    limb(ctx, lerpV(hip, knee, 0.25), lerpV(knee, hem, 0.85), Math.max(1, limbW * 0.1), mixHex(pants, "#ffffff", 0.14));
  }
  if (fit === "cuffed") limb(ctx, lerpV(knee, ankle, 0.82), lerpV(knee, ankle, 0.93), calfW * 1.1, mixHex(pants, "#ffffff", 0.18));
}

export function drawPartMouth(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean, mc: V, right: V, fore: number): void {
  const R = fc.head.radius;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const style = paramStr(fc, "mouthStyle", "soft");
  const widthMul = paramNum(fc, "mouthWidthMul", 1);
  const thickness = paramNum(fc, "lipThickness", 0.3);
  const corner = paramStr(fc, "mouthCorner", "neutral");
  const lipCol = fc.colors["lip"] ?? "#8e3d46";
  const geo = mouthGeometry(fc.mouth.viseme, fc.mouthSet);

  const jaw = hasJawTrack ? Math.max(geo.openH * 0.78, fc.mouth.jaw) : geo.openH;
  const lipW = hasJawTrack ? fc.mouth.lipWidth : (0.35 + (geo.widthMul - 0.35) / 0.65 * 0.65);
  const round = hasJawTrack ? fc.mouth.lipRound : geo.round;
  const teeth = Math.max(hasJawTrack ? fc.mouth.teeth : 0, geo.teeth);
  const auM = fc.au ?? {};
  const jawEff = Math.max(0, jaw * (1 - (auM["lipPress"] ?? 0) * 0.65));

  const wMul = style === "wide" ? 1.2 : style === "pout" ? 0.88 : style === "thin" ? 0.88 : 1;
  const w = R * (0.24 + lipW * 0.46) * widthMul * wMul * Math.max(0.28, fore);
  const rot = Math.atan2(right.y, right.x);
  const isClosed = geo.closed && jaw < 0.09;

  ctx.save();
  ctx.translate(mc.x, mc.y);
  ctx.rotate(rot);

  if (isClosed) {
    const baseCurve = corner === "smile" ? -R * 0.09 : corner === "frown" ? R * 0.08 : corner === "smirk" ? -R * 0.03 : R * 0.02;
    const skewY = corner === "smirk" ? -w * 0.36 : 0;
    const curve = quadPts({ x: -w, y: skewY * 0.5 }, { x: 0, y: baseCurve * 1.35 }, { x: w, y: -skewY + (corner === "smile" ? -R * 0.04 : corner === "frown" ? R * 0.03 : 0) }, 14);
    if (style === "pout" || style === "soft") {
      const lipH = R * (0.05 + thickness * 0.14);
      ellipseAt(ctx, { x: 0, y: lipH * 0.45 }, Math.max(1.5, w * 0.8), Math.max(1, lipH), 0, mixHex(lipCol, "#ffffff", 0.12));
    }
    const strokeC = style === "bold" ? line : mixHex(lipCol, "#3a1720", 0.25);
    const sw = style === "bold" ? Math.max(2, R * 0.07) : style === "thin" ? Math.max(1.3, R * 0.038) : Math.max(1.6, R * (0.042 + thickness * 0.03));
    strokePts(ctx, curve, strokeC, sw);
    ctx.restore();
    return;
  }

  const hgt = R * (0.07 + jawEff * 0.36) * (1 + round * 0.22);
  const rx = Math.max(1.5, w), ry = Math.max(2, hgt);
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#581b2c"; ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  if (teeth > 0.12) {
    ctx.fillStyle = fc.colors["teeth"] ?? "#ffffff";
    ctx.fillRect(-rx * 1.2, -ry * 1.05, rx * 2.4, ry * (0.48 + teeth * 0.25));
  }
  if (geo.tongue > 0.15 || fc.mouth.viseme === "AI" || fc.mouth.viseme === "AA") {
    ellipseAt(ctx, { x: 0, y: ry * 0.75 }, rx * 0.62, ry * 0.5, 0, "#e86d82");
  }
  ctx.restore();
  const outlineCol = style === "bold" || style === "classic" ? line : mixHex(lipCol, "#4a1624", 0.35);
  ellipseAt(ctx, { x: 0, y: 0 }, rx, ry, 0, undefined, outlineCol, style === "bold" ? Math.max(2, R * 0.075) : Math.max(1.5, R * 0.045));
  ctx.restore();
}

export function drawPartFace(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean): void {
  const { center, right, radius: R } = fc.head;
  const down = norm({ x: -fc.head.dir.x, y: -fc.head.dir.y });
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const skin = fc.colors["skin"] ?? "#f2c29b";
  const hairC = fc.colors["hair"] ?? "#29231f";
  const yaw = Math.max(-1, Math.min(1, fc.headYaw ?? 0));
  const pitch = Math.max(-1, Math.min(1, fc.headPitch ?? 0));
  const theta = yaw * Math.PI * 0.46;
  const sh = Math.sin(theta);              // -0.99 .. +0.99 horizontal turn on sphere
  const fore = Math.max(0.18, Math.cos(theta)); // foreshortening of face width (1 front -> 0.18 profile)

  /** Map face-normalized coords (u in face-space [-1..1], v down in R units) through 2.5D yaw rotation. */
  const pRaw = (uuR: number, v: number): V => ({
    x: center.x + right.x * uuR * R + down.x * (v - pitch * 0.14) * R,
    y: center.y + right.y * uuR * R + down.y * (v - pitch * 0.14) * R,
  });
  const fp = (u: number, v: number): V => pRaw(u * fore + sh * 0.54, v);

  const blink = Math.min(1, Math.max(0, fc.blink));
  const au = fc.au ?? {};
  const openF = Math.max(0, Math.min(1.2, (1 - blink) + (au["lidOpen"] ?? 0) * 0.5 - (au["squint"] ?? 0) * 0.65 + (au["eyeWide"] ?? 0) * 0.45));
  const rotEye = Math.atan2(right.y, right.x);

  // Beard mass under mouth/jaw (behind mouth, outside chin curve slightly)
  if (fc.params["beard"] || accHas(fc, "beard")) {
    ellipseAt(ctx, pRaw(sh * 0.32, 0.68), R * 0.56 * Math.max(0.4, fore), R * 0.3, rotEye, fc.colors["hair"] ?? hairC);
  }

  // Cheek warm blush (soft, low alpha)
  ellipseAt(ctx, pRaw(sh * 0.45 - 0.42 * fore, 0.18), R * 0.12 * Math.max(0.4, fore), R * 0.075, 0, "rgba(236,110,134,0.14)");

  // Eyes at v = -0.14 (clean below brow, well above nose)
  const eyesToDraw = sh >= 0
    ? [{ u: -0.38, far: true, side: -1 }, { u: 0.38, far: false, side: 1 }]
    : [{ u: 0.38, far: true, side: 1 }, { u: -0.38, far: false, side: -1 }];
  for (const e of eyesToDraw) {
    if (e.far && Math.abs(sh) > 0.62) continue; // far eye hidden once turned past ~40°!
    const c = fp(e.u, -0.14);
    const ew = R * 0.13 * (e.far ? Math.max(0.5, fore) : Math.max(0.65, Math.min(1, fore * 1.25)));
    const eh = R * 0.145 * Math.max(0.2, openF);
    if (openF < 0.24) {
      strokePts(ctx, quadPts({ x: c.x - right.x * ew, y: c.y - right.y * ew }, add(c, down, R * 0.05), { x: c.x + right.x * ew, y: c.y + right.y * ew }, 6), line, Math.max(1.4, R * 0.045));
    } else if (fc.eyeStyle === "oval") {
      ellipseAt(ctx, c, ew, eh, rotEye, "#ffffff", line, Math.max(1, R * 0.028));
      const pc = add(c, right, fc.gaze.x * R * 0.035);
      circle(ctx, pc, Math.max(1.3, Math.min(ew, eh) * 0.66), line);
      if (openF > 0.55 && eh > 2) circle(ctx, add(add(pc, right, ew * 0.2), down, -eh * 0.25), Math.max(0.8, R * 0.025), "#ffffff");
    } else {
      circle(ctx, c, R * 0.07 * Math.max(0.35, openF), line);
    }
    // Brow above eye at v = -0.34
    const bc = fp(e.u, -0.34 - (au["browInner"] ?? 0) * 0.05);
    const halfL = R * 0.13 * Math.max(0.5, fore);
    strokePts(ctx, [add(bc, right, -halfL), add(bc, right, halfL)], paramBool(fc, "ageLines", false) ? (fc.colors["mustache"] ?? hairC) : hairC, Math.max(1.7, R * 0.06));
  }

  // Nose: protrudes toward leading edge on profile so 3/4 & profile read unmistakably
  const noseStyle = paramStr(fc, "noseStyle", "soft");
  const noseL = Math.max(1.2, R * 0.03);
  const noseLineCol = mixHex(line, skin, 0.25);
  const tipP = pRaw(sh * 0.96, 0.16);
  const bridgeTop = pRaw(sh * 0.46, -0.14);
  if (noseStyle === "button") {
    const bp = lerpV(bridgeTop, tipP, 0.75);
    ellipseAt(ctx, bp, R * 0.1 * Math.max(0.55, fore), R * 0.085, 0, mixHex(skin, "#000000", 0.07));
    strokePts(ctx, [add(bp, right, -R * 0.08), add(bp, down, R * 0.05), add(bp, right, R * 0.09)], noseLineCol, noseL * 0.9);
  } else if (noseStyle === "hook") {
    strokePts(ctx, quadPts(bridgeTop, add(tipP, right, Math.sign(sh) * R * 0.12), tipP, 8), noseLineCol, noseL * 1.2);
    strokePts(ctx, [tipP, pRaw(sh * 0.62, 0.22)], noseLineCol, noseL);
  } else if (noseStyle === "bridge") {
    strokePts(ctx, [bridgeTop, tipP], noseLineCol, noseL);
    strokePts(ctx, [pRaw(sh * 0.58, 0.2), tipP], noseLineCol, noseL * 0.85);
  } else if (noseStyle === "broad") {
    strokePts(ctx, [pRaw(sh * 0.62, 0.2), tipP, pRaw(sh * 0.78, 0.21)], noseLineCol, noseL);
  } else if (noseStyle === "small") {
    strokePts(ctx, [pRaw(sh * 0.55, 0.12), tipP], noseLineCol, noseL);
  } else {
    // soft small curve from bridge down and back toward center of upper lip
    strokePts(ctx, [pRaw(sh * 0.3, -0.02), tipP, pRaw(sh * 0.58, 0.2)], noseLineCol, noseL);
  }

  // Glasses
  if (fc.params["glasses"] || accHas(fc, "glasses")) {
    for (const u of [-0.38, 0.38]) ellipseAt(ctx, fp(u, -0.14), R * 0.2 * Math.max(0.4, Math.min(1, fore * 1.15)), R * 0.19, rotEye, undefined, line, Math.max(1.4, R * 0.034));
    strokePts(ctx, [fp(-0.14, -0.15), fp(0.14, -0.15)], line, Math.max(1.2, R * 0.028));
  }
  if (accHas(fc, "bindi")) circle(ctx, fp(0, -0.44), Math.max(1.8, R * 0.065), fc.colors["bindi"] ?? "#dc2626");
  if (paramBool(fc, "ageLines", false)) {
    for (const u of [-0.38, 0.38]) strokePts(ctx, [fp(u - 0.08, -0.0), fp(u + 0.08, 0.01)], "rgba(74,45,34,0.36)", Math.max(1, R * 0.02));
  }

  // Mustache cleanly above mouth (mouth at v=0.46)
  if (fc.params["mustache"] || accHas(fc, "mustache")) {
    const mcCol = fc.colors["mustache"] ?? hairC;
    for (const side of [-1, 1]) {
      const c = pRaw(sh * 0.54 + side * 0.12 * Math.max(0.3, fore), 0.34);
      ellipseAt(ctx, c, R * 0.13 * Math.max(0.32, fore), R * 0.052, rotEye + side * 0.22, mcCol);
    }
  }

  // Mouth at v = 0.46 (well above chin at v=1.0)
  drawPartMouth(ctx, fc, hasJawTrack, fp(0, 0.46), right, Math.max(0.34, fore));
}

function buildHeadPoly(shape: string, R: number, jawW: number, cheek: number, fore: number, down: V, right: V, center: V): V[] {
  const N = 48, pts: V[] = [];
  const exp = shape === "square" ? 4.4 : shape === "broad" ? 3.0 : shape === "chibi" ? 2.3 : 2.0;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a); // sa positive = DOWN (chin)
    let u = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / exp);
    let v = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / exp);
    let rx = 1, ry = 1;
    if (shape === "oval") { rx = 0.88; ry = 1.08; }
    else if (shape === "square") { rx = 1.0; ry = 1.0; }
    else if (shape === "broad") { rx = 1.1; ry = 0.96; }
    else if (shape === "chibi") { rx = 1.08; ry = 1.02; }
    else if (shape === "heart") { rx = 1.03; ry = 1.04; }
    else if (shape === "pear") { rx = 1.0; ry = 1.04; }
    const low = Math.max(0, v), top = Math.max(0, -v);
    if (shape === "heart") u *= 1 - 0.3 * Math.pow(low, 1.25);
    else if (shape === "pear") u *= 1 + 0.18 * Math.pow(low, 1.1) - 0.06 * top;
    else if (shape === "chibi") u *= 1 + 0.12 * Math.sin(low * Math.PI);
    u *= 1 + (jawW - 1) * Math.min(1, low * 1.5);
    u *= 1 + (cheek - 0.35) * 0.15 * Math.exp(-Math.pow((v - 0.22) * 2.6, 2));
    u *= rx; v *= ry;
    // 2.5D yaw foreshortening of skull contour (keep symmetrical mass; facial shift handles turn)
    const uOut = u * (0.84 + 0.16 * fore);
    pts.push({ x: center.x + right.x * uOut * R + down.x * v * R, y: center.y + right.y * uOut * R + down.y * v * R });
  }
  return pts;
}

export function drawPartKitCharacter(ctx: SkiaCtx, node: FrameNode, hasJawTrack: boolean): void {
  const fc = node.character!;
  const { center, right, radius: R } = fc.head;
  const down = norm({ x: -fc.head.dir.x, y: -fc.head.dir.y });
  const yaw = Math.max(-1, Math.min(1, fc.headYaw ?? 0));
  const sh = Math.sin(yaw * Math.PI * 0.46);
  const fore = Math.max(0.18, Math.cos(yaw * Math.PI * 0.46));

  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const hips = role("hips"), torsoB = role("torso");
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const shirt = fc.colors["shirt"] ?? "#3b82f6";
  const outfit = paramStr(fc, "outfit", "shirt");
  const outfitColor = fc.colors[outfit] ?? shirt;
  const hairC = fc.colors["hair"] ?? "#29231f";
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const torsoW = ((fc.params["torsoWidth"] as number) ?? fc.height * 0.2) * 0.86;
  const hairStyle = paramStr(fc, "hairStyle", "side");
  const hairVol = paramNum(fc, "hairVolume", 1);
  const skin = fc.colors["skin"] ?? "#f2c29b";

  /** Head-local UV helper for hair/back shapes (u along head right, v down in R units). */
  const lp = (u: number, v: number): V => {
    const uu = u * (0.86 + 0.14 * Math.min(1, fore)) - sh * 0.06;
    return { x: center.x + right.x * uu * R + down.x * v * R, y: center.y + right.y * uu * R + down.y * v * R };
  };

  ctx.save();
  ctx.globalAlpha = node.opacity;

  // Ground shadow on ground line
  const groundLineY = fc.root.y;
  ellipseAt(ctx, { x: fc.root.x, y: groundLineY + 2 }, fc.height * 0.18, fc.height * 0.032, 0, "rgba(15,23,42,0.2)");

  // Back legs & shoes
  drawLegSide(ctx, fc, "L", true);
  drawLegSide(ctx, fc, "R", false);

  // Torso skirts (panjabi/kurta straight tunics; sari flowing drape; robe long cloak)
  if (hips && torsoB) {
    const upSpine = norm(sub(torsoB.origin, hips.origin));
    const downSkirt = { x: -upSpine.x, y: -upSpine.y };
    const perp = { x: -upSpine.y, y: upSpine.x };

    if (outfit === "robe" || outfit === "kurta" || outfit === "sari" || outfit === "panjabi" || outfit === "dress") {
      const frac = outfit === "robe" ? 0.88 : outfit === "sari" ? 0.78 : outfit === "panjabi" ? 0.44 : outfit === "dress" ? 0.58 : 0.35;
      const legLen = (fc.params["legLen"] as number) ?? fc.height * 0.46;
      const robeLen = legLen * frac;
      const hemCenter = add(hips.origin, downSkirt, robeLen);
      const waistW = torsoW * 0.43;
      const hemW = outfit === "robe" ? torsoW * 0.88 : outfit === "sari" ? torsoW * 0.76 : outfit === "dress" ? torsoW * 0.86 : outfit === "panjabi" ? torsoW * 0.51 : torsoW * 0.5;
      const pts = [
        { x: hips.origin.x - perp.x * waistW, y: hips.origin.y - perp.y * waistW },
        { x: hips.origin.x + perp.x * waistW, y: hips.origin.y + perp.y * waistW },
        { x: hemCenter.x + perp.x * hemW, y: hemCenter.y + perp.y * hemW },
        { x: hemCenter.x - perp.x * hemW, y: hemCenter.y - perp.y * hemW },
      ];
      fillPoly(ctx, pts, outfitColor, line, Math.max(1.4, fc.lineWeight * 0.32));
      if (outfit === "sari") {
        for (const f of [-0.45, 0, 0.45]) {
          const a = { x: hips.origin.x + perp.x * waistW * f, y: hips.origin.y + perp.y * waistW * f };
          const b = { x: hemCenter.x + perp.x * hemW * f * 0.7, y: hemCenter.y + perp.y * hemW * f * 0.7 };
          strokePts(ctx, [a, b], mixHex(outfitColor, "#000000", 0.14), Math.max(1, limbW * 0.12));
        }
        strokePts(ctx, [pts[2]!, pts[3]!], fc.colors["sariBorder"] ?? "#ffd166", Math.max(3.5, limbW * 0.48));
      } else if (outfit === "panjabi" || outfit === "kurta") {
        // Clean tunic side slit line (no pleats -> clearly a shirt/kurta tunic, not a skirt)
        strokePts(ctx, [pts[3]!, lerpV(pts[3]!, pts[0]!, 0.18)], line, Math.max(1, limbW * 0.1));
      }
    }

    // Torso shirt body
    const dirv = norm(sub(torsoB.tip, hips.origin));
    const perpT = { x: -dirv.y, y: dirv.x };
    const hw = torsoW * 0.44, sw = torsoW * 0.56;
    const pp = (base: V, off: number): V => ({ x: base.x + perpT.x * off, y: base.y + perpT.y * off });
    const p = [pp(hips.origin, -hw), pp(hips.origin, hw), pp(torsoB.tip, sw), pp(torsoB.tip, -sw)];
    pathFromPoints(ctx, p, true);
    const grad = ctx.createLinearGradient(torsoB.tip.x, torsoB.tip.y, hips.origin.x, hips.origin.y);
    grad.addColorStop(0, mixHex(outfitColor, "#ffffff", 0.15));
    grad.addColorStop(0.6, outfitColor);
    grad.addColorStop(1, mixHex(outfitColor, "#000000", 0.15));
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.5, fc.lineWeight * 0.32)); ctx.lineJoin = "round"; ctx.stroke();

    if (outfit === "sari") {
      const pA = pp(torsoB.tip, -sw * 0.58), pB = pp(torsoB.tip, sw * 0.14), pC = pp(hips.origin, hw * 0.5), pD = pp(hips.origin, -hw * 0.28);
      fillPoly(ctx, quadPts(pA, lerpV(pA, pB, 0.4), pB, 4).concat([pC, pD]), mixHex(outfitColor, "#000000", 0.05), fc.colors["sariBorder"] ?? "#ffd166", Math.max(2.5, limbW * 0.38));
    }
  }
  drawStudioGarment(ctx, fc);

  // Shoes on ground line on top of trouser hems
  drawFoot(ctx, fc, "L", true);
  drawFoot(ctx, fc, "R", false);

  // Neck drawn BEFORE head silhouette so head covers neck down to chin -> clean neck only below chin!
  const headB = role("head");
  if (headB) {
    const neckTopPt = { x: center.x + down.x * R * 0.55, y: center.y + down.y * R * 0.55 };
    limb(ctx, headB.origin, neckTopPt, R * 0.36, skin);
    strokePts(ctx, [headB.origin, neckTopPt], line, Math.max(1, limbW * 0.12)); // subtle neck edges overwritten by head fill
  }

  // Back hair behind head
  if (hairStyle === "hood") {
    ellipseAt(ctx, lp(0, 0.05), R * 1.28, R * 1.3, 0, outfitColor, line, Math.max(1.5, R * 0.045));
  } else if (hairStyle === "long" || hairStyle === "curtain") {
    for (const side of [-1, 1]) ellipseAt(ctx, lp(side * 0.86, 0.3), R * 0.32 * hairVol, R * 0.88 * hairVol, 0, hairC, line, Math.max(1.3, R * 0.035));
  } else if (hairStyle === "bun") {
    circle(ctx, lp(-0.15, -1.08), R * 0.4 * hairVol, hairC, line, Math.max(1.5, R * 0.04));
  } else if (hairStyle === "curly") {
    const puffs: Array<[number, number, number]> = [[-0.84, -0.42, 0.4], [-0.56, -0.84, 0.46], [0, -0.98, 0.5], [0.56, -0.84, 0.46], [0.84, -0.42, 0.4], [-0.92, 0.05, 0.3], [0.92, 0.05, 0.3]];
    for (const [pu, pv2, pr] of puffs) circle(ctx, lp(pu, pv2), R * pr * hairVol, hairC, line, Math.max(1.2, R * 0.03));
  }

  // Spring ponytail / braid
  if (hairStyle === "ponytail" || hairStyle === "braid") {
    const hb1 = bones["hair1"], hb2 = bones["hair2"], hb3 = bones["hair3"];
    if (hb1) {
      const w = hairStyle === "braid" ? R * 0.3 : R * 0.52;
      const drawC = (ww: number, col: string) => {
        limb(ctx, hb1.origin, hb1.tip, ww, col);
        if (hb2) limb(ctx, hb2.origin, hb2.tip, ww * 0.86, col);
        if (hb3) limb(ctx, hb3.origin, hb3.tip, ww * 0.7, col);
      };
      drawC(w + R * 0.1, line);
      drawC(w, hairC);
      circle(ctx, hb1.origin, w * 0.28, fc.colors["accent"] ?? "#e11d48", line, Math.max(1, R * 0.03));
    }
  }

  // Head silhouette
  const shape = paramStr(fc, "partHeadShape", "round");
  const headPts = buildHeadPoly(shape, R, paramNum(fc, "jawWidth", 1), paramNum(fc, "cheek", 0.35), fore, down, right, center);
  pathFromPoints(ctx, headPts, true);
  const hg = ctx.createLinearGradient(center.x - right.x * R, center.y - R, center.x + right.x * R, center.y + R);
  hg.addColorStop(0, mixHex(skin, "#ffffff", 0.14));
  hg.addColorStop(0.55, skin);
  hg.addColorStop(1, mixHex(skin, "#000000", 0.08));
  ctx.fillStyle = hg; ctx.fill();
  ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.5, fc.lineWeight * 0.38)); ctx.lineJoin = "round"; ctx.stroke();

  // Ears (behind-turn side position: sit slightly toward back of skull as head turns)
  const earStyle = paramStr(fc, "earStyle", "round");
  if (earStyle !== "none") {
    for (const side of [-1, 1]) {
      if (side * sh < -0.55) continue; // far ear occluded on strong profile turn
      const earPos = lp(side * (0.92 - Math.abs(sh) * 0.3) - sh * 0.2, 0.02);
      if (earStyle === "pointed") fillPoly(ctx, [add(earPos, down, -R * 0.14), add(earPos, right, side * R * 0.32), add(earPos, down, R * 0.14)], skin, line, Math.max(1, R * 0.03));
      else circle(ctx, earPos, R * (earStyle === "small" ? 0.12 : 0.155), skin, line, Math.max(1, R * 0.028));
    }
  }

  // Front hair cap — hairline sits HIGH on forehead (v = -0.58 center -> clean forehead above brows at v=-0.34!)
  if (hairStyle !== "bald" && hairStyle !== "hood" && hairStyle !== "curly") {
    const outerArc: V[] = [];
    for (let i = 0; i <= 22; i++) {
      const a = Math.PI + (Math.PI * i) / 22; // (-1, 0) -> (0, -1) -> (1, 0)
      outerArc.push(lp(Math.cos(a) * 1.05 * hairVol, Math.sin(a) * 1.05 * hairVol - 0.06));
    }
    // Back along lower hairline from +u side (temple) to -u side (temple)
    const hairlineUV: Array<[number, number]> = hairStyle === "fringe"
      ? [[0.88, -0.48], [0.45, -0.52], [0, -0.53], [-0.45, -0.52], [-0.88, -0.48]]
      : hairStyle === "curtain"
      ? [[0.9, -0.38], [0.55, -0.56], [0.1, -0.58], [0, -0.54], [-0.1, -0.58], [-0.55, -0.56], [-0.9, -0.38]]
      : hairStyle === "ponytail"
      ? [[0.88, -0.42], [0.45, -0.6], [0, -0.62], [-0.45, -0.6], [-0.88, -0.42]]
      : [[0.88, -0.36], [0.52, -0.6], [0.05, -0.62], [-0.5, -0.58], [-0.88, -0.46]]; // side part sweep
    // Order hairlineUV left-to-right in array -> iterate forward (starts on -u side after outerArc ends on +u side)
    const poly = [...outerArc];
    for (let i = hairlineUV.length - 1; i >= 0; i--) poly.push(lp(hairlineUV[i]![0], hairlineUV[i]![1]));
    fillPoly(ctx, poly, hairC, line, Math.max(1.2, R * 0.03));

    if (hairStyle === "tuft") {
      fillPoly(ctx, [lp(-0.32, -0.95), lp(-0.06, -1.34), lp(0.12, -0.98), lp(0.36, -1.26), lp(0.44, -0.84)], hairC, line, Math.max(1.1, R * 0.03));
    }
    if (hairStyle === "cap") {
      ellipseAt(ctx, lp(0, -0.86), R * 1.02, R * 0.44, Math.atan2(right.y, right.x), fc.colors["cap"] ?? fc.colors["accent"] ?? "#e11d48", line, Math.max(1.3, R * 0.035));
      ellipseAt(ctx, lp(0.42, -0.6), R * 0.54, R * 0.12, Math.atan2(right.y, right.x), fc.colors["cap"] ?? fc.colors["accent"] ?? "#e11d48", line, Math.max(1.2, R * 0.03));
    }
  }

  if (accHas(fc, "turban")) {
    ellipseAt(ctx, lp(0, -0.86), R * 1.06, R * 0.46, Math.atan2(right.y, right.x), fc.colors["turban"] ?? fc.colors["accent"] ?? "#f59e0b", line, Math.max(1.4, R * 0.04));
  }

  drawPartFace(ctx, fc, hasJawTrack);

  if (accHas(fc, "earrings")) {
    for (const side of [-1, 1]) {
      if (side * sh < -0.55) continue;
      circle(ctx, lp(side * (0.88 - Math.abs(sh) * 0.3) - sh * 0.2, 0.2), R * 0.075, fc.colors["jewelry"] ?? "#fbbf24", line, Math.max(1, R * 0.016));
    }
  }

  // Both arms drawn AFTER torso so neither hand disappears behind skirt; far arm subtly shaded, near arm bright.
  drawArm(ctx, fc, "L", true);
  drawArm(ctx, fc, "R", false);

  const filteredParams = { ...fc.params, accessories: Array.isArray(fc.params["accessories"]) ? (fc.params["accessories"] as string[]).filter((a) => a === "necklace" || a === "scarf" || a === "apron" || a === "watch") : [] };
  drawStudioAccessories(ctx, { ...fc, params: filteredParams });

  ctx.restore();
}
