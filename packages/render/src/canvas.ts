import { Canvas, Image } from "skia-canvas";
import { colorToCss, mixHex, Mulberry32, type FrameState, type FrameNode, type FrameCharacter } from "@animatic/core";
import { mouthGeometry } from "@animatic/assets";

interface SkiaCtx {
  fillStyle: string | unknown; strokeStyle: string | unknown; lineWidth: number;
  globalAlpha: number; lineCap: string; lineJoin: string; font: string; textAlign: string; textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void;
  fill(): void; stroke(): void;
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean): void;
  clip(): void;
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void;
  save(): void; restore(): void; translate(x: number, y: number): void; rotate(r: number): void; scale(x: number, y: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  resetTransform(): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(off: number, color: string): void };
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): { addColorStop(off: number, color: string): void };
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  drawImage(img: unknown, x: number, y: number, w: number, h: number): void;
  setLineDash(d: number[]): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
}
const imageCache = new Map<string, unknown>();
function loadImage(src: string): unknown | null {
  const hit = imageCache.get(src);
  if (hit) return hit;
  try {
    const img = new Image();
    img.src = src;
    imageCache.set(src, img);
    return img;
  } catch { return null; }
}
function pathFromPoints(ctx: SkiaCtx, pts: Array<{ x: number; y: number }>, close: boolean): void {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  if (close) ctx.closePath();
}
function limb(ctx: SkiaCtx, a: { x: number; y: number }, b: { x: number; y: number }, width: number, color: string, shade = false): void {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  if (shade) {
    // soft underside shading: thinner darker line offset along the limb normal
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * width * 0.2, ny = (dx / len) * width * 0.2;
    ctx.strokeStyle = "rgba(0,0,0,0.20)"; ctx.lineWidth = Math.max(1, width * 0.42);
    ctx.beginPath(); ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny); ctx.stroke();
  }
}
function circle(ctx: SkiaCtx, c: { x: number; y: number }, r: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(0.1, r), 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function ellipseAt(ctx: SkiaCtx, c: { x: number; y: number }, rx: number, ry: number, rot: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function drawMouth(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean): void {
  const head = fc.head;
  const geo = mouthGeometry(fc.mouth.viseme, fc.mouthSet);
  const jaw = hasJawTrack ? Math.max(geo.openH * 0.75, fc.mouth.jaw) : geo.openH;
  const lipW = hasJawTrack ? fc.mouth.lipWidth : 0.35 + (geo.widthMul - 0.35) / 0.65 * 0.65;
  const round = hasJawTrack ? fc.mouth.lipRound : geo.round;
  const teeth = Math.max(hasJawTrack ? fc.mouth.teeth : 0, geo.teeth);
  const R = head.radius;
  const w = R * (0.30 + lipW * 0.5) * (1 - round * 0.5);
  const c = head.mouthCenter;
  ctx.lineCap = "round";
  if (geo.closed && jaw < 0.08) {
    // closed lips: gentle line
    const a = { x: c.x - head.right.x * w, y: c.y - head.right.y * w };
    const b = { x: c.x + head.right.x * w, y: c.y + head.right.y * w };
    limb(ctx, a, b, Math.max(1.5, R * 0.06), fc.colors["line"] ?? "#20242c");
    return;
  }
  const hgt = R * (0.06 + jaw * 0.34 + round * 0.10);
  const rot = Math.atan2(head.dir.y, head.dir.x) + Math.PI / 2;
  // mouth interior
  ellipseAt(ctx, c, w, hgt, rot, "#6d213c");
  // teeth band (upper part)
  if (teeth > 0.15) {
    const tc = { x: c.x + head.dir.x * hgt * 0.45, y: c.y + head.dir.y * hgt * 0.45 };
    ellipseAt(ctx, tc, w * 0.82, hgt * 0.42, rot, "#ffffff");
  }
  if (geo.tongue > 0.2) {
    const tc = { x: c.x - head.dir.x * hgt * 0.4, y: c.y - head.dir.y * hgt * 0.4 };
    ellipseAt(ctx, tc, w * 0.55, hgt * 0.4, rot, "#f472b6");
  }
  // lip outline
  ellipseAt(ctx, c, w, hgt, rot, undefined, fc.colors["line"] ?? "#20242c", Math.max(1.5, R * 0.05));
}
function drawFace(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean): void {
  const head = fc.head;
  const R = head.radius;
  const line = fc.colors["line"] ?? "#20242c";
  const blink = Math.min(1, Math.max(0, fc.blink));
  const eyeR = R * 0.09;
  if (fc.kind !== "stickman") {
    // soft cheek shading (lower-right) + subtle blush, under the features
    const shadeC = { x: head.center.x + head.right.x * R * 0.34 - head.dir.x * R * 0.3, y: head.center.y + head.right.y * R * 0.34 - head.dir.y * R * 0.3 };
    ellipseAt(ctx, shadeC, R * 0.52, R * 0.66, Math.atan2(head.right.y, head.right.x), "rgba(0,0,0,0.10)");
    for (const side of [-1, 1]) {
      const bc2 = { x: head.center.x + head.right.x * side * R * 0.5 - head.dir.x * R * 0.22, y: head.center.y + head.right.y * side * R * 0.5 - head.dir.y * R * 0.22 };
      ellipseAt(ctx, bc2, R * 0.17, R * 0.11, Math.atan2(head.right.y, head.right.x), "rgba(244,114,182,0.13)");
    }
  }
  // beard: soft mass on lower face behind the mouth (yamdoot / yamraj)
  if (fc.params["beard"]) {
    const beardC = { x: head.mouthCenter.x - head.dir.x * R * 0.12, y: head.mouthCenter.y - head.dir.y * R * 0.12 };
    ellipseAt(ctx, beardC, R * 0.6, R * 0.52, Math.atan2(head.right.y, head.right.x), fc.colors["hair"] ?? line);
  }
  // mustache: two wedges above the mouth (haripada babu)
  if (fc.params["mustache"]) {
    const mc = fc.colors["mustache"] ?? fc.colors["hair"] ?? "#6b7280";
    for (const side of [-1, 1]) {
      const c = { x: head.mouthCenter.x + head.dir.x * R * 0.2 + head.right.x * side * R * 0.17, y: head.mouthCenter.y + head.dir.y * R * 0.2 + head.right.y * side * R * 0.17 };
      ellipseAt(ctx, c, R * 0.21, R * 0.085, Math.atan2(head.right.y, head.right.x) + side * 0.35, mc);
    }
  }
  const gazeOff = { x: head.right.x * fc.gaze.x * R * 0.16, y: head.right.y * fc.gaze.x * R * 0.16 };
  const gazeOffY = { x: head.dir.x * fc.gaze.y * R * 0.10, y: head.dir.y * fc.gaze.y * R * 0.10 };
  for (const [eye, side] of [[head.eyeL, -1], [head.eyeR, 1]] as const) {
    const c = { x: eye.x + gazeOff.x + gazeOffY.x, y: eye.y + gazeOff.y + gazeOffY.y };
    if (blink > 0.55 || fc.eyeStyle === "closed") {
      const a = { x: c.x - head.right.x * eyeR * 1.4, y: c.y - head.right.y * eyeR * 1.4 };
      const b = { x: c.x + head.right.x * eyeR * 1.4, y: c.y + head.right.y * eyeR * 1.4 };
      limb(ctx, a, b, Math.max(1.5, R * 0.05), line);
    } else if (fc.eyeStyle === "oval") {
      ellipseAt(ctx, eye, R * 0.15, R * 0.19 * (1 - blink * 0.7), Math.atan2(head.right.y, head.right.x), "#ffffff", line, Math.max(1, R * 0.04));
      circle(ctx, c, eyeR * 0.9 * (1 - blink * 0.5), line);
    } else {
      circle(ctx, c, eyeR * (1 - blink * 0.75), line);
    }
    void side;
  }
  // brows
  const browLen = R * 0.17;
  for (const browC of [head.browL, head.browR]) {
    const tilt = (fc.brow - 0.3) * 0.35;
    const dx = head.right.x * Math.cos(tilt) - head.dir.x * Math.sin(tilt);
    const dy = head.right.y * Math.cos(tilt) - head.dir.y * Math.sin(tilt);
    limb(ctx, { x: browC.x - dx * browLen, y: browC.y - dy * browLen }, { x: browC.x + dx * browLen, y: browC.y + dy * browLen }, Math.max(1.5, R * 0.055), fc.colors["hair"] ?? line);
  }
  drawMouth(ctx, fc, hasJawTrack);
}
function drawCharacter(ctx: SkiaCtx, node: FrameNode, hasJawTrack: boolean): void {
  const fc = node.character!;
  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const hips = role("hips"), torsoB = role("torso"), headB = role("head");
  const line = fc.colors["line"] ?? "#20242c";
  const skin = fc.colors["skin"] ?? line;
  const shirt = fc.colors["shirt"] ?? line;
  const pants = fc.colors["pants"] ?? line;
  const hairC = fc.colors["hair"] ?? line;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const torsoW = (fc.params["torsoWidth"] as number) ?? fc.height * 0.2;
  ctx.save();
  ctx.globalAlpha = node.opacity;
  // ground + per-foot contact shadows (shrink/fade as the foot leaves the ground)
  const footBoneL = bones[fc.roles["foot_L"] ?? "foot_L"], footBoneR = bones[fc.roles["foot_R"] ?? "foot_R"];
  const feetY = Math.max(footBoneL?.origin.y ?? fc.root.y, footBoneR?.origin.y ?? fc.root.y);
  const shadowRx = fc.height * 0.24;
  ctx.beginPath(); ctx.ellipse(fc.root.x, feetY + 4, shadowRx, shadowRx * 0.16, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.16)"; ctx.fill();
  for (const fb of [footBoneL, footBoneR]) {
    if (!fb) continue;
    const gap = Math.max(0, feetY - fb.origin.y);
    const k = Math.max(0.25, 1 - gap / 260);
    const rx = fc.height * 0.11 * k;
    ctx.beginPath(); ctx.ellipse(fb.origin.x, feetY + 5, rx, rx * 0.24, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0,0,0,${(0.22 * k).toFixed(3)})`; ctx.fill();
  }
  const bone = (name: string | undefined) => name ? bones[name] : undefined;
  const seg = (fromName: string | undefined, toName: string | undefined, width: number, color: string) => {
    const a = bone(fromName), b = bone(toName);
    if (a && b) limb(ctx, a.tip, b.origin, width, color);
  };
  const limbChain = (side: string, upperColor: string, foreColor: string, width: number) => {
    const up = role(`upperArm_${side}`), fo = role(`forearm_${side}`), ha = role(`hand_${side}`);
    const shade = fc.kind !== "stickman";
    if (up && fo) limb(ctx, up.origin, fo.origin, width, upperColor, shade);
    if (fo && ha) limb(ctx, fo.origin, ha.origin, width * 0.9, foreColor, shade);
    if (ha) circle(ctx, ha.tip, width * 0.75, fc.kind === "stickman" ? line : skin);
  };
  const legChain = (side: string, thighColor: string, shinColor: string, width: number) => {
    const th = role(`thigh_${side}`), sh = role(`shin_${side}`), ft = role(`foot_${side}`);
    const shade = fc.kind !== "stickman";
    if (th && sh) limb(ctx, th.origin, sh.origin, width, thighColor, shade);
    if (sh && ft) limb(ctx, sh.origin, ft.origin, width * 0.85, shinColor, shade);
    if (ft) limb(ctx, ft.origin, ft.tip, width * 0.7, fc.kind === "stickman" ? line : (fc.colors["shoe"] ?? line));
  };
  if (fc.kind === "blob") {
    const bodyC = fc.colors["body"] ?? shirt;
    legChain("L", bodyC, bodyC, limbW);
    legChain("R", bodyC, bodyC, limbW);
    // round body: ellipse hips -> head top
    const top = headB?.tip ?? fc.head.center;
    const center = { x: ((hips?.origin.x ?? top.x) + top.x) / 2 + fc.head.dir.x * -6, y: ((hips?.origin.y ?? top.y) + top.y) / 2 };
    const bodyRx = torsoW * 0.72, bodyRy = Math.abs(top.y - (hips?.origin.y ?? top.y)) * 0.58 + fc.head.radius * 0.55;
    ellipseAt(ctx, center, bodyRx, bodyRy, 0, bodyC, line, Math.max(2, fc.lineWeight * 0.5));
    limbChain("L", bodyC, skin, limbW);
    limbChain("R", bodyC, skin, limbW);
    drawFace(ctx, fc, hasJawTrack);
  } else if (fc.kind === "humanoid") {
    const outfit = (fc.params["outfit"] as string) ?? "shirt";
    const outfitColor = fc.colors[outfit] ?? shirt;
    const legLen = (fc.params["legLen"] as number) ?? fc.height * 0.46;
    legChain("L", pants, pants, limbW);
    legChain("R", pants, pants, limbW);
    // robe / kurta skirt over the thighs (yamdoot's long cloak, haripada's kurta)
    if ((outfit === "robe" || outfit === "kurta") && hips && torsoB) {
      const tdir = { x: Math.cos(torsoB.rotWorld), y: Math.sin(torsoB.rotWorld) };
      const perpV = { x: -tdir.y, y: tdir.x };
      const robeLen = legLen * (outfit === "robe" ? 0.92 : 0.52);
      const hemCenter = { x: hips.origin.x - tdir.x * robeLen, y: hips.origin.y - tdir.y * robeLen };
      const waistW = torsoW * 0.56, hemW = torsoW * (outfit === "robe" ? 0.92 : 0.72);
      const pp = (base: { x: number; y: number }, off: number) => ({ x: base.x + perpV.x * off, y: base.y + perpV.y * off });
      pathFromPoints(ctx, [pp(hips.origin, -waistW), pp(hips.origin, waistW), pp(hemCenter, hemW), pp(hemCenter, -hemW)], true);
      ctx.fillStyle = outfitColor; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = Math.max(1.5, fc.lineWeight * 0.35); ctx.stroke();
      // feet below the hem
      for (const side of ["L", "R"] as const) {
        const ft = role(`foot_${side}`);
        if (ft) limb(ctx, ft.origin, ft.tip, limbW * 0.7, fc.colors["shoe"] ?? line);
      }
    }
    // torso
    if (hips && torsoB) {
      const dirv = { x: Math.cos(torsoB.rotWorld), y: Math.sin(torsoB.rotWorld) };
      const perpV = { x: -dirv.y, y: dirv.x };
      const hw = torsoW / 2, sw = torsoW * 0.58;
      const p = (base: { x: number; y: number }, off: number) => ({ x: base.x + perpV.x * off, y: base.y + perpV.y * off });
      pathFromPoints(ctx, [p(hips.origin, -hw), p(hips.origin, hw), p(torsoB.origin, sw), p(torsoB.tip, sw * 0.92), p(torsoB.tip, -sw * 0.92)], true);
      const tgrad = ctx.createLinearGradient(torsoB.tip.x, torsoB.tip.y, hips.origin.x, hips.origin.y);
      tgrad.addColorStop(0, mixHex(outfitColor, "#ffffff", 0.16));
      tgrad.addColorStop(0.55, outfitColor);
      tgrad.addColorStop(1, mixHex(outfitColor, "#000000", 0.2));
      ctx.fillStyle = tgrad; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = Math.max(1.5, fc.lineWeight * 0.4); ctx.stroke();
      void dirv;
    }
    // arms: outfit sleeves, skin forearms/hands
    for (const side of ["L", "R"] as const) {
      const up = role(`upperArm_${side}`), fo = role(`forearm_${side}`), ha = role(`hand_${side}`);
      if (up && fo) limb(ctx, up.origin, fo.origin, limbW * 0.95, outfitColor);
      if (fo && ha) {
        const sleeveFrac = outfit === "robe" ? 0.85 : outfit === "kurta" ? 0.62 : 0.45;
        const mid = { x: fo.origin.x + (ha.origin.x - fo.origin.x) * sleeveFrac, y: fo.origin.y + (ha.origin.y - fo.origin.y) * sleeveFrac };
        limb(ctx, fo.origin, mid, limbW * 0.8, outfitColor);
        limb(ctx, mid, ha.origin, limbW * 0.75, skin);
      }
      if (ha) circle(ctx, ha.tip, limbW * 0.55, skin);
    }
    const R = fc.head.radius;
    const headC = fc.head.center;
    // hood behind head (yamdoot)
    const hairStyle = (fc.params["hairStyle"] as string) ?? "cap";
    if (hairStyle === "hood") {
      const hoodC = { x: headC.x - fc.head.dir.x * R * 0.22, y: headC.y - fc.head.dir.y * R * 0.22 };
      ellipseAt(ctx, hoodC, R * 1.38, R * 1.42, Math.atan2(fc.head.right.y, fc.head.right.x), outfitColor, line, Math.max(1.5, fc.lineWeight * 0.35));
    }
    // neck shadow under the chin
    if (headB) {
      const neckC = { x: headB.origin.x + fc.head.dir.x * R * 0.1, y: headB.origin.y + fc.head.dir.y * R * 0.1 };
      ellipseAt(ctx, neckC, R * 0.72, R * 0.3, Math.atan2(fc.head.right.y, fc.head.right.x), "rgba(0,0,0,0.20)");
    }
    // ears
    for (const side of [-1, 1]) {
      const ec = { x: headC.x + fc.head.right.x * side * R * 0.94, y: headC.y + fc.head.right.y * side * R * 0.94 };
      circle(ctx, ec, R * 0.16, skin, line, Math.max(1, R * 0.03));
    }
    circle(ctx, headC, R, skin, line, Math.max(1.5, fc.lineWeight * 0.4));
    // horns (yamdoot)
    if (fc.params["horns"]) {
      for (const side of [-1, 1]) {
        const base = { x: headC.x + fc.head.dir.x * R * 0.72 + fc.head.right.x * side * R * 0.52, y: headC.y + fc.head.dir.y * R * 0.72 + fc.head.right.y * side * R * 0.52 };
        const tip = { x: base.x + fc.head.dir.x * R * 0.6 + fc.head.right.x * side * R * 0.28, y: base.y + fc.head.dir.y * R * 0.6 + fc.head.right.y * side * R * 0.28 };
        const inner = { x: base.x + fc.head.right.x * side * R * 0.3, y: base.y + fc.head.right.y * side * R * 0.3 };
        pathFromPoints(ctx, [base, tip, inner], true);
        ctx.fillStyle = "#e7e5e4"; ctx.fill();
        ctx.strokeStyle = line; ctx.lineWidth = Math.max(1.2, R * 0.04); ctx.stroke();
      }
    }
    // hair band (arc over the top of the head, oriented by head axes)
    if (hairStyle !== "bald" && hairStyle !== "hood") {
      const a0 = Math.atan2(fc.head.dir.y, fc.head.dir.x);
      const pts: Array<{ x: number; y: number }> = [];
      const outer = R * 1.0, innerR = R * 0.66;
      for (let i = 0; i <= 14; i++) { const a = a0 - 2.05 + (4.1 * i) / 14; pts.push({ x: headC.x + Math.cos(a) * outer, y: headC.y + Math.sin(a) * outer }); }
      for (let i = 14; i >= 0; i--) { const a = a0 - 2.05 + (4.1 * i) / 14; pts.push({ x: headC.x + Math.cos(a) * innerR, y: headC.y + Math.sin(a) * innerR }); }
      pathFromPoints(ctx, pts, true);
      ctx.fillStyle = hairC; ctx.fill();
      if (hairStyle === "side") {
        for (const side of [-1, 1]) {
          const tc = { x: headC.x + fc.head.right.x * side * R * 0.85 + fc.head.dir.x * R * 0.3, y: headC.y + fc.head.right.y * side * R * 0.85 + fc.head.dir.y * R * 0.3 };
          ellipseAt(ctx, tc, R * 0.26, R * 0.34, Math.atan2(fc.head.right.y, fc.head.right.x), hairC);
        }
      }
    }
    drawFace(ctx, fc, hasJawTrack);
    // hair spring bones over the cap (tufts that bounce with motion)
    if (hairStyle !== "hood" && hairStyle !== "bald") {
      const hairBones = ["hair1", "hair2", "hair3"].map((n) => bones[n]).filter(Boolean);
      let prevPt = hairBones[0]?.origin;
      for (const hb of hairBones) { if (prevPt && hb) limb(ctx, prevPt, hb.tip, limbW * 0.45, hairC); prevPt = hb?.tip; }
    }
  } else {
    // stickman
    legChain("L", line, line, limbW);
    legChain("R", line, line, limbW);
    if (hips && torsoB) limb(ctx, hips.origin, torsoB.tip, limbW, line);
    limbChain("L", line, line, limbW);
    limbChain("R", line, line, limbW);
    circle(ctx, fc.head.center, fc.head.radius, "#ffffff", line, Math.max(2, limbW * 0.7));
    const hairBones = ["hair1", "hair2", "hair3"].map((n) => bones[n]).filter(Boolean);
    let prevPt = hairBones[0]?.origin;
    for (const hb of hairBones) { if (prevPt && hb) limb(ctx, prevPt, hb.tip, limbW * 0.8, line); prevPt = hb?.tip; }
    drawFace(ctx, fc, hasJawTrack);
  }
  void seg;
  ctx.restore();
}
export interface RenderCanvasOptions { width?: number; height?: number; guides?: boolean; grade?: string; grain?: number; frameIndex?: number }
export interface GradePreset { tintTop: string; tintBottom: string; vignette: number }
export const GRADE_PRESETS: Record<string, GradePreset> = {
  none: { tintTop: "rgba(0,0,0,0)", tintBottom: "rgba(0,0,0,0)", vignette: 0 },
  cinema: { tintTop: "rgba(255,176,84,0.12)", tintBottom: "rgba(24,32,64,0.14)", vignette: 0.38 },
  noir: { tintTop: "rgba(128,128,136,0.20)", tintBottom: "rgba(8,8,12,0.28)", vignette: 0.52 },
  vivid: { tintTop: "rgba(255,120,140,0.07)", tintBottom: "rgba(40,80,255,0.08)", vignette: 0.2 },
  soft: { tintTop: "rgba(255,255,255,0.10)", tintBottom: "rgba(255,240,220,0.06)", vignette: 0.14 },
};
let grainTile: Canvas | null = null;
function getGrainTile(): Canvas {
  if (grainTile) return grainTile;
  const tile = new Canvas(256, 256);
  const tctx = tile.getContext("2d") as unknown as SkiaCtx;
  const rand = new Mulberry32(4242);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const v = Math.floor(rand.next() * 255);
    tctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    tctx.fillRect(x, y, 1, 1);
  }
  grainTile = tile;
  return tile;
}
/** Deterministic film grade + vignette + grain, applied in screen space. */
export function applyGradeGrain(canvas: Canvas, outW: number, outH: number, grade: string | undefined, grain: number | undefined, frameIndex = 0): void {
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const preset = GRADE_PRESETS[grade ?? "none"] ?? GRADE_PRESETS["none"]!;
  if (preset.tintTop !== "rgba(0,0,0,0)") {
    const g = ctx.createLinearGradient(0, 0, 0, outH);
    g.addColorStop(0, preset.tintTop);
    g.addColorStop(1, preset.tintBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, outW, outH);
  }
  if (preset.vignette > 0.01) {
    const cx = outW / 2, cy = outH / 2;
    const rg = ctx.createRadialGradient(cx, cy, Math.min(outW, outH) * 0.42, cx, cy, Math.max(outW, outH) * 0.72);
    rg.addColorStop(0, "rgba(0,0,0,0)");
    rg.addColorStop(1, `rgba(0,0,0,${preset.vignette.toFixed(3)})`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, outW, outH);
  }
  if (grain && grain > 0.001) {
    const tile = getGrainTile();
    ctx.save();
    ctx.globalAlpha = Math.min(0.35, grain);
    const ox = (frameIndex * 37) % 256, oy = (frameIndex * 91) % 256;
    for (let y = -oy; y < outH; y += 256) for (let x = -ox; x < outW; x += 256) {
      try { ctx.drawImage(tile, x, y, 256, 256); } catch { /* noop */ }
    }
    ctx.restore();
  }
}
export function renderFrameToCanvas(fs: FrameState, opts: RenderCanvasOptions = {}): Canvas {
  const outW = opts.width ?? fs.width;
  const outH = opts.height ?? fs.height;
  const canvas = new Canvas(outW, outH);
  const ctx = canvas.getContext("2d") as unknown as SkiaCtx;
  // background
  if (fs.background.gradientTo) {
    const grad = ctx.createLinearGradient(0, 0, 0, outH);
    grad.addColorStop(0, colorToCss(fs.background.color));
    grad.addColorStop(1, colorToCss(fs.background.gradientTo));
    ctx.fillStyle = grad;
  } else ctx.fillStyle = colorToCss(fs.background.color);
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  // output scale * view
  const sx = outW / fs.width, sy = outH / fs.height;
  const v = fs.view;
  ctx.setTransform(v[0] * sx, v[1] * sy, v[2] * sx, v[3] * sy, v[4] * sx, v[5] * sy);
  for (const node of fs.nodes) {
    if (!node.visible) continue;
    ctx.save();
    ctx.globalAlpha = node.opacity;
    if (node.type === "shape" || node.type === "sprite") {
      const shape = node.shape;
      if (node.type === "sprite" && node.src) {
        const img = loadImage(node.src);
        if (img) {
          const bb = node.bbox;
          try { ctx.drawImage(img, bb.x, bb.y, Math.max(1, bb.w), Math.max(1, bb.h)); }
          catch { /* fall through to shape */ }
        } else if (shape) drawShapePath(ctx, node);
        else { ctx.fillStyle = colorToCss(node.fill ?? "#000000"); ctx.fillRect(node.bbox.x, node.bbox.y, node.bbox.w, node.bbox.h); }
      } else if (shape) drawShapePath(ctx, node);
    } else if (node.type === "text" && node.text !== undefined && !node.screenSpace) {
      const d = node.decomposed;
      ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(d.scaleX || 1, d.scaleY || 1);
      ctx.font = `${node.weight ?? "normal"} ${node.fontSize ?? 24}px ${node.fontFamily ?? "sans-serif"}`;
      ctx.fillStyle = colorToCss(node.fill ?? "#000000");
      ctx.textAlign = (node.align as "left" | "center" | "right") ?? "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(node.text, 0, 0);
    } else if (node.type === "character" && node.character) {
      drawCharacter(ctx, node, `${node.id}.jaw` in fs.channels);
    }
    ctx.restore();
  }
  ctx.restore();
  // overlays (screen space)
  const ov = fs.overlay;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const ovColor = colorToCss(ov.color);
  if (ov.opacity > 0.001) { ctx.globalAlpha = Math.min(1, ov.opacity); ctx.fillStyle = ovColor; ctx.fillRect(0, 0, outW, outH); ctx.globalAlpha = 1; }
  if (ov.slideX > 0.5) { ctx.fillStyle = ovColor; ctx.fillRect(ov.slideX * (outW / fs.width), 0, outW, outH); }
  if (ov.wipe > 0.001 && ov.wipe < 0.999) { ctx.fillStyle = ovColor; ctx.fillRect(outW * ov.wipe, 0, outW * (1 - ov.wipe), outH); }
  if (ov.iris > 0.001 && ov.iris < 0.999) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, outW, outH);
    ctx.arc(outW / 2, outH / 2, Math.max(1, ov.iris * Math.max(outW, outH) * 0.7), 0, Math.PI * 2, true);
    ctx.clip();
    ctx.fillStyle = ovColor; ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }
  applyGradeGrain(canvas, outW, outH, opts.grade, opts.grain, opts.frameIndex ?? Math.round(fs.t * fs.fps));
  // screen-space captions (always visible regardless of camera): dark bar + text
  for (const node of fs.nodes) {
    if (node.type !== "text" || !node.screenSpace || !node.visible || !node.text) continue;
    const scaleX = outW / fs.width, scaleY = outH / fs.height;
    const fontPx = (node.fontSize ?? 24) * scaleY;
    ctx.save();
    ctx.globalAlpha = node.opacity;
    ctx.font = `${node.weight ?? "bold"} ${fontPx}px ${node.fontFamily ?? "sans-serif"}`;
    ctx.textAlign = (node.align as "left" | "center" | "right") ?? "center";
    ctx.textBaseline = "alphabetic";
    const tx = node.decomposed.x * scaleX, ty = node.decomposed.y * scaleY;
    try {
      const w = ctx.measureText(node.text).width;
      const bx = ctx.textAlign === "center" ? tx - w / 2 : ctx.textAlign === "right" ? tx - w : tx;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(bx - 18 * scaleX, ty - fontPx - 10 * scaleY, w + 36 * scaleX, fontPx + 24 * scaleY);
    } catch { /* measureText unavailable: draw text only */ }
    ctx.fillStyle = colorToCss(node.fill ?? "#ffffff");
    ctx.fillText(node.text, tx, ty);
    ctx.restore();
  }
  if (opts.guides) {
    ctx.strokeStyle = "rgba(255,0,255,0.7)"; ctx.lineWidth = 1.5; ctx.setLineDash([8, 6]);
    ctx.strokeRect(outW * 0.05, outH * 0.05, outW * 0.9, outH * 0.9);
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(outW / 2, 0); ctx.lineTo(outW / 2, outH); ctx.moveTo(0, outH / 2); ctx.lineTo(outW, outH / 2); ctx.stroke();
  }
  return canvas;
}
function drawShapePath(ctx: SkiaCtx, node: FrameNode): void {
  const shape = node.shape!;
  const pts = shape.pointsWorld;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const closed = shape.kind === "polygon" || shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "path";
  pathFromPoints(ctx, pts, closed);
  if (shape.fill && closed) { ctx.fillStyle = colorToCss(shape.fill, node.opacity); ctx.fill(); }
  const strokeColor = shape.stroke ?? (shape.kind === "polyline" || shape.kind === "line" ? shape.fill : undefined);
  if (strokeColor) {
    ctx.strokeStyle = colorToCss(strokeColor, node.opacity);
    ctx.lineWidth = shape.strokeWidth ?? 3;
    ctx.stroke();
  }
}
export function canvasToPng(canvas: Canvas): Buffer { return canvas.toBufferSync("png") as Buffer; }
export function canvasToRaw(canvas: Canvas): Buffer { return canvas.toBufferSync("raw") as Buffer; }
export { Canvas, Image };
