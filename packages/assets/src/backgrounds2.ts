import { Mulberry32, type SceneNode } from "@animatic/core";

export interface ParallaxLayerSpec { id: string; depth: number; kind: "skyline" | "hills" | "trees" | "ground"; baseColor?: string }
function rectNode(id: string, x: number, y: number, w: number, h: number, fill: string, z: number): SceneNode {
  return { id, type: "shape", z, shape: { kind: "rect", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill } } as unknown as SceneNode;
}
function ellipseNode(id: string, x: number, y: number, rx: number, ry: number, fill: string, z: number): SceneNode {
  return { id, type: "shape", z, shape: { kind: "ellipse", points: [], rx, ry, fill }, transform: { x, y } } as unknown as SceneNode;
}
function groupNode(id: string, z: number, children: SceneNode[]): SceneNode {
  return { id, type: "group", z, transform: { x: 0, y: 0 }, children } as unknown as SceneNode;
}
/**
 * Procedural parallax background: seeded skyline / hills / trees / ground
 * layers as named groups (`parallax0..N`, depth in the spec list order).
 * Drive them with motion.parallaxFollowTracks for camera parallax.
 */
export function makeParallaxBackground(opts: {
  w: number; h: number; seed?: number | string;
  layers?: ParallaxLayerSpec[];
  skyTop?: string; skyBottom?: string;
} = { w: 1280, h: 720 }): SceneNode[] {
  const { w, h } = opts;
  const rand = new Mulberry32(opts.seed ?? 7);
  const horizon = h * 0.72;
  const layers: ParallaxLayerSpec[] = opts.layers ?? [
    { id: "parallax0", depth: 0.15, kind: "skyline", baseColor: "#334155" },
    { id: "parallax1", depth: 0.45, kind: "hills", baseColor: "#166534" },
    { id: "parallax2", depth: 0.8, kind: "trees", baseColor: "#14532d" },
    { id: "parallax3", depth: 1, kind: "ground", baseColor: "#166534" },
  ];
  const out: SceneNode[] = [];
  out.push(rectNode("bg-sky", 0, 0, w, horizon, opts.skyTop ?? "#7dd3fc", -100));
  out.push(rectNode("bg-skyline-base", 0, horizon - 4, w, 4, "#0f172a", -99));
  layers.forEach((layer, li) => {
    const z = -90 + li * 4;
    const children: SceneNode[] = [];
    if (layer.kind === "skyline") {
      let x = -20;
      let bi = 0;
      while (x < w + 20) {
        const bw = rand.range(46, 110);
        const bh = rand.range(h * 0.12, h * 0.34);
        children.push(rectNode(`${layer.id}-b${bi}`, x, horizon - bh, bw, bh, layer.baseColor ?? "#334155", z));
        // lit windows
        const cols = Math.max(1, Math.floor(bw / 16));
        const rows = Math.max(1, Math.floor(bh / 22));
        for (let wy = 0; wy < rows; wy++) for (let wx = 0; wx < cols; wx++) {
          if (rand.next() < 0.42) children.push(rectNode(`${layer.id}-win${bi}-${wy}-${wx}`, x + 6 + wx * 16, horizon - bh + 8 + wy * 22, 8, 10, rand.next() < 0.7 ? "#fde68a" : "#bae6fd", z + 1));
        }
        x += bw + rand.range(4, 18);
        bi++;
      }
    } else if (layer.kind === "hills") {
      const pts: Array<[number, number]> = [[-20, horizon + 6]];
      for (let x = -20; x <= w + 20; x += 90) pts.push([x, horizon - 10 - rand.range(0, h * 0.09)]);
      pts.push([w + 20, horizon + 6]);
      children.push({ id: `${layer.id}-ridge`, type: "shape", z, shape: { kind: "polygon", points: pts, fill: layer.baseColor ?? "#22c55e" } } as unknown as SceneNode);
    } else if (layer.kind === "trees") {
      let x = 10;
      let ti = 0;
      while (x < w) {
        const th = rand.range(h * 0.1, h * 0.2);
        children.push(rectNode(`${layer.id}-trunk${ti}`, x + 8, horizon - th * 0.4, 7, th * 0.4, "#78350f", z));
        children.push(ellipseNode(`${layer.id}-canopy${ti}`, x + 12, horizon - th * 0.62, rand.range(20, 34), th * 0.36, layer.baseColor ?? "#15803d", z));
        x += rand.range(50, 110);
        ti++;
      }
    } else {
      children.push(rectNode(`${layer.id}-ground`, -40, horizon, w + 80, h - horizon + 40, layer.baseColor ?? "#16a34a", z));
      for (let i = 0; i < 26; i++) {
        children.push(ellipseNode(`${layer.id}-tuft${i}`, rand.range(0, w), horizon + rand.range(8, Math.max(9, h - horizon - 8)), rand.range(6, 16), rand.range(3, 6), "#15803d", z + 1));
      }
    }
    out.push(groupNode(layer.id, z - 1, children));
  });
  return out;
}
export function parallaxLayerSpecs(): ParallaxLayerSpec[] {
  return [
    { id: "parallax0", depth: 0.15, kind: "skyline" },
    { id: "parallax1", depth: 0.45, kind: "hills" },
    { id: "parallax2", depth: 0.8, kind: "trees" },
    { id: "parallax3", depth: 1, kind: "ground" },
  ];
}
