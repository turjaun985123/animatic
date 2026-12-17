/**
 * Classic raster segmentation for auto-rigging flat character images:
 * foreground extraction (alpha or border-color background), connected
 * components, Moore boundary tracing with Douglas-Peucker simplification,
 * and vertical symmetry-axis detection. Pure functions over RGBA buffers —
 * deterministic for identical pixels.
 */
export interface PixelImage { width: number; height: number; data: Uint8ClampedArray }
export interface Region {
  id: string;
  polygon: Array<{ x: number; y: number }>;
  area: number;
  bbox: { x: number; y: number; w: number; h: number };
  centroid: { x: number; y: number };
  meanColor: string;
  neighbors: string[];
}

function hex(c: number): string { return Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0"); }
function rgbHex(r: number, g: number, b: number): string { return `#${hex(r)}${hex(g)}${hex(b)}`; }

/** Foreground mask: alpha channel when present, else border-color distance. */
export function foregroundMask(img: PixelImage): Uint8Array {
  const { width: w, height: h, data } = img;
  const mask = new Uint8Array(w * h);
  let alphaVaries = false;
  let minA = 255;
  for (let i = 3; i < data.length; i += 4) { const a = data[i]!; if (a < minA) minA = a; if (a < 250) alphaVaries = true; }
  if (alphaVaries && minA < 128) {
    for (let i = 0; i < w * h; i++) if (data[i * 4 + 3]! > 24) mask[i] = 1;
    return mask;
  }
  // Background color = median of border pixels (sampled).
  const border: number[][] = [];
  const push = (x: number, y: number) => { const o = (y * w + x) * 4; border.push([data[o]!, data[o + 1]!, data[o + 2]!]); };
  for (let x = 0; x < w; x += 4) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y += 4) { push(0, y); push(w - 1, y); }
  const med = (ch: number) => { const vals = border.map((p) => p[ch]!).sort((a, b) => a - b); return vals[Math.floor(vals.length / 2)] ?? 255; };
  const [br, bg, bb] = [med(0), med(1), med(2)];
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const dr = data[o]! - br, dg = data[o + 1]! - bg, db = data[o + 2]! - bb;
    const dist = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
    if (data[o + 3]! > 24 && dist > 26) mask[i] = 1;
  }
  return mask;
}

interface CompStats { label: number; area: number; minX: number; minY: number; maxX: number; maxY: number; sumX: number; sumY: number; r: number; g: number; b: number; startX: number; startY: number }
export function connectedComponents(mask: Uint8Array, w: number, h: number): { labels: Int32Array; comps: CompStats[] } {
  const labels = new Int32Array(w * h).fill(-1);
  const comps: CompStats[] = [];
  const at = (x: number, y: number) => labels[y * w + x]!;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const idx = y * w + x;
    if (!mask[idx] || labels[idx] !== -1) continue;
    const id = comps.length;
    const comp: CompStats = { label: id, area: 0, minX: x, minY: y, maxX: x, maxY: y, sumX: 0, sumY: 0, r: 0, g: 0, b: 0, startX: x, startY: y };
    const stack = [idx];
    labels[idx] = id;
    while (stack.length) {
      const cur = stack.pop()!;
      const cx = cur % w, cy = Math.floor(cur / w);
      comp.area++; comp.sumX += cx; comp.sumY += cy;
      if (cx < comp.minX) comp.minX = cx; if (cx > comp.maxX) comp.maxX = cx;
      if (cy < comp.minY) comp.minY = cy; if (cy > comp.maxY) comp.maxY = cy;
      if (cy < comp.startY || (cy === comp.startY && cx < comp.startX)) { comp.startY = cy; comp.startX = cx; }
      void at;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (mask[ni] && labels[ni] === -1) { labels[ni] = id; stack.push(ni); }
      }
    }
    comps.push(comp);
  }
  return { labels, comps };
}

const DIRS: Array<[number, number]> = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
/** Moore-neighbor boundary tracing (clockwise) starting at the topmost pixel. */
export function traceContour(labels: Int32Array, w: number, h: number, id: number, startX: number, startY: number): Array<{ x: number; y: number }> {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === id;
  const pts: Array<{ x: number; y: number }> = [];
  let x = startX, y = startY;
  let backDir = 4; // entered from the west
  const maxSteps = w * h * 4;
  for (let step = 0; step < maxSteps; step++) {
    pts.push({ x: x + 0.5, y: y + 0.5 });
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (backDir + k) % 8;
      const [dx, dy] = DIRS[d]!;
      if (inside(x + dx!, y + dy!)) { found = d; break; }
    }
    if (found === -1) break;
    const [dx, dy] = DIRS[found]!;
    const nx = x + dx!, ny = y + dy!;
    // next backtrack: direction clockwise from found is the new background entry
    backDir = (found + 6) % 8;
    x = nx; y = ny;
    if (x === startX && y === startY) break;
  }
  return pts;
}

function perpDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}
export function simplifyPolygon(pts: Array<{ x: number; y: number }>, epsilon: number): Array<{ x: number; y: number }> {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1; keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0, maxI = -1;
    for (let i = a + 1; i < b; i++) { const d = perpDist(pts[i]!, pts[a]!, pts[b]!); if (d > maxD) { maxD = d; maxI = i; } }
    if (maxD > epsilon && maxI > 0) { keep[maxI] = 1; stack.push([a, maxI], [maxI, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function capPolygon(pts: Array<{ x: number; y: number }>, maxPts = 64): Array<{ x: number; y: number }> {
  let eps = 1.2;
  let out = simplifyPolygon(pts, eps);
  while (out.length > maxPts && eps < 64) { eps *= 1.8; out = simplifyPolygon(pts, eps); }
  return out;
}

/** Vertical mirror-symmetry axis of the mask (best IoU over candidate axes). */
export function symmetryAxis(mask: Uint8Array, w: number, h: number): { x: number; score: number } {
  let bestX = w / 2, bestScore = -1;
  for (let ax = Math.floor(w * 0.32); ax <= Math.ceil(w * 0.68); ax += 2) {
    let inter = 0, union = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const m1 = mask[y * w + x] === 1;
      const mx = 2 * ax - x;
      const m2 = mx >= 0 && mx < w ? mask[y * w + mx] === 1 : false;
      if (m1 && m2) inter++;
      if (m1 || m2) union++;
    }
    const score = union ? inter / union : 0;
    if (score > bestScore) { bestScore = score; bestX = ax; }
  }
  return { x: bestX, score: bestScore };
}

export interface SegmentationResult {
  regions: Region[];
  fgArea: number;
  fgBBox: { x: number; y: number; w: number; h: number };
  axis: { x: number; score: number };
  detailRegions: Region[];
}
/** Full classic segmentation: mask -> components -> contours -> regions (+RAG neighbors). */
export function segmentImage(img: PixelImage, opts: { minAreaFrac?: number } = {}): SegmentationResult {
  const { width: w, height: h, data } = img;
  const mask = foregroundMask(img);
  const { labels, comps } = connectedComponents(mask, w, h);
  let fgArea = 0;
  const fgBBox = { x: w, y: h, w: 0, h: 0 };
  let maxX = 0, maxY = 0;
  for (const c of comps) {
    fgArea += c.area;
    fgBBox.x = Math.min(fgBBox.x, c.minX); fgBBox.y = Math.min(fgBBox.y, c.minY);
    maxX = Math.max(maxX, c.maxX); maxY = Math.max(maxY, c.maxY);
  }
  fgBBox.w = Math.max(0, maxX - fgBBox.x + 1); fgBBox.h = Math.max(0, maxY - fgBBox.y + 1);
  // per-component mean color from label map
  const sums = comps.map(() => ({ r: 0, g: 0, b: 0 }));
  for (let i = 0; i < w * h; i++) {
    const id = labels[i]!;
    if (id < 0) continue;
    const s = sums[id]!;
    s.r += data[i * 4]!; s.g += data[i * 4 + 1]!; s.b += data[i * 4 + 2]!;
  }
  const minArea = Math.max(10, fgArea * (opts.minAreaFrac ?? 0.004));
  const regions: Region[] = [];
  const details: Region[] = [];
  const kept: CompStats[] = [];
  for (const c of comps) {
    if (c.area < 4) continue;
    const s = sums[c.label]!;
    const raw = traceContour(labels, w, h, c.label, c.startX, c.startY);
    const region: Region = {
      id: `r${c.label}`,
      polygon: capPolygon(raw),
      area: c.area,
      bbox: { x: c.minX, y: c.minY, w: c.maxX - c.minX + 1, h: c.maxY - c.minY + 1 },
      centroid: { x: c.sumX / c.area, y: c.sumY / c.area },
      meanColor: rgbHex(s.r / c.area, s.g / c.area, s.b / c.area),
      neighbors: [],
    };
    if (c.area >= minArea) { regions.push(region); kept.push(c); }
    else details.push(region);
    void c;
  }
  // Region adjacency graph: bbox overlap or centroid distance < 1.2*(r1+r2)
  const rad = (r: Region) => Math.sqrt(r.area / Math.PI);
  for (const r of regions) {
    for (const o of regions) {
      if (o === r) continue;
      const overlap = !(r.bbox.x + r.bbox.w < o.bbox.x || o.bbox.x + o.bbox.w < r.bbox.x || r.bbox.y + r.bbox.h < o.bbox.y || o.bbox.y + o.bbox.h < r.bbox.y);
      const d = Math.hypot(r.centroid.x - o.centroid.x, r.centroid.y - o.centroid.y);
      if (overlap || d < 1.2 * (rad(r) + rad(o))) r.neighbors.push(o.id);
    }
  }
  return { regions, fgArea, fgBBox, axis: symmetryAxis(mask, w, h), detailRegions: details };
}
