import { mouthGeometry } from "@animatic/assets";
import { mixHex, type FrameCharacter, type FrameNode } from "@animatic/core";
import type { SkiaCtx } from "./skiaTypes.js";
import { limb, circle, ellipseAt, pathFromPoints, beginLimbBatch, flushLimbBatch } from "./drawHelpers.js";
import { craftInk, craftWidth } from "./craft.js";
import {
  isStudioHair, hasAccessory, drawStudioHairBack, drawStudioHairFront, drawStudioHeadShape,
  drawStudioBindi, drawStudioGarment, drawStudioAccessories,
} from "./characterLook.js";
import { drawPartKitCharacter } from "./partKitDraw.js";

export function drawMouth(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean): void {
  const head = fc.head;
  const geo = mouthGeometry(fc.mouth.viseme, fc.mouthSet);
  const jaw = hasJawTrack ? Math.max(geo.openH * 0.75, fc.mouth.jaw) : geo.openH;
  const lipW = hasJawTrack ? fc.mouth.lipWidth : 0.35 + (geo.widthMul - 0.35) / 0.65 * 0.65;
  const round = hasJawTrack ? fc.mouth.lipRound : geo.round;
  const teeth = Math.max(hasJawTrack ? fc.mouth.teeth : 0, geo.teeth);
  const R = head.radius;
  const auM = fc.au ?? {};
  const jawEff = jaw * (1 - (auM["lipPress"] ?? 0) * 0.65);
  const w = R * (0.30 + lipW * 0.5) * (1 - round * 0.5);
  const cBase = head.mouthCenter;
  const c = { x: cBase.x + head.right.x * (auM["jawSide"] ?? 0) * R * 0.08, y: cBase.y + head.right.y * (auM["jawSide"] ?? 0) * R * 0.08 };
  ctx.lineCap = "round";
  if (geo.closed && jaw < 0.08) {
    // closed lips: gentle line
    const a = { x: c.x - head.right.x * w, y: c.y - head.right.y * w };
    const b = { x: c.x + head.right.x * w, y: c.y + head.right.y * w };
    limb(ctx, a, b, Math.max(1.5, R * 0.06), craftInk(fc.colors["line"] ?? "#20242c"));
    return;
  }
  const hgt = R * (0.06 + jawEff * 0.34 + round * 0.10);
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
  ellipseAt(ctx, c, w, hgt, rot, undefined, craftInk(fc.colors["line"] ?? "#20242c"), Math.max(1.5, R * 0.05));
  // mouth-corner action units: small ticks angled up (smile) or down (frown)
  const cornerUp = auM["mouthCornerUp"] ?? 0;
  const cornerDown = auM["mouthCornerDown"] ?? 0;
  if (cornerUp > 0.05 || cornerDown > 0.05) {
    for (const side of [-1, 1]) {
      const edge = { x: c.x + head.right.x * side * w, y: c.y + head.right.y * side * w };
      const lift = (cornerUp - cornerDown) * R * 0.16;
      const tip = { x: edge.x + head.right.x * side * R * 0.1 + head.dir.x * lift, y: edge.y + head.right.y * side * R * 0.1 + head.dir.y * lift };
      limb(ctx, edge, tip, Math.max(1.2, R * 0.045), craftInk(fc.colors["line"] ?? "#20242c"));
    }
  }
}
export function drawFace(ctx: SkiaCtx, fc: FrameCharacter, hasJawTrack: boolean): void {
  const head = fc.head;
  const R = head.radius;
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const blink = Math.min(1, Math.max(0, fc.blink));
  const eyeR = R * 0.09;
  const au = fc.au ?? {};
  const openF = Math.max(0, Math.min(1.15, (1 - blink) + (au["lidOpen"] ?? 0) * 0.5 - (au["squint"] ?? 0) * 0.65 + (au["eyeWide"] ?? 0) * 0.45));
  const pupilMul = 1 + (au["pupil"] ?? 0) * 0.7;
  if (fc.kind !== "stickman") {
    // soft cheek shading (lower-right) + subtle blush, under the features
    const shadeC = { x: head.center.x + head.right.x * R * 0.34 - head.dir.x * R * 0.3, y: head.center.y + head.right.y * R * 0.34 - head.dir.y * R * 0.3 };
    ellipseAt(ctx, shadeC, R * 0.52, R * 0.66, Math.atan2(head.right.y, head.right.x), "rgba(0,0,0,0.10)");
    for (const side of [-1, 1]) {
      const bc2 = { x: head.center.x + head.right.x * side * R * 0.5 - head.dir.x * R * 0.22, y: head.center.y + head.right.y * side * R * 0.5 - head.dir.y * R * 0.22 };
      ellipseAt(ctx, bc2, R * 0.17, R * 0.11, Math.atan2(head.right.y, head.right.x), `rgba(244,114,182,${(0.13 + (au["cheekRaise"] ?? 0) * 0.22).toFixed(3)})`);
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
    if (openF < 0.25 || fc.eyeStyle === "closed") {
      const a = { x: c.x - head.right.x * eyeR * 1.4, y: c.y - head.right.y * eyeR * 1.4 };
      const b = { x: c.x + head.right.x * eyeR * 1.4, y: c.y + head.right.y * eyeR * 1.4 };
      limb(ctx, a, b, Math.max(1.5, R * 0.05), line);
    } else if (fc.eyeStyle === "oval") {
      ellipseAt(ctx, eye, R * 0.15, R * 0.19 * (0.3 + 0.7 * openF), Math.atan2(head.right.y, head.right.x), "#ffffff", line, Math.max(1, R * 0.04));
      circle(ctx, c, eyeR * 0.9 * pupilMul * (0.3 + 0.7 * openF), line);
    } else {
      circle(ctx, c, eyeR * pupilMul * (0.25 + 0.75 * openF), line);
    }
    void side;
  }
  // brows (AU: inner/outer raise, lower)
  const browLen = R * 0.17;
  const browSides: Array<{ c: { x: number; y: number }; side: number }> = [{ c: head.browL, side: -1 }, { c: head.browR, side: 1 }];
  for (const { c: browC, side } of browSides) {
    const tilt = (fc.brow - 0.3) * 0.35 + (au["browInner"] ?? 0) * side * -0.4 + (au["browLower"] ?? 0) * side * 0.3;
    const dx = head.right.x * Math.cos(tilt) - head.dir.x * Math.sin(tilt);
    const dy = head.right.y * Math.cos(tilt) - head.dir.y * Math.sin(tilt);
    const innerUp = ((au["browInner"] ?? 0) * 0.16 - (au["browLower"] ?? 0) * 0.12) * R;
    const outerUp = ((au["browOuter"] ?? 0) * 0.16 - (au["browLower"] ?? 0) * 0.12) * R;
    // inner end is toward the nose: for the left brow (side -1) inner is +right end
    const innerPt = { x: browC.x + dx * browLen * (side < 0 ? 1 : -1) + head.dir.x * innerUp, y: browC.y + dy * browLen * (side < 0 ? 1 : -1) + head.dir.y * innerUp };
    const outerPt = { x: browC.x - dx * browLen * (side < 0 ? 1 : -1) + head.dir.x * outerUp, y: browC.y - dy * browLen * (side < 0 ? 1 : -1) + head.dir.y * outerUp };
    limb(ctx, outerPt, innerPt, Math.max(1.5, R * 0.055), fc.colors["hair"] ?? line);
  }
  if (fc.params["glasses"]) {
    const angle = Math.atan2(head.right.y, head.right.x);
    for (const eye of [head.eyeL, head.eyeR]) ellipseAt(ctx, eye, R * 0.29, R * 0.25, angle, undefined, line, Math.max(1.5, R * 0.035));
    limb(ctx, head.eyeL, head.eyeR, Math.max(1.5, R * 0.035), line);
  }
  if (fc.params["ageLines"]) {
    for (const eye of [head.eyeL, head.eyeR]) {
      const a = { x: eye.x - head.right.x * R * 0.16 - head.dir.x * R * 0.25, y: eye.y - head.right.y * R * 0.16 - head.dir.y * R * 0.25 };
      const b = { x: eye.x + head.right.x * R * 0.16 - head.dir.x * R * 0.25, y: eye.y + head.right.y * R * 0.16 - head.dir.y * R * 0.25 };
      limb(ctx, a, b, Math.max(1, R * 0.022), "rgba(74,45,34,0.52)");
    }
  }
  // nose wrinkle: two short diagonal creases between the eyes
  if ((au["noseWrinkle"] ?? 0) > 0.08) {
    const wAmt = au["noseWrinkle"]!;
    for (const side of [-1, 1]) {
      const base = { x: head.center.x + head.right.x * side * R * 0.09 + head.dir.x * R * 0.02, y: head.center.y + head.right.y * side * R * 0.09 + head.dir.y * R * 0.02 };
      const tip = { x: base.x + head.right.x * side * R * 0.1 * wAmt - head.dir.x * R * 0.12 * wAmt, y: base.y + head.right.y * side * R * 0.1 * wAmt - head.dir.y * R * 0.12 * wAmt };
      limb(ctx, base, tip, Math.max(1, R * 0.035), line);
    }
  }
  drawStudioBindi(ctx, fc);
  drawMouth(ctx, fc, hasJawTrack);
}
export function drawCharacter(ctx: SkiaCtx, node: FrameNode, hasJawTrack: boolean): void {
  const fc = node.character!;
  if (fc.params["partKit"] === true) {
    drawPartKitCharacter(ctx, node, hasJawTrack);
    return;
  }
  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const hips = role("hips"), torsoB = role("torso"), headB = role("head");
  const line = craftInk(fc.colors["line"] ?? "#20242c");
  const skin = fc.colors["skin"] ?? line;
  const shirt = fc.colors["shirt"] ?? line;
  const pants = fc.colors["pants"] ?? line;
  const hairC = fc.colors["hair"] ?? line;
  const studioHair = isStudioHair(fc);
  const handTint = fc.params["gloves"] === true ? (fc.colors["glove"] ?? "#374151") : null;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const torsoW = (fc.params["torsoWidth"] as number) ?? fc.height * 0.2;
  ctx.save();
  ctx.globalAlpha = node.opacity;
  beginLimbBatch();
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
    if (ha) circle(ctx, ha.tip, width * 0.75, handTint ?? (fc.kind === "stickman" ? line : skin));
    // fingers (v2 hand rig): every bone whose name contains "_finger" or "_thumb"
    for (const [bname, fb] of Object.entries(bones)) {
      if (!bname.includes("_finger") && !bname.includes("_thumb")) continue;
      if (!fb.parent?.startsWith((fc.roles[`hand_${side}`] ?? `hand_${side}`))) continue;
      limb(ctx, fb.origin, fb.tip, Math.max(1.5, width * 0.34), handTint ?? (fc.kind === "stickman" ? line : skin));
    }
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
    flushLimbBatch(ctx);
    // round body: ellipse hips -> head top
    const top = headB?.tip ?? fc.head.center;
    const center = { x: ((hips?.origin.x ?? top.x) + top.x) / 2 + fc.head.dir.x * -6, y: ((hips?.origin.y ?? top.y) + top.y) / 2 };
    const bodyRx = torsoW * 0.72, bodyRy = Math.abs(top.y - (hips?.origin.y ?? top.y)) * 0.58 + fc.head.radius * 0.55;
    ellipseAt(ctx, center, bodyRx, bodyRy, 0, bodyC, line, Math.max(2, fc.lineWeight * 0.5));
    limbChain("L", bodyC, handTint ?? skin, limbW);
    limbChain("R", bodyC, handTint ?? skin, limbW);
    drawFace(ctx, fc, hasJawTrack);
    drawStudioAccessories(ctx, fc);
  } else if (fc.kind === "humanoid") {
    const outfit = (fc.params["outfit"] as string) ?? "shirt";
    const outfitColor = fc.colors[outfit] ?? shirt;
    const legLen = (fc.params["legLen"] as number) ?? fc.height * 0.46;
    legChain("L", pants, pants, limbW);
    legChain("R", pants, pants, limbW);
    flushLimbBatch(ctx); // legs under the robe skirt
    beginLimbBatch();
    // robe / kurta skirt over the thighs (yamdoot's long cloak, haripada's kurta)
    if ((outfit === "robe" || outfit === "kurta" || outfit === "sari" || outfit === "panjabi" || outfit === "dress") && hips && torsoB) {
      const tdir = { x: Math.cos(torsoB.rotWorld), y: Math.sin(torsoB.rotWorld) };
      const perpV = { x: -tdir.y, y: tdir.x };
      const robeLen = legLen * (outfit === "robe" ? 0.92 : outfit === "sari" ? 0.72 : outfit === "panjabi" ? 0.56 : outfit === "dress" ? 0.5 : 0.52);
      const hemCenter = { x: hips.origin.x - tdir.x * robeLen, y: hips.origin.y - tdir.y * robeLen };
      const waistW = torsoW * 0.56, hemW = torsoW * (outfit === "robe" ? 0.92 : outfit === "sari" ? 0.82 : outfit === "panjabi" ? 0.78 : outfit === "dress" ? 0.98 : 0.72);
      const pp = (base: { x: number; y: number }, off: number) => ({ x: base.x + perpV.x * off, y: base.y + perpV.y * off });
      pathFromPoints(ctx, [pp(hips.origin, -waistW), pp(hips.origin, waistW), pp(hemCenter, hemW), pp(hemCenter, -hemW)], true);
      ctx.fillStyle = outfitColor; ctx.fill();
      ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.5, fc.lineWeight * 0.35)); ctx.stroke();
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
      ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.5, fc.lineWeight * 0.4)); ctx.stroke();
      if (outfit === "sari") {
        const pallu = [p(torsoB.tip, -sw * 0.65), p(torsoB.tip, sw * 0.08), p(hips.origin, hw * 0.46), p(hips.origin, -hw * 0.28)];
        pathFromPoints(ctx, pallu, true);
        ctx.fillStyle = outfitColor; ctx.fill();
        ctx.strokeStyle = fc.colors["sariBorder"] ?? mixHex(outfitColor, "#ffd166", 0.55);
        ctx.lineWidth = craftWidth(Math.max(2, fc.lineWeight * 0.34)); ctx.stroke();
      }
      void dirv;
    }
    drawStudioGarment(ctx, fc);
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
      if (ha) circle(ctx, ha.tip, limbW * 0.55, handTint ?? skin);
      for (const [bname, fb] of Object.entries(bones)) {
        if (!bname.includes("_finger") && !bname.includes("_thumb")) continue;
        if (!fb.parent?.startsWith((fc.roles[`hand_${side}`] ?? `hand_${side}`))) continue;
        limb(ctx, fb.origin, fb.tip, Math.max(1.5, limbW * 0.34), handTint ?? skin, true);
      }
    }
    flushLimbBatch(ctx);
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
    drawStudioHairBack(ctx, fc, hairC, line);
    if (!drawStudioHeadShape(ctx, fc, skin, line, Math.max(1.5, fc.lineWeight * 0.4))) {
      circle(ctx, headC, R, skin, line, Math.max(1.5, fc.lineWeight * 0.4));
    }
    // horns (yamdoot)
    if (fc.params["horns"]) {
      for (const side of [-1, 1]) {
        const base = { x: headC.x + fc.head.dir.x * R * 0.72 + fc.head.right.x * side * R * 0.52, y: headC.y + fc.head.dir.y * R * 0.72 + fc.head.right.y * side * R * 0.52 };
        const tip = { x: base.x + fc.head.dir.x * R * 0.6 + fc.head.right.x * side * R * 0.28, y: base.y + fc.head.dir.y * R * 0.6 + fc.head.right.y * side * R * 0.28 };
        const inner = { x: base.x + fc.head.right.x * side * R * 0.3, y: base.y + fc.head.right.y * side * R * 0.3 };
        pathFromPoints(ctx, [base, tip, inner], true);
        ctx.fillStyle = "#e7e5e4"; ctx.fill();
        ctx.strokeStyle = line; ctx.lineWidth = craftWidth(Math.max(1.2, R * 0.04)); ctx.stroke();
      }
    }
    // hair band (arc over the top of the head, oriented by head axes)
    if (hairStyle !== "bald" && hairStyle !== "hood" && !studioHair && !hasAccessory(fc, "turban")) {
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
    drawStudioHairFront(ctx, fc, hairC, line);
    drawFace(ctx, fc, hasJawTrack);
    // hair spring bones over the cap (tufts that bounce with motion)
    if (hairStyle !== "hood" && hairStyle !== "bald") {
      const hairBones = ["hair1", "hair2", "hair3"].map((n) => bones[n]).filter(Boolean);
      let prevPt = hairBones[0]?.origin;
      for (const hb of hairBones) { if (prevPt && hb) limb(ctx, prevPt, hb.tip, limbW * 0.45, hairC); prevPt = hb?.tip; }
    }
    drawStudioAccessories(ctx, fc);
  } else {
    // stickman
    legChain("L", line, line, limbW);
    legChain("R", line, line, limbW);
    if (hips && torsoB) limb(ctx, hips.origin, torsoB.tip, limbW, line);
    limbChain("L", line, line, limbW);
    limbChain("R", line, line, limbW);
    flushLimbBatch(ctx);
    circle(ctx, fc.head.center, fc.head.radius, "#ffffff", line, Math.max(2, limbW * 0.7));
    const hairBones = ["hair1", "hair2", "hair3"].map((n) => bones[n]).filter(Boolean);
    let prevPt = hairBones[0]?.origin;
    for (const hb of hairBones) { if (prevPt && hb) limb(ctx, prevPt, hb.tip, limbW * 0.8, line); prevPt = hb?.tip; }
    drawFace(ctx, fc, hasJawTrack);
  }
  void seg;
  flushLimbBatch(ctx);
  ctx.restore();
}
