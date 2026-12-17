/**
 * Part labeling + skeleton fitting: turns segmentation regions (raster or
 * flat-SVG geometry) into a template humanoid CharacterDef whose proportions
 * and palette come from the artwork. Missing distal parts are completed from
 * the biped template and recorded; unrecoverable inputs refuse with a
 * structured, fixable error (AutoRigInputError from index.ts).
 */
import type { CharacterDef } from "@animatic/core";
import { buildBlob, buildHumanoid } from "@animatic/rig";
import { AutoRigInputError, doctorRig, type RigDoctorReport } from "./index.js";
import { segmentImage, type PixelImage, type Region } from "./raster.js";

export type BoneRoleName = "head" | "torso" | "upperArm_L" | "forearm_L" | "hand_L" | "upperArm_R" | "forearm_R" | "hand_R" | "thigh_L" | "shin_L" | "foot_L" | "thigh_R" | "shin_R" | "foot_R";
export interface PartLabel { regionId: string; role: string; confidence: number; evidence: string[] }
export interface AutorigReport {
  stages: Array<{ name: string; ms: number; ok: boolean; warnings: string[] }>;
  labels: PartLabel[];
  template: string;
  rigDoctor: RigDoctorReport;
  fixesApplied: Array<{ op: string; path: string; value: unknown }>;
  needsHuman: Array<{ code: string; hint: string }>;
  character: CharacterDef;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function luminance(hex: string): number {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return 128;
  const n = parseInt(m[1]!, 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

interface FitInput { regions: Region[]; details: Region[]; fgBBox: { x: number; y: number; w: number; h: number }; fgArea: number; axisX: number }
interface FitResult { character: CharacterDef; template: string; labels: PartLabel[]; completions: string[]; faceEvidence: string[] }

function fitHumanoid(input: FitInput, targetHeight: number): FitResult {
  const { regions, details, fgBBox, fgArea, axisX } = input;
  const labels: PartLabel[] = [];
  const completions: string[] = [];
  const byId = new Map(regions.map((r) => [r.id, r]));
  const used = new Set<string>();
  const assign = (r: Region | undefined, role: string, confidence: number, evidence: string[]) => {
    if (!r) return;
    used.add(r.id);
    labels.push({ regionId: r.id, role, confidence, evidence });
  };
  // --- head: topmost substantial region in the upper band ---
  const headBand = regions.filter((r) => r.centroid.y < fgBBox.y + fgBBox.h * 0.4 && r.area >= fgArea * 0.015);
  headBand.sort((a, b) => a.centroid.y - b.centroid.y || b.area - a.area);
  const head = headBand.find((r) => r.bbox.w >= fgBBox.w * 0.12) ?? headBand[0];
  if (head) assign(head, "head", 0.9, [`topmost region (centroid y ${Math.round(head.centroid.y)})`, `area ${(100 * head.area / fgArea).toFixed(1)}% of figure`]);
  // --- torso: largest centered region below the head ---
  const torsoCands = regions.filter((r) => r !== head && (!head || r.centroid.y > head.centroid.y) && Math.abs(r.centroid.x - axisX) < fgBBox.w * 0.24);
  torsoCands.sort((a, b) => b.area - a.area);
  const torso = torsoCands[0];
  if (torso) assign(torso, "torso", 0.85, ["largest centered region below head"]);
  // --- arms: side regions beside the torso, upper band ---
  const armPool = regions.filter((r) => !used.has(r.id) && torso !== undefined && r.centroid.y < torso.bbox.y + torso.bbox.h * 1.15 && Math.abs(r.centroid.x - axisX) > torso.bbox.w * 0.42);
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? -1 : 1;
    const sideRegions = armPool.filter((r) => Math.sign(r.centroid.x - axisX || s) === s).sort((a, b) => a.centroid.y - b.centroid.y);
    const upper = sideRegions[0];
    const fore = sideRegions.length > 1 ? sideRegions.slice(1).sort((a, b) => b.area - a.area)[0] : undefined;
    if (upper) assign(upper, `upperArm_${side}`, 0.75, [`${side} side region beside torso`]);
    if (fore && fore !== upper) assign(fore, `forearm_${side}`, 0.65, [`${side} secondary arm region`]);
    else if (upper) completions.push(`forearm_${side} template-completed`);
    // hand: small unused region near the arm's far end
    const armEnd = fore ?? upper;
    if (armEnd) {
      const hand = regions.filter((r) => !used.has(r.id) && r.area < fgArea * 0.05 && Math.hypot(r.centroid.x - armEnd.centroid.x, r.centroid.y - armEnd.centroid.y) < Math.max(armEnd.bbox.w, armEnd.bbox.h) * 1.6 && Math.sign(r.centroid.x - axisX || s) === s)
        .sort((a, b) => a.area - b.area)[0];
      if (hand) assign(hand, `hand_${side}`, 0.6, [`small region beyond ${side} arm end`]);
      else completions.push(`hand_${side} template-completed`);
    }
  }
  // --- legs: elongated regions below the torso ---
  const legPool = regions.filter((r) => !used.has(r.id) && torso !== undefined && r.centroid.y > torso.centroid.y + torso.bbox.h * 0.2);
  const legLike = (r: Region) => r.bbox.h >= r.bbox.w * 1.25;
  let shinL: Region | undefined, shinR: Region | undefined, thighL: Region | undefined, thighR: Region | undefined;
  const legsBySide = (side: "L" | "R") => {
    const s = side === "L" ? -1 : 1;
    const list = legPool.filter((r) => Math.sign(r.centroid.x - axisX || s) === s).sort((a, b) => a.centroid.y - b.centroid.y);
    const vertical = list.filter(legLike);
    const pick = vertical.length ? vertical : list;
    return { first: pick[0], rest: pick.slice(1) };
  };
  for (const side of ["L", "R"] as const) {
    const { first, rest } = legsBySide(side);
    if (first) { if (side === "L") thighL = first; else thighR = first; assign(first, `thigh_${side}`, 0.75, [`${side} leg region below torso`]); }
    const shin = rest.sort((a, b) => b.area - a.area)[0];
    if (shin) { if (side === "L") shinL = shin; else shinR = shin; assign(shin, `shin_${side}`, 0.65, [`${side} lower leg region`]); }
    else if (first) completions.push(`shin_${side} template-completed`);
  }
  if (!thighL && !thighR) {
    const wide = legPool.sort((a, b) => b.area - a.area)[0];
    if (wide) { assign(wide, "thigh_L", 0.5, ["single wide lower-body region (skirt/pants block)"]); completions.push("thigh_R/shins/foot template-completed from wide lower region"); }
  }
  // --- feet / shoes: small horizontal regions at the very bottom ---
  const feet = regions.filter((r) => !used.has(r.id) && r.centroid.y > fgBBox.y + fgBBox.h * 0.88 && r.bbox.w >= r.bbox.h);
  feet.sort((a, b) => a.centroid.y - b.centroid.y);
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? -1 : 1;
    const f = feet.find((r) => Math.sign(r.centroid.x - axisX || s) === s);
    if (f) assign(f, `foot_${side}`, 0.6, [`bottom ${side} foot region`]);
    else completions.push(`foot_${side} template-completed`);
  }
  // --- face evidence + hair color from detail regions inside the head box ---
  const faceEvidence: string[] = [];
  let hairColor = "#26221f";
  if (head) {
    const inHead = details.filter((r) => r.centroid.x >= head.bbox.x && r.centroid.x <= head.bbox.x + head.bbox.w && r.centroid.y >= head.bbox.y && r.centroid.y <= head.bbox.y + head.bbox.h);
    const dark = inHead.filter((r) => luminance(r.meanColor) < 90);
    if (dark.length >= 2) faceEvidence.push(`detected ${dark.length} dark face details inside head region`);
    const hairReg = inHead.filter((r) => r.centroid.y < head.bbox.y + head.bbox.h * 0.35 && luminance(r.meanColor) < 110).sort((a, b) => b.area - a.area)[0];
    if (hairReg) hairColor = hairReg.meanColor;
    if (inHead.length) faceEvidence.push(`${inHead.length} detail region(s) in head (eyes/mouth slots synthesized procedurally if absent)`);
  }
  // --- proportions -> template builder scales ---
  const scale = targetHeight / Math.max(1, fgBBox.h);
  const legBottomImg = Math.max(thighL?.bbox.y ?? 0, thighR?.bbox.y ?? 0, shinL?.bbox.y ?? 0, shinR?.bbox.y ?? 0, fgBBox.y + fgBBox.h * 0.9);
  const hipYImg = torso ? torso.bbox.y + torso.bbox.h * 0.72 : fgBBox.y + fgBBox.h * 0.55;
  const headScale = head ? clamp((head.bbox.h * scale) / (0.17 * targetHeight), 0.55, 2.0) : 1;
  const legScale = clamp(((legBottomImg - hipYImg) * scale) / (0.46 * targetHeight), 0.6, 1.5);
  const torsoScale = torso ? clamp((torso.bbox.h * scale) / (0.30 * targetHeight), 0.65, 1.45) : 1;
  const shoulderScale = torso ? clamp((torso.bbox.w * scale) / (2 * 0.105 * targetHeight), 0.7, 1.7) : 1;
  const armRegion = labels.find((l) => l.role.startsWith("upperArm")) ? byId.get(labels.find((l) => l.role.startsWith("upperArm"))!.regionId) : undefined;
  const armScale = armRegion ? clamp((Math.max(armRegion.bbox.h, armRegion.bbox.w) * scale) / (0.17 * targetHeight), 0.6, 1.6) : 1;
  const headRatio = head ? head.bbox.h / fgBBox.h : 0.17;
  const template = headRatio > 0.27 ? "biped-chibi" : "biped";
  const colors: Record<string, string> = {
    skin: head?.meanColor ?? "#f2c29b",
    shirt: torso?.meanColor ?? "#3b82f6",
    pants: (thighL ?? thighR)?.meanColor ?? "#374151",
    hair: hairColor,
    shoe: feet[0]?.meanColor ?? "#17181c",
  };
  const base = { height: targetHeight, seed: 1, headScale, legScale, torsoScale, armScale, shoulderScale, colors, lineWeight: Math.max(2, targetHeight * 0.02) };
  const character = template === "biped-chibi" && headRatio > 0.34 ? buildBlob({ ...base, headScale: Math.max(1.35, headScale) }) : buildHumanoid(base);
  return { character, template: template === "biped-chibi" && headRatio > 0.34 ? "blob" : template, labels, completions, faceEvidence };
}

function timedStage<T>(name: string, fn: () => T, stages: AutorigReport["stages"]): T {
  const t0 = performance.now();
  try {
    const out = fn();
    stages.push({ name, ms: Math.round((performance.now() - t0) * 10) / 10, ok: true, warnings: [] });
    return out;
  } catch (e) {
    stages.push({ name, ms: Math.round((performance.now() - t0) * 10) / 10, ok: false, warnings: [e instanceof Error ? e.message : String(e)] });
    throw e;
  }
}

/** Full raster pipeline: pixels -> segmentation -> labels -> fitted rig + report. */
export function autoRigImage(img: PixelImage, opts: { targetHeight?: number; minAreaFrac?: number } = {}): AutorigReport {
  const stages: AutorigReport["stages"] = [];
  const seg = timedStage("segmentation", () => segmentImage(img, { minAreaFrac: opts.minAreaFrac }), stages);
  if (seg.fgArea < img.width * img.height * 0.005) {
    throw new AutoRigInputError("Foreground is nearly empty (subject not found).", "Use an image with a distinct character on a plain or transparent background, covering at least ~1% of the frame.");
  }
  const fit = timedStage("label+fit", () => fitHumanoid({ regions: seg.regions, details: seg.detailRegions, fgBBox: seg.fgBBox, fgArea: seg.fgArea, axisX: seg.axis.x }, opts.targetHeight ?? 220), stages);
  const report = timedStage("validation", () => doctorRig(fit.character), stages);
  const needsHuman: AutorigReport["needsHuman"] = [];
  if (!fit.labels.some((l) => l.role === "head")) needsHuman.push({ code: "HEAD_NOT_FOUND", hint: "No head region was classified. Draw the head as a separate shape above the torso, or use named layers (autoRigSvg)." });
  if (!fit.labels.some((l) => l.role === "torso")) needsHuman.push({ code: "TORSO_NOT_FOUND", hint: "No torso region was classified. Separate torso/clothing color from head and legs, or use named layers." });
  const fixesApplied = fit.completions.map((c) => ({ op: "template-complete", path: "/rig/bones", value: c }));
  return { stages, labels: fit.labels, template: fit.template, rigDoctor: report, fixesApplied, needsHuman, character: fit.character };
}

function polygonAreaCentroid(poly: Array<{ x: number; y: number }>): { area: number; cx: number; cy: number } {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
    const cross = p.x * q.y - q.x * p.y;
    a += cross; cx += (p.x + q.x) * cross; cy += (p.y + q.y) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-6) {
    const mx = poly.reduce((s, p) => s + p.x, 0) / Math.max(1, poly.length);
    const my = poly.reduce((s, p) => s + p.y, 0) / Math.max(1, poly.length);
    return { area: 0, cx: mx, cy: my };
  }
  return { area: Math.abs(a), cx: cx / (6 * a), cy: cy / (6 * a) };
}
function normColor(fill: string): string {
  const m = fill.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return "#888888";
  let h = m[1]!.toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return `#${h}`;
}
/** Flat (unnamed) SVG -> regions from shape geometry -> same labeling/fitting. */
export function autoRigFlatSvg(svg: string, opts: { targetHeight?: number } = {}): AutorigReport {
  if (!/<svg\b/i.test(svg)) throw new AutoRigInputError("Input is not an SVG document.", "Pass SVG text with an <svg> root element.");
  const stages: AutorigReport["stages"] = [];
  const regions: Region[] = [];
  const pushRegion = (idHint: string | undefined, poly: Array<{ x: number; y: number }>, fill: string) => {
    if (poly.length < 3) return;
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const { area, cx, cy } = polygonAreaCentroid(poly);
    regions.push({
      id: idHint ?? `s${regions.length}`,
      polygon: poly,
      area: Math.max(1, area),
      bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
      centroid: { x: cx, y: cy },
      meanColor: normColor(fill),
      neighbors: [],
    });
  };
  const attrsOf = (tag: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]!] = m[2] ?? m[3] ?? "";
    return out;
  };
  const num = (v: string | undefined, d = 0) => { const n = Number(v ?? d); return Number.isFinite(n) ? n : d; };
  for (const m of svg.matchAll(/<rect\b([^>]*)\/?>/gi)) {
    const a = attrsOf(m[1] ?? ""); const x = num(a["x"]), y = num(a["y"]), w = num(a["width"]), h = num(a["height"]);
    if (w > 0 && h > 0) pushRegion(a["id"], [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], a["fill"] ?? "#000000");
  }
  for (const m of svg.matchAll(/<circle\b([^>]*)\/?>/gi)) {
    const a = attrsOf(m[1] ?? ""); const cx = num(a["cx"]), cy = num(a["cy"]), r = num(a["r"]);
    if (r > 0) pushRegion(a["id"], Array.from({ length: 20 }, (_, i) => { const t = (i / 20) * Math.PI * 2; return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }; }), a["fill"] ?? "#000000");
  }
  for (const m of svg.matchAll(/<ellipse\b([^>]*)\/?>/gi)) {
    const a = attrsOf(m[1] ?? ""); const cx = num(a["cx"]), cy = num(a["cy"]), rx = num(a["rx"]), ry = num(a["ry"]);
    if (rx > 0 && ry > 0) pushRegion(a["id"], Array.from({ length: 20 }, (_, i) => { const t = (i / 20) * Math.PI * 2; return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }; }), a["fill"] ?? "#000000");
  }
  for (const m of svg.matchAll(/<polygon\b([^>]*)\/?>/gi)) {
    const a = attrsOf(m[1] ?? "");
    const nums = (a["points"] ?? "").trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
    const poly: Array<{ x: number; y: number }> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) poly.push({ x: nums[i]!, y: nums[i + 1]! });
    if (poly.length >= 3) pushRegion(a["id"], poly, a["fill"] ?? "#000000");
  }
  for (const m of svg.matchAll(/<path\b([^>]*)\/?>/gi)) {
    const a = attrsOf(m[1] ?? "");
    const d = a["d"] ?? "";
    if (/[CcSsQqTtAa]/.test(d)) continue; // curves unsupported in flat ingest — named/grouped path preferred
    const toks = d.match(/[MLHVZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
    const poly: Array<{ x: number; y: number }> = [];
    let cx = 0, cy = 0, cmd = "";
    const nums: number[] = [];
    const flush = () => {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        if (cmd === "M" || cmd === "L") { cx = nums[i]!; cy = nums[i + 1]!; }
        else if (cmd === "H") { cx = nums[i]!; }
        else if (cmd === "V") { cy = nums[i]!; }
        poly.push({ x: cx, y: cy });
      }
      nums.length = 0;
    };
    for (const tok of toks) {
      if (/^[MLHVZ]$/i.test(tok)) { if (nums.length) flush(); cmd = tok.toUpperCase(); }
      else nums.push(Number(tok));
    }
    if (nums.length) flush();
    if (poly.length >= 3) pushRegion(a["id"], poly, a["fill"] ?? "#000000");
  }
  if (!regions.length) throw new AutoRigInputError("No rasterizable shapes were found in the flat SVG.", "Use rect/circle/ellipse/polygon shapes with fills, or named bone groups via autoRigSvg.");
  const fgBBox = { x: Math.min(...regions.map((r) => r.bbox.x)), y: Math.min(...regions.map((r) => r.bbox.y)), w: 0, h: 0 };
  fgBBox.w = Math.max(...regions.map((r) => r.bbox.x + r.bbox.w)) - fgBBox.x;
  fgBBox.h = Math.max(...regions.map((r) => r.bbox.y + r.bbox.h)) - fgBBox.y;
  const fgArea = regions.reduce((s, r) => s + r.area, 0);
  const axisX = fgBBox.x + fgBBox.w / 2;
  const fit = timedStage("label+fit", () => fitHumanoid({ regions, details: [], fgBBox, fgArea, axisX }, opts.targetHeight ?? 220), stages);
  const report = timedStage("validation", () => doctorRig(fit.character), stages);
  const needsHuman: AutorigReport["needsHuman"] = [];
  if (!fit.labels.some((l) => l.role === "head")) needsHuman.push({ code: "HEAD_NOT_FOUND", hint: "No head shape was classified. Add a distinct head circle/ellipse above the torso." });
  if (!fit.labels.some((l) => l.role === "torso")) needsHuman.push({ code: "TORSO_NOT_FOUND", hint: "No torso shape was classified. Separate the torso shape by color/position." });
  return { stages, labels: fit.labels, template: fit.template, rigDoctor: report, fixesApplied: fit.completions.map((c) => ({ op: "template-complete", path: "/rig/bones", value: c })), needsHuman, character: fit.character };
}
