import { applyMat, colorToCss, rectFromPoints, type FrameState, type FrameNode } from "@animatic/core";
import { mouthGeometry } from "@animatic/assets";

/** Canvas composite-op -> CSS mix-blend-mode (only modes CSS supports; "add" has no CSS equivalent and is omitted). */
const SVG_BLEND_MODES: Record<string, string> = {
  multiply: "multiply", screen: "screen", overlay: "overlay", "soft-light": "soft-light",
  darken: "darken", lighten: "lighten", "hard-light": "hard-light", difference: "difference",
  exclusion: "exclusion", "color-dodge": "color-dodge", "color-burn": "color-burn",
  hue: "hue", saturation: "saturation", color: "color", luminosity: "luminosity",
};

/** userSpaceOnUse gradient mirroring look.ts gradientFill geometry (local from/to/center mapped by node matrix). */
function gradientDefFor(node: FrameNode, seq: number): { id: string; def: string } | null {
  const shape = node.shape;
  const g = shape?.fillGradient;
  if (!shape || !g || !shape.pointsWorld.length) return null;
  const bb = rectFromPoints(shape.pointsWorld);
  const m = node.matrix;
  const mapPt = (p: [number, number]) => applyMat(m, { x: p[0], y: p[1] });
  const stops = [...g.stops].sort((a, b) => a.at - b.at)
    .map((s) => `<stop offset="${Math.max(0, Math.min(1, s.at))}" stop-color="${esc(colorToCss(s.color))}"/>`).join("");
  const id = `grad-${node.id.replace(/[^A-Za-z0-9_-]/g, "-")}-${seq}`;
  if (g.kind === "radial") {
    const center = g.center ? mapPt(g.center) : { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 };
    const det = Math.abs(m[0] * m[3] - m[1] * m[2]);
    const scale = Math.sqrt(det) || 1;
    const radius = Math.max(0.5, (g.radius ?? Math.max(bb.w, bb.h) / 2 / scale) * scale);
    return { id, def: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${center.x.toFixed(2)}" cy="${center.y.toFixed(2)}" r="${radius.toFixed(2)}">${stops}</radialGradient>` };
  }
  const from = g.from ? mapPt(g.from) : { x: bb.x, y: bb.y };
  const to = g.to ? mapPt(g.to) : { x: bb.x + bb.w, y: bb.y + bb.h };
  return { id, def: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${from.x.toFixed(2)}" y1="${from.y.toFixed(2)}" x2="${to.x.toFixed(2)}" y2="${to.y.toFixed(2)}">${stops}</linearGradient>` };
}

function blurDefFor(node: FrameNode, seq: number): { id: string; def: string } | null {
  const blur = node.filter?.blur;
  if (blur === undefined || blur <= 0) return null;
  const id = `blur-${node.id.replace(/[^A-Za-z0-9_-]/g, "-")}-${seq}`;
  // CSS blur(Npx) ≈ 2*stdDeviation per spec.
  return { id, def: `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${(blur / 2).toFixed(2)}"/></filter>` };
}

function esc(s: string): string { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function ptsAttr(pts: Array<{ x: number; y: number }>): string { return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" "); }
function line(x1: number, y1: number, x2: number, y2: number, color: string, w: number, opacity: number): string {
  return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${esc(color)}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" opacity="${opacity}"/>`;
}
function characterSvg(node: FrameNode, fs: FrameState): string {
  const fc = node.character!;
  const bones = fc.bones;
  const role = (r: string) => bones[fc.roles[r] ?? r] ?? bones[r];
  const lineC = fc.colors["line"] ?? "#20242c";
  const skin = fc.colors["skin"] ?? lineC;
  const shirt = fc.colors["shirt"] ?? lineC;
  const pants = fc.colors["pants"] ?? lineC;
  const limbW = (fc.params["limbWidth"] as number) ?? fc.lineWeight;
  const op = node.opacity;
  const parts: string[] = [];
  const segLines = (a?: { x: number; y: number }, b?: { x: number; y: number }, w = limbW, color = lineC) => { if (a && b) parts.push(line(a.x, a.y, b.x, b.y, color, w, op)); };
  for (const side of ["L", "R"] as const) {
    const th = role(`thigh_${side}`), sh = role(`shin_${side}`), ft = role(`foot_${side}`);
    const legC = fc.kind === "stickman" ? lineC : pants;
    segLines(th?.origin, sh?.origin, limbW, legC);
    segLines(sh?.origin, ft?.origin, limbW * 0.85, legC);
    segLines(ft?.origin, ft?.tip, limbW * 0.7, fc.kind === "stickman" ? lineC : (fc.colors["shoe"] ?? lineC));
  }
  const hips = role("hips"), torsoB = role("torso");
  if (fc.kind === "humanoid" && hips && torsoB && (fc.params["outfit"] === "robe" || fc.params["outfit"] === "kurta" || fc.params["outfit"] === "sari")) {
    const outfit = fc.params["outfit"] as string;
    const outfitColor = fc.colors[outfit] ?? shirt;
    const legLen = (fc.params["legLen"] as number) ?? fc.height * 0.46;
    const robeLen = legLen * (outfit === "robe" ? 0.92 : outfit === "sari" ? 0.72 : 0.52);
    const tdir = { x: Math.cos(torsoB.rotWorld), y: Math.sin(torsoB.rotWorld) };
    const perpV = { x: -tdir.y, y: tdir.x };
    const hemC = { x: hips.origin.x - tdir.x * robeLen, y: hips.origin.y - tdir.y * robeLen };
    const tw = (fc.params["torsoWidth"] as number) ?? 36;
    const pp = (base: { x: number; y: number }, o: number) => ({ x: base.x + perpV.x * o, y: base.y + perpV.y * o });
    const skir = [pp(hips.origin, -tw * 0.56), pp(hips.origin, tw * 0.56), pp(hemC, tw * (outfit === "robe" ? 0.92 : outfit === "sari" ? 0.82 : 0.72)), pp(hemC, -tw * (outfit === "robe" ? 0.92 : outfit === "sari" ? 0.82 : 0.72))];
    parts.push(`<polygon points="${ptsAttr(skir)}" fill="${esc(outfitColor)}" stroke="${esc(lineC)}" stroke-width="2" opacity="${op}"/>`);
  }
  if (fc.kind === "humanoid" && hips && torsoB) {
    const dirv = { x: Math.cos(torsoB.rotWorld), y: Math.sin(torsoB.rotWorld) };
    const perpV = { x: -dirv.y, y: dirv.x };
    const hw = ((fc.params["torsoWidth"] as number) ?? 36) / 2;
    const p = (base: { x: number; y: number }, o: number) => ({ x: base.x + perpV.x * o, y: base.y + perpV.y * o });
    const poly = [p(hips.origin, -hw), p(hips.origin, hw), p(torsoB.tip, hw * 1.1), p(torsoB.tip, -hw * 1.1)];
    const outfitColor2 = fc.colors[(fc.params["outfit"] as string) ?? "shirt"] ?? shirt;
    parts.push(`<polygon points="${ptsAttr(poly)}" fill="${esc(outfitColor2)}" stroke="${esc(lineC)}" stroke-width="2" opacity="${op}"/>`);
    if (fc.params["outfit"] === "sari") {
      const pp = (base: { x: number; y: number }, o: number) => ({ x: base.x + perpV.x * o, y: base.y + perpV.y * o });
      const sw = hw * 1.1;
      const pallu = [pp(torsoB.tip, -sw * 0.65), pp(torsoB.tip, sw * 0.08), pp(hips.origin, hw * 0.46), pp(hips.origin, -hw * 0.28)];
      parts.push(`<polygon points="${ptsAttr(pallu)}" fill="${esc(outfitColor2)}" stroke="${esc(fc.colors["sariBorder"] ?? "#ffd166")}" stroke-width="${Math.max(2, fc.lineWeight * 0.34)}" opacity="${op}"/>`);
    }
  } else if (fc.kind === "blob" && hips) {
    const headB = role("head");
    const center = { x: (hips.origin.x + (headB?.tip.x ?? fc.head.center.x)) / 2, y: (hips.origin.y + (headB?.tip.y ?? fc.head.center.y)) / 2 };
    const rx = ((fc.params["torsoWidth"] as number) ?? 54) * 0.72;
    const ry = Math.abs((headB?.tip.y ?? fc.head.center.y) - hips.origin.y) * 0.58 + fc.head.radius * 0.55;
    parts.push(`<ellipse cx="${center.x.toFixed(1)}" cy="${center.y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${esc(fc.colors["body"] ?? shirt)}" stroke="${esc(lineC)}" stroke-width="2" opacity="${op}"/>`);
  } else {
    segLines(hips?.origin, torsoB?.tip, limbW, lineC);
  }
  for (const side of ["L", "R"] as const) {
    const up = role(`upperArm_${side}`), fo = role(`forearm_${side}`), ha = role(`hand_${side}`);
    const upC = fc.kind === "humanoid" ? shirt : fc.kind === "blob" ? (fc.colors["body"] ?? shirt) : lineC;
    const foC = fc.kind === "stickman" ? lineC : skin;
    segLines(up?.origin, fo?.origin, limbW * 0.9, upC);
    segLines(fo?.origin, ha?.origin, limbW * 0.8, foC);
    if (ha) parts.push(`<circle cx="${ha.tip.x.toFixed(1)}" cy="${ha.tip.y.toFixed(1)}" r="${(limbW * 0.7).toFixed(1)}" fill="${esc(fc.kind === "stickman" ? lineC : skin)}" opacity="${op}"/>`);
  }
  if (fc.kind !== "blob") {
    const headFill = fc.kind === "humanoid" ? skin : "#ffffff";
    parts.push(`<circle cx="${fc.head.center.x.toFixed(1)}" cy="${fc.head.center.y.toFixed(1)}" r="${fc.head.radius.toFixed(1)}" fill="${headFill}" stroke="${esc(lineC)}" stroke-width="${Math.max(2, limbW * 0.4).toFixed(1)}" opacity="${op}"/>`);
    if (fc.kind === "humanoid") {
      const hc = { x: fc.head.center.x - fc.head.dir.x * fc.head.radius * 0.3, y: fc.head.center.y - fc.head.dir.y * fc.head.radius * 0.3 };
      parts.push(`<ellipse cx="${hc.x.toFixed(1)}" cy="${hc.y.toFixed(1)}" rx="${(fc.head.radius * 1.02).toFixed(1)}" ry="${(fc.head.radius * 0.72).toFixed(1)}" fill="${esc(fc.colors["hair"] ?? lineC)}" opacity="${op}"/>`);
      parts.push(`<circle cx="${fc.head.center.x.toFixed(1)}" cy="${fc.head.center.y.toFixed(1)}" r="${fc.head.radius.toFixed(1)}" fill="${esc(skin)}" opacity="${op}"/>`);
    }
  }
  // beard + mustache + horns (svg parity, simplified)
  if (fc.kind === "humanoid") {
    const R2 = fc.head.radius;
    if (fc.params["beard"]) {
      const bc = { x: fc.head.mouthCenter.x - fc.head.dir.x * R2 * 0.12, y: fc.head.mouthCenter.y - fc.head.dir.y * R2 * 0.12 };
      parts.push(`<ellipse cx="${bc.x.toFixed(1)}" cy="${bc.y.toFixed(1)}" rx="${(R2 * 0.6).toFixed(1)}" ry="${(R2 * 0.52).toFixed(1)}" fill="${esc(fc.colors["hair"] ?? lineC)}" opacity="${op}"/>`);
    }
    if (fc.params["mustache"]) {
      const mc = fc.colors["mustache"] ?? fc.colors["hair"] ?? "#6b7280";
      for (const side of [-1, 1]) {
        const c = { x: fc.head.mouthCenter.x + fc.head.dir.x * R2 * 0.2 + fc.head.right.x * side * R2 * 0.17, y: fc.head.mouthCenter.y + fc.head.dir.y * R2 * 0.2 + fc.head.right.y * side * R2 * 0.17 };
        parts.push(`<ellipse cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" rx="${(R2 * 0.21).toFixed(1)}" ry="${(R2 * 0.085).toFixed(1)}" fill="${esc(mc)}" opacity="${op}"/>`);
      }
    }
    if (fc.params["horns"]) {
      for (const side of [-1, 1]) {
        const base = { x: fc.head.center.x + fc.head.dir.x * R2 * 0.72 + fc.head.right.x * side * R2 * 0.52, y: fc.head.center.y + fc.head.dir.y * R2 * 0.72 + fc.head.right.y * side * R2 * 0.52 };
        const tip = { x: base.x + fc.head.dir.x * R2 * 0.6 + fc.head.right.x * side * R2 * 0.28, y: base.y + fc.head.dir.y * R2 * 0.6 + fc.head.right.y * side * R2 * 0.28 };
        parts.push(`<polygon points="${ptsAttr([base, tip, { x: base.x + fc.head.right.x * side * R2 * 0.3, y: base.y + fc.head.right.y * side * R2 * 0.3 }])}" fill="#e7e5e4" stroke="${esc(lineC)}" stroke-width="1.5" opacity="${op}"/>`);
      }
    }
  }
  // face
  void fs;
  const blink = Math.min(1, Math.max(0, fc.blink));
  for (const eye of [fc.head.eyeL, fc.head.eyeR]) {
    const c = { x: eye.x + fc.head.right.x * fc.gaze.x * fc.head.radius * 0.16, y: eye.y + fc.head.right.y * fc.gaze.x * fc.head.radius * 0.16 };
    if (blink > 0.55) parts.push(line(c.x - fc.head.radius * 0.1, c.y, c.x + fc.head.radius * 0.1, c.y, lineC, 2.5, op));
    else parts.push(`<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${(fc.head.radius * 0.075 * (1 - blink * 0.7)).toFixed(1)}" fill="${esc(lineC)}" opacity="${op}"/>`);
  }
  for (const browC of [fc.head.browL, fc.head.browR]) {
    const bl = fc.head.radius * 0.17;
    parts.push(line(browC.x - fc.head.right.x * bl, browC.y - fc.head.right.y * bl, browC.x + fc.head.right.x * bl, browC.y + fc.head.right.y * bl, fc.colors["hair"] ?? lineC, Math.max(1.5, fc.head.radius * 0.055), op));
  }
  if (fc.params["glasses"]) {
    for (const eye of [fc.head.eyeL, fc.head.eyeR]) parts.push(`<ellipse cx="${eye.x.toFixed(1)}" cy="${eye.y.toFixed(1)}" rx="${(fc.head.radius * 0.29).toFixed(1)}" ry="${(fc.head.radius * 0.25).toFixed(1)}" fill="none" stroke="${esc(lineC)}" stroke-width="${Math.max(1.5, fc.head.radius * 0.035)}" opacity="${op}"/>`);
    parts.push(line(fc.head.eyeL.x, fc.head.eyeL.y, fc.head.eyeR.x, fc.head.eyeR.y, lineC, Math.max(1.5, fc.head.radius * 0.035), op));
  }
  if (fc.params["ageLines"]) {
    for (const eye of [fc.head.eyeL, fc.head.eyeR]) {
      const a = { x: eye.x - fc.head.right.x * fc.head.radius * 0.16 - fc.head.dir.x * fc.head.radius * 0.25, y: eye.y - fc.head.right.y * fc.head.radius * 0.16 - fc.head.dir.y * fc.head.radius * 0.25 };
      const b = { x: eye.x + fc.head.right.x * fc.head.radius * 0.16 - fc.head.dir.x * fc.head.radius * 0.25, y: eye.y + fc.head.right.y * fc.head.radius * 0.16 - fc.head.dir.y * fc.head.radius * 0.25 };
      parts.push(line(a.x, a.y, b.x, b.y, "#744b39", Math.max(1, fc.head.radius * 0.022), op * 0.55));
    }
  }
  const geo = mouthGeometry(fc.mouth.viseme, fc.mouthSet);
  const hasJaw = `${node.id}.jaw` in fs.channels;
  const jaw = hasJaw ? Math.max(geo.openH * 0.75, fc.mouth.jaw) : geo.openH;
  const lipW = hasJaw ? fc.mouth.lipWidth : 0.5;
  const mw = fc.head.radius * (0.30 + lipW * 0.5);
  const mh = fc.head.radius * (0.06 + jaw * 0.34);
  const rotDeg = (Math.atan2(fc.head.dir.y, fc.head.dir.x) + Math.PI / 2) * 180 / Math.PI;
  if (geo.closed && jaw < 0.08) {
    parts.push(line(fc.head.mouthCenter.x - fc.head.right.x * mw, fc.head.mouthCenter.y - fc.head.right.y * mw, fc.head.mouthCenter.x + fc.head.right.x * mw, fc.head.mouthCenter.y + fc.head.right.y * mw, lineC, 2.5, op));
  } else {
    parts.push(`<ellipse cx="${fc.head.mouthCenter.x.toFixed(1)}" cy="${fc.head.mouthCenter.y.toFixed(1)}" rx="${mw.toFixed(1)}" ry="${mh.toFixed(1)}" transform="rotate(${rotDeg.toFixed(1)} ${fc.head.mouthCenter.x.toFixed(1)} ${fc.head.mouthCenter.y.toFixed(1)})" fill="#6d213c" stroke="${esc(lineC)}" stroke-width="1.5" opacity="${op}"/>`);
  }
  // hair spring bones
  let prev = bones["hair1"]?.origin;
  for (const hn of ["hair1", "hair2", "hair3"]) { const hb = bones[hn]; if (hb && prev) parts.push(line(prev.x, prev.y, hb.tip.x, hb.tip.y, fc.colors["hair"] ?? lineC, limbW * 0.6, op)); if (hb) prev = hb.tip; }
  return parts.join("\n");
}
export function renderFrameToSvg(fs: FrameState): string {
  const v = fs.view;
  const viewTransform = `matrix(${v[0].toFixed(6)} ${v[1].toFixed(6)} ${v[2].toFixed(6)} ${v[3].toFixed(6)} ${v[4].toFixed(2)} ${v[5].toFixed(2)})`;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${fs.width}" height="${fs.height}" viewBox="0 0 ${fs.width} ${fs.height}">`);
  if (fs.background.gradientTo) {
    parts.push(`<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${esc(colorToCss(fs.background.color))}"/><stop offset="1" stop-color="${esc(colorToCss(fs.background.gradientTo))}"/></linearGradient></defs>`);
    parts.push(`<rect x="0" y="0" width="${fs.width}" height="${fs.height}" fill="url(#bg)"/>`);
  } else {
    parts.push(`<rect x="0" y="0" width="${fs.width}" height="${fs.height}" fill="${esc(colorToCss(fs.background.color))}"/>`);
  }
  parts.push(`<g transform="${viewTransform}">`);
  const defs: string[] = [];
  let defSeq = 0;
  for (const node of fs.nodes) {
    if (!node.visible) continue;
    if (node.type === "shape" || node.type === "sprite") {
      const shape = node.shape;
      if (shape?.pointsWorld.length) {
        const pts = ptsAttr(shape.pointsWorld);
        const grad = gradientDefFor(node, defSeq++);
        if (grad) defs.push(grad.def);
        const fill = grad ? `url(#${grad.id})` : shape.fill ? colorToCss(shape.fill, node.opacity) : "none";
        const stroke = shape.stroke ? colorToCss(shape.stroke, node.opacity) : (shape.fill && (shape.kind === "polyline" || shape.kind === "line") ? colorToCss(shape.fill, node.opacity) : "none");
        const tag = shape.kind === "polyline" ? "polyline" : shape.kind === "line" ? "polyline" : "polygon";
        const blur = blurDefFor(node, defSeq++);
        if (blur) defs.push(blur.def);
        const blend = node.blendMode ? SVG_BLEND_MODES[node.blendMode] : undefined;
        const extra = `${blend ? ` style="mix-blend-mode:${blend}"` : ""}${blur ? ` filter="url(#${blur.id})"` : ""}`;
        parts.push(`<${tag} points="${pts}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${shape.strokeWidth ?? 3}" stroke-linejoin="round" stroke-linecap="round" opacity="${node.opacity}"${extra}/>`);
      } else if (node.type === "sprite") {
        parts.push(`<rect x="${node.bbox.x}" y="${node.bbox.y}" width="${node.bbox.w}" height="${node.bbox.h}" fill="${esc(colorToCss(node.fill ?? "#888888"))}" opacity="${node.opacity}"/>`);
      }
    } else if (node.type === "text" && node.text !== undefined && !node.screenSpace) {
      const d = node.decomposed;
      const rotDeg = (d.rot * 180) / Math.PI;
      parts.push(`<text x="${d.x.toFixed(1)}" y="${d.y.toFixed(1)}" transform="rotate(${rotDeg.toFixed(1)} ${d.x.toFixed(1)} ${d.y.toFixed(1)})" font-size="${node.fontSize ?? 24}" font-family="sans-serif" fill="${esc(colorToCss(node.fill ?? "#000000"))}" text-anchor="${node.align === "center" ? "middle" : node.align === "right" ? "end" : "start"}" opacity="${node.opacity}">${esc(node.text)}</text>`);
    } else if (node.type === "character" && node.character) {
      parts.push(characterSvg(node, fs));
    }
  }
  if (defs.length) parts.push(`<defs>${defs.join("")}</defs>`);
  parts.push(`</g>`);
  for (const node of fs.nodes) {
    if (node.type !== "text" || !node.screenSpace || !node.visible || !node.text) continue;
    const d = node.decomposed;
    parts.push(`<text x="${d.x.toFixed(1)}" y="${d.y.toFixed(1)}" font-size="${node.fontSize ?? 24}" font-family="${esc(node.fontFamily ?? "sans-serif")}" fill="${esc(colorToCss(node.fill ?? "#ffffff"))}" text-anchor="${node.align === "center" ? "middle" : node.align === "right" ? "end" : "start"}" opacity="${node.opacity}">${esc(node.text)}</text>`);
  }
  if (fs.overlay.opacity > 0.001) parts.push(`<rect x="0" y="0" width="${fs.width}" height="${fs.height}" fill="${esc(colorToCss(fs.overlay.color))}" opacity="${fs.overlay.opacity.toFixed(3)}"/>`);
  parts.push(`</svg>`);
  return parts.join("\n");
}
export function renderSvgSequence(svgFrames: string[]): string { return svgFrames.join("\n<!-- frame -->\n"); }
