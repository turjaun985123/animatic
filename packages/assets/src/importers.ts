import { scalarTrack, discreteTrack, deg, type SceneNode, type CharacterDef, type BoneDef, type Track } from "@animatic/core";
import { createRig, solveFK } from "@animatic/rig";

export interface ImportResult<T = unknown> { value: T; warnings: string[] }
function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w-]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) out[m[1]!] = m[2]!;
  return out;
}
function parseTransformAttr(t: string | undefined): { x: number; y: number; rot: number; scaleX: number; scaleY: number; pivotX: number; pivotY: number } {
  const out = { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1, pivotX: 0, pivotY: 0 };
  if (!t) return out;
  for (const m of t.matchAll(/(translate|scale|rotate)\s*\(([^)]+)\)/g)) {
    const kind = m[1]!, nums = m[2]!.split(/[\s,]+/).map(Number);
    if (kind === "translate") { out.x = nums[0] ?? 0; out.y = nums[1] ?? 0; }
    else if (kind === "scale") { out.scaleX = nums[0] ?? 1; out.scaleY = nums[1] ?? nums[0] ?? 1; }
    else if (kind === "rotate") out.rot = deg(nums[0] ?? 0);
  }
  return out;
}
function flattenPath(d: string, warnings: string[]): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const tokens = d.match(/[MLHVZCQmlhvzcq]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  let i = 0, cx = 0, cy = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const cmd = tokens[i++]!;
    if (cmd === "M" || cmd === "L") { cx = num(); cy = num(); pts.push([cx, cy]); }
    else if (cmd === "H") { cx = num(); pts.push([cx, cy]); }
    else if (cmd === "V") { cy = num(); pts.push([cx, cy]); }
    else if (cmd === "C") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
      for (let s = 1; s <= 12; s++) {
        const u = s / 12, v = 1 - u;
        pts.push([
          v * v * v * cx + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3,
          v * v * v * cy + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3,
        ]);
      }
      cx = x3; cy = y3;
    } else if (cmd === "Q") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num();
      for (let s = 1; s <= 10; s++) {
        const u = s / 10, v = 1 - u;
        pts.push([v * v * cx + 2 * v * u * x1 + u * u * x2, v * v * cy + 2 * v * u * y1 + u * u * y2]);
      }
      cx = x2; cy = y2;
    } else if (cmd === "Z") {
      // close implicitly via polygon kind
    } else if (/[a-z]/.test(cmd)) {
      warnings.push(`SVG path command "${cmd}" (relative) unsupported — points may be off`);
      // relative commands: consume pairs as absolutes (best effort)
      if (i + 1 < tokens.length) { cx += num(); cy += num(); pts.push([cx, cy]); }
    }
  }
  return pts;
}
/**
 * Layered SVG import (documented subset): groups -> group nodes (data-pivot
 * sets pivot), rect/circle/ellipse/line/polyline/polygon/path(M,L,H,V,C,Q,Z).
 * Gradients/text/images/use are dropped with warnings.
 */
export function importSvgLayered(svgText: string): ImportResult<SceneNode[]> {
  const warnings: string[] = [];
  const root: SceneNode[] = [];
  const stack: SceneNode[][] = [root];
  const groupStack: Array<{ x: number; y: number }> = [{ x: 0, y: 0 }];
  let counter = 0;
  const tagRe = /<(\/?)(g|rect|circle|ellipse|line|polyline|polygon|path|defs|linearGradient|radialGradient|text|image|use)\b([^>]*)>/g;
  let m: RegExpExecArray | null;
  const currentGroupOffset = () => groupStack[groupStack.length - 1]!;
  while ((m = tagRe.exec(svgText)) !== null) {
    const closing = m[1] === "/";
    const tag = m[2]!;
    const attrText = m[3] ?? "";
    const selfClosing = /\/\s*$/.test(attrText);
    if (tag === "defs" || tag === "linearGradient" || tag === "radialGradient") {
      if (!closing && !warnings.some((w) => w.includes("gradient"))) warnings.push("SVG gradients dropped (solid fills used)");
      continue;
    }
    if (tag === "text" || tag === "image" || tag === "use") {
      if (!closing) warnings.push(`SVG <${tag}> dropped (unsupported in layered import)`);
      continue;
    }
    if (tag === "g") {
      if (closing) { stack.pop(); groupStack.pop(); continue; }
      const at = attrsOf(attrText);
      const tr = parseTransformAttr(at["transform"]);
      const pivotM = (at["data-pivot"] ?? "").split(/[,\s]+/).map(Number);
      if (pivotM.length === 2) { tr.pivotX = pivotM[0]!; tr.pivotY = pivotM[1]!; }
      const node: SceneNode = { id: at["id"] ?? `svg-group-${counter++}`, type: "group", transform: tr, children: [] } as unknown as SceneNode;
      stack[stack.length - 1]!.push(node);
      const parentOffset = currentGroupOffset();
      groupStack.push({ x: parentOffset.x + tr.x, y: parentOffset.y + tr.y });
      if (!selfClosing) stack.push((node as unknown as { children: SceneNode[] }).children);
      else { groupStack.pop(); }
      continue;
    }
    if (closing) continue;
    const at = attrsOf(attrText);
    const fill = at["fill"] && at["fill"] !== "none" ? at["fill"] : undefined;
    const stroke = at["stroke"] && at["stroke"] !== "none" ? at["stroke"] : undefined;
    const sw = at["stroke-width"] ? Number(at["stroke-width"]) : undefined;
    const tr = parseTransformAttr(at["transform"]);
    const off = currentGroupOffset();
    const baseTransform = { x: tr.x + off.x * 0, y: tr.y + off.y * 0, rot: tr.rot, scaleX: tr.scaleX, scaleY: tr.scaleY, pivotX: tr.pivotX, pivotY: tr.pivotY };
    void baseTransform;
    let shape: SceneNode | null = null;
    const id = at["id"] ?? `svg-${counter++}`;
    const withinGroup = stack.length > 1;
    const nodeTransform = withinGroup ? tr : { ...tr, x: tr.x + off.x, y: tr.y + off.y };
    if (tag === "rect") {
      const x = Number(at["x"] ?? 0), y = Number(at["y"] ?? 0), w = Number(at["width"] ?? 0), h = Number(at["height"] ?? 0);
      shape = { id, type: "shape", shape: { kind: "rect", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], ...(fill ? { fill } : {}), ...(stroke ? { stroke, strokeWidth: sw } : {}) }, transform: nodeTransform } as unknown as SceneNode;
    } else if (tag === "circle") {
      const cx = Number(at["cx"] ?? 0), cy = Number(at["cy"] ?? 0), r = Number(at["r"] ?? 0);
      shape = { id, type: "shape", shape: { kind: "ellipse", points: [], rx: r, ry: r, ...(fill ? { fill } : {}), ...(stroke ? { stroke, strokeWidth: sw } : {}) }, transform: { ...nodeTransform, x: nodeTransform.x + cx, y: nodeTransform.y + cy } } as unknown as SceneNode;
    } else if (tag === "ellipse") {
      const cx = Number(at["cx"] ?? 0), cy = Number(at["cy"] ?? 0);
      shape = { id, type: "shape", shape: { kind: "ellipse", points: [], rx: Number(at["rx"] ?? 0), ry: Number(at["ry"] ?? 0), ...(fill ? { fill } : {}), ...(stroke ? { stroke, strokeWidth: sw } : {}) }, transform: { ...nodeTransform, x: nodeTransform.x + cx, y: nodeTransform.y + cy } } as unknown as SceneNode;
    } else if (tag === "line") {
      shape = { id, type: "shape", shape: { kind: "line", points: [[Number(at["x1"] ?? 0), Number(at["y1"] ?? 0)], [Number(at["x2"] ?? 0), Number(at["y2"] ?? 0)]], ...(stroke ? { stroke, strokeWidth: sw ?? 3 } : fill ? { fill } : {}) }, transform: nodeTransform } as unknown as SceneNode;
    } else if (tag === "polyline" || tag === "polygon") {
      const pts = (at["points"] ?? "").trim().split(/[\s,]+/).map(Number);
      const points: Array<[number, number]> = [];
      for (let i = 0; i + 1 < pts.length; i += 2) points.push([pts[i]!, pts[i + 1]!]);
      shape = { id, type: "shape", shape: { kind: tag === "polygon" ? "polygon" : "polyline", points, ...(fill ? { fill } : {}), ...(stroke ? { stroke, strokeWidth: sw } : {}) }, transform: nodeTransform } as unknown as SceneNode;
    } else if (tag === "path") {
      const pts = flattenPath(at["d"] ?? "", warnings);
      shape = { id, type: "shape", shape: { kind: "path", points: pts, ...(fill ? { fill } : {}), ...(stroke ? { stroke, strokeWidth: sw } : {}) }, transform: nodeTransform } as unknown as SceneNode;
    }
    if (shape) stack[stack.length - 1]!.push(shape);
  }
  return { value: root, warnings };
}
interface SpineBone { name: string; parent?: string; length?: number; x?: number; y?: number; rotation?: number }
interface SpineSkinAttachment { name?: string; x?: number; y?: number; width?: number; height?: number; color?: string }
/** Spine JSON import (best-effort subset documented in BANGLA/API docs): bones + role mapping + rotation/translation tracks. */
export function importSpine(jsonText: string): ImportResult<{ character: CharacterDef; animations: Record<string, Track[]> }> {
  const warnings: string[] = [];
  const data = JSON.parse(jsonText) as {
    skeleton?: { bones?: SpineBone[] };
    skins?: Array<{ attachments?: Record<string, Record<string, SpineSkinAttachment>> }>;
    animations?: Record<string, { bones?: Record<string, { rotate?: Array<{ time: number; angle: number }>; translate?: Array<{ time: number; x?: number; y?: number }> }> }>;
  };
  const spineBones = data.skeleton?.bones ?? [];
  if (!spineBones.length) throw new Error("Spine JSON has no skeleton.bones");
  const bones: BoneDef[] = spineBones.map((b) => ({
    name: b.name, parent: b.parent ?? null,
    x: b.x ?? 0, y: -(b.y ?? 0), rot: deg(b.rotation ?? 0), length: b.length ?? 0,
  }));
  const roleOf = (name: string): string | null => {
    const n = name.toLowerCase();
    if (n.includes("head")) return "head";
    if (n.includes("hips") || n.includes("pelvis")) return "hips";
    if (n.includes("chest") || n.includes("torso") || n.includes("spine")) return "torso";
    if (n.includes("upperarm") || n.includes("shoulder")) return n.includes("l") && !n.includes("r") ? "upperArm_L" : "upperArm_R";
    if (n.includes("forearm") || n.includes("elbow")) return "forearm_R";
    if (n.includes("hand") || n.includes("wrist")) return "hand_R";
    if (n.includes("thigh") || n.includes("hip_")) return n.includes("l") ? "thigh_L" : "thigh_R";
    if (n.includes("shin") || n.includes("knee")) return "shin_R";
    if (n.includes("foot")) return "foot_R";
    return null;
  };
  const roles: Record<string, string> = {};
  for (const b of bones) { const role = roleOf(b.name); if (role && !roles[role]) roles[role] = b.name; }
  if (!roles["head"]) warnings.push("Spine import: no head-like bone found (role 'head' unmapped)");
  const def: CharacterDef = {
    kind: "humanoid", seed: 1, height: 300,
    params: {}, colors: {}, lineWeight: 5, mouthSet: "vis9", eyeStyle: "dot",
    roles, rig: { bones }, springs: [],
  };
  // estimate height from rest FK extents
  try {
    const rig = createRig(def);
    const fk = solveFK(rig);
    let minY = Infinity, maxY = -Infinity;
    for (const b of Object.values(fk)) { minY = Math.min(minY, b.origin.y, b.tip.y); maxY = Math.max(maxY, b.origin.y, b.tip.y); }
    if (Number.isFinite(minY) && Number.isFinite(maxY)) def.height = Math.max(10, maxY - minY);
  } catch { warnings.push("Spine height estimation failed; default 300 used"); }
  const animations: Record<string, Track[]> = {};
  for (const [animName, anim] of Object.entries(data.animations ?? {})) {
    const tracks: Track[] = [];
    for (const [boneName, timeline] of Object.entries(anim.bones ?? {})) {
      const bone = bones.find((b) => b.name === boneName);
      if (!bone) { warnings.push(`Spine animation "${animName}": unknown bone ${boneName} skipped`); continue; }
      if (timeline.rotate?.length) {
        tracks.push(scalarTrack(`{char}.${boneName}.rot`, timeline.rotate.map((k) => ({ t: k.time, v: deg(k.angle) - (bone.rot ?? 0) }))) as unknown as Track);
      }
      if (timeline.translate?.length) {
        tracks.push(scalarTrack(`{char}.${boneName}.x`, timeline.translate.map((k) => ({ t: k.time, v: k.x ?? 0 }))) as unknown as Track);
        tracks.push(scalarTrack(`{char}.${boneName}.y`, timeline.translate.map((k) => ({ t: k.time, v: -(k.y ?? 0) }))) as unknown as Track);
      }
    }
    animations[animName] = tracks;
  }
  if (data.skins?.length) warnings.push(`Spine skins (${data.skins.length}) not imported as art — attachments listed in docs subset`);
  return { value: { character: def, animations }, warnings };
}
interface LottieKeyframe { t: number; s?: number[] }
function lottieNums(v: unknown): number[] | undefined {
  if (!v || typeof v !== "object") return undefined;
  const k = (v as { k?: unknown })["k"];
  return Array.isArray(k) ? (k as number[]) : undefined;
}
function lottieTrackValues(ks: unknown): Array<{ t: number; v: number[] }> | null {
  if (!ks || typeof ks !== "object") return null;
  const obj = ks as { a?: number; k?: unknown };
  if (obj.a === 0 && Array.isArray(obj.k)) return [{ t: 0, v: obj.k as number[] }];
  if (Array.isArray(obj.k)) {
    const out: Array<{ t: number; v: number[] }> = [];
    for (const kf of obj.k as Array<{ t: number; s?: number[] }>) {
      if (typeof kf.t === "number") out.push({ t: kf.t, v: kf.s ?? [] });
    }
    return out.length ? out : null;
  }
  return null;
}
/** Lottie import (read-only subset: shape layers rect/ellipse/path + transform tracks). */
export function importLottie(jsonText: string, opts: { fps?: number } = {}): ImportResult<{ nodes: SceneNode[]; tracks: Track[] }> {
  const warnings: string[] = [];
  const data = JSON.parse(jsonText) as { layers?: Array<Record<string, unknown>>; fr?: number };
  const fps = opts.fps ?? data.fr ?? 30;
  const nodes: SceneNode[] = [];
  const tracks: Track[] = [];
  const layers = data.layers ?? [];
  layers.forEach((layer, li) => {
    const ty = Number(layer["ty"] ?? -1);
    if (ty !== 4) { warnings.push(`Lottie layer ${li} type ${ty} skipped (only shape layers imported)`); return; }
    const name = String(layer["nm"] ?? `layer${li}`).replace(/[^A-Za-z0-9_-]/g, "_");
    const shapes = (layer["shapes"] as Array<Record<string, unknown>> | undefined) ?? [];
    const children: SceneNode[] = [];
    shapes.forEach((sh, si) => {
      const type = String(sh["ty"] ?? "");
      const fillOp = (sh["fl"] as Record<string, unknown> | undefined)?.["c"];
      const fillK = lottieNums(fillOp);
      const fill = fillK && fillK.length >= 3 ? `rgb(${Math.round(fillK[0]! * 255)},${Math.round(fillK[1]! * 255)},${Math.round(fillK[2]! * 255)})` : undefined;
      if (type === "rc") {
        const sz = lottieNums(sh["s"]) ?? [10, 10];
        const p0 = lottieNums(sh["p"]) ?? [0, 0];
        const hw = (sz[0] ?? 10) / 2, hh = (sz[1] ?? 10) / 2;
        children.push({ id: `${name}-rect${si}`, type: "shape", shape: { kind: "rect", points: [[p0[0]! - hw, p0[1]! - hh], [p0[0]! + hw, p0[1]! - hh], [p0[0]! + hw, p0[1]! + hh], [p0[0]! - hw, p0[1]! + hh]], ...(fill ? { fill } : {}) } } as unknown as SceneNode);
      } else if (type === "el") {
        const sz = lottieNums(sh["s"]) ?? [10, 10];
        const p0 = lottieNums(sh["p"]) ?? [0, 0];
        children.push({ id: `${name}-ellipse${si}`, type: "shape", shape: { kind: "ellipse", points: [], rx: (sz[0] ?? 10) / 2, ry: (sz[1] ?? 10) / 2, ...(fill ? { fill } : {}) }, transform: { x: p0[0]!, y: p0[1]! } } as unknown as SceneNode);
      } else if (type === "sh") {
        const ks = sh["ks"] as { k?: Array<{ s?: { v?: number[][] } }> } | undefined;
        const verts = ks?.k?.[0]?.s?.v ?? [];
        const points = verts.map((v) => [v[0]!, v[1]!] as [number, number]);
        if (points.length >= 2) children.push({ id: `${name}-path${si}`, type: "shape", shape: { kind: "polygon", points, ...(fill ? { fill } : {}) } } as unknown as SceneNode);
      } else {
        warnings.push(`Lottie shape type "${type}" in layer ${name} skipped`);
      }
    });
    const ks = layer["ks"] as Record<string, unknown> | undefined;
    const groupNode: SceneNode = { id: name, type: "group", transform: { x: 0, y: 0 }, children } as unknown as SceneNode;
    nodes.push(groupNode);
    if (ks) {
      const pos = lottieTrackValues(ks["p"]);
      if (pos) {
        tracks.push(scalarTrack(`${name}.x`, pos.map((k) => ({ t: k.t / fps, v: k.v[0] ?? 0 }))) as unknown as Track);
        tracks.push(scalarTrack(`${name}.y`, pos.map((k) => ({ t: k.t / fps, v: k.v[1] ?? 0 }))) as unknown as Track);
      }
      const rot = lottieTrackValues(ks["r"]);
      if (rot) tracks.push(scalarTrack(`${name}.rot`, rot.map((k) => ({ t: k.t / fps, v: deg(k.v[0] ?? 0) }))) as unknown as Track);
      const scl = lottieTrackValues(ks["s"]);
      if (scl) {
        tracks.push(scalarTrack(`${name}.scaleX`, scl.map((k) => ({ t: k.t / fps, v: (k.v[0] ?? 100) / 100 }))) as unknown as Track);
        tracks.push(scalarTrack(`${name}.scaleY`, scl.map((k) => ({ t: k.t / fps, v: (k.v[1] ?? k.v[0] ?? 100) / 100 }))) as unknown as Track);
      }
      const op = lottieTrackValues(ks["o"]);
      if (op) tracks.push(scalarTrack(`${name}.opacity`, op.map((k) => ({ t: k.t / fps, v: (k.v[0] ?? 100) / 100 }))) as unknown as Track);
    }
  });
  return { value: { nodes, tracks }, warnings };
}
export interface PngSequenceManifest { frames: string[]; fps?: number; width?: number; height?: number }
/** PNG-sequence manifest import: sprite node + looping discrete src track. */
export function importPngSequence(manifest: PngSequenceManifest, opts: { id?: string; baseDir?: string } = {}): ImportResult<{ node: SceneNode; tracks: Track[] }> {
  if (!manifest.frames.length) throw new Error("PNG sequence manifest has no frames");
  const fps = manifest.fps ?? 24;
  const id = opts.id ?? "pngseq";
  const joinPath = (p: string) => opts.baseDir ? `${opts.baseDir.replace(/\/$/, "")}/${p}` : p;
  const node: SceneNode = {
    id, type: "sprite", src: joinPath(manifest.frames[0]!),
    shape: { kind: "rect", points: [[0, 0], [manifest.width ?? 100, 0], [manifest.width ?? 100, manifest.height ?? 100], [0, manifest.height ?? 100]] },
  } as unknown as SceneNode;
  const duration = manifest.frames.length / fps;
  const keys = manifest.frames.map((f, i) => ({ t: (i * duration) / manifest.frames.length, v: joinPath(f) }));
  const track = discreteTrack(`${id}.src`, keys, { loop: "loop" }) as unknown as Track;
  return { value: { node, tracks: [track] }, warnings: [] };
}
export function instantiateClipTracks(tracks: Track[], charId: string): Track[] {
  return tracks.map((tr) => ({ ...tr, target: tr.target.replace("{char}", charId) }));
}
