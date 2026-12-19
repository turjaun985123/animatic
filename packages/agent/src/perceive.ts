import { renderFrame, worldToScreenRect, sceneEnd, type SceneDocument, type FrameState } from "@animatic/core";

export interface ActionMeta { character: string; action: string; at: number; duration: number }
export interface NodeDescription {
  id: string; name: string; type: string; visible: boolean; opacity: number;
  world: { x: number; y: number }; screen: { x: number; y: number };
  screenBbox: { x: number; y: number; w: number; h: number };
  offScreen: boolean; partiallyOffScreen: boolean;
  pose?: string; mouthViseme?: string; jaw?: number; blink?: number; gaze?: { x: number; y: number }; brow?: number;
}
export function describeFrame(scene: SceneDocument, t: number, meta: ActionMeta[] = []): { t: number; duration: number; camera: FrameState["camera"]; nodes: NodeDescription[]; overlaps: Array<{ a: string; b: string; areaPct: number }>; text: string; frame?: FrameState } {
  const fs = renderFrame(scene, t);
  const nodes: NodeDescription[] = [];
  for (const n of fs.nodes) {
    const sb = worldToScreenRect(fs, n.bbox);
    const off = sb.x + sb.w < 0 || sb.y + sb.h < 0 || sb.x > fs.width || sb.y > fs.height;
    const partial = !off && (sb.x < 0 || sb.y < 0 || sb.x + sb.w > fs.width || sb.y + sb.h > fs.height);
    const nd: NodeDescription = {
      id: n.id, name: n.name, type: n.type, visible: n.visible, opacity: n.opacity,
      world: { x: n.decomposed.x, y: n.decomposed.y },
      screen: { x: sb.x + sb.w / 2, y: sb.y + sb.h / 2 },
      screenBbox: { x: Math.round(sb.x), y: Math.round(sb.y), w: Math.round(sb.w), h: Math.round(sb.h) },
      offScreen: off, partiallyOffScreen: partial,
    };
    if (n.character) {
      const active = [...meta].reverse().find((m) => m.character === n.id && t >= m.at && t <= m.at + m.duration);
      nd.pose = active?.action ?? "rest";
      nd.mouthViseme = n.character.mouth.viseme;
      nd.jaw = n.character.mouth.jaw;
      nd.blink = n.character.blink;
      nd.gaze = n.character.gaze;
      nd.brow = n.character.brow;
    }
    nodes.push(nd);
  }
  const overlaps: Array<{ a: string; b: string; areaPct: number }> = [];
  const chars = nodes.filter((n) => n.type === "character" && n.visible);
  for (let i = 0; i < chars.length; i++) for (let j = i + 1; j < chars.length; j++) {
    const a = chars[i]!.screenBbox, b = chars[j]!.screenBbox;
    const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const area = ix * iy;
    const smaller = Math.min(a.w * a.h, b.w * b.h) || 1;
    const pct = (area / smaller) * 100;
    if (pct > 5) overlaps.push({ a: chars[i]!.id, b: chars[j]!.id, areaPct: Math.round(pct * 10) / 10 });
  }
  const lines = [`t=${t.toFixed(3)}s camera=(${fs.camera.x.toFixed(0)},${fs.camera.y.toFixed(0)}) zoom=${fs.camera.zoom.toFixed(2)}`];
  for (const nd of nodes) {
    let extra = "";
    if (nd.type === "character") extra = ` pose=${nd.pose} mouth=${nd.mouthViseme} jaw=${(nd.jaw ?? 0).toFixed(2)} gaze=(${nd.gaze?.x.toFixed(2)},${nd.gaze?.y.toFixed(2)})`;
    lines.push(`${nd.id} (${nd.type}) screen=(${nd.screen.x.toFixed(0)},${nd.screen.y.toFixed(0)}) vis=${nd.visible}${nd.offScreen ? " OFFSCREEN" : ""}${extra}`);
  }
  if (overlaps.length) lines.push(`overlaps: ${overlaps.map((o) => `${o.a}x${o.b}=${o.areaPct}%`).join(", ")}`);
  return { t, duration: sceneEnd(scene), camera: fs.camera, nodes, overlaps, text: lines.join("\n") };
}
export function describeTimeline(scene: SceneDocument, widthChars = 110): { text: string; duration: number; markers: Array<{ name: string; t: number }>; dialogue: Array<{ character: string; start: number; end?: number; text?: string }> } {
  const duration = Math.max(0.1, sceneEnd(scene));
  const pos = (t: number) => Math.min(widthChars - 1, Math.max(0, Math.round((t / duration) * (widthChars - 1))));
  const ruler = Array.from({ length: widthChars }, () => "-");
  ruler[0] = "|"; ruler[widthChars - 1] = "|";
  for (const m of scene.markers) ruler[pos(m.t)] = "M";
  const lines: string[] = [`timeline 0s${" ".repeat(Math.max(0, widthChars - 12))}${duration.toFixed(1)}s`, ruler.join("")];
  const label = (s: string) => `${s.padEnd(18).slice(0, 18)} |`;
  for (const m of scene.markers) {
    const row = Array.from({ length: widthChars }, () => " ");
    row[pos(m.t)] = `^ ${m.name}`;
    lines.push(`${label("@" + m.name)}${row.join("").trimEnd()}`);
  }
  for (const d of scene.dialogue) {
    const row = Array.from({ length: widthChars }, () => ".");
    const a = pos(d.start), b = pos(d.end ?? d.start + 1);
    for (let i = a; i <= b; i++) row[i] = "#";
    lines.push(`${label(d.character)}${row.join("")} "${(d.text ?? d.audio ?? "").slice(0, 40)}"`);
  }
  for (const c of scene.clips) {
    const row = Array.from({ length: widthChars }, () => ".");
    const a = pos(c.start), b = pos(c.start + c.duration);
    for (let i = a; i <= b; i++) row[i] = "=";
    lines.push(`${label("clip:" + (c.label ?? c.id))}${row.join("")}`);
  }
  const byChar = new Map<string, Array<{ start: number; end: number }>>();
  for (const tr of scene.tracks) {
    const charId = tr.target.split(".")[0]!;
    const keys = tr.keys as Array<{ t: number }>;
    if (!keys.length) continue;
    const arr = byChar.get(charId) ?? [];
    arr.push({ start: Math.min(...keys.map((k) => k.t)), end: Math.max(...keys.map((k) => k.t)) });
    byChar.set(charId, arr);
  }
  for (const [charId, spans] of byChar) {
    const row = Array.from({ length: widthChars }, () => ".");
    for (const s of spans) for (let i = pos(s.start); i <= pos(s.end); i++) row[i] = "+";
    lines.push(`${label(charId)}${row.join("")}`);
  }
  return { text: lines.join("\n"), duration, markers: scene.markers.map((m) => ({ name: m.name, t: m.t })), dialogue: scene.dialogue.map((d) => ({ character: d.character, start: d.start, end: d.end, text: d.text })) };
}
export function findNodePath(scene: SceneDocument, nodeId: string): string | null {
  const walk = (nodes: unknown[], trail: string): string | null => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i] as { id: string; type?: string; children?: unknown[] };
      const path = `${trail}/${i}`;
      if (n.id === nodeId) return path;
      if (n.type === "group" && Array.isArray(n.children)) { const f = walk(n.children, `${path}/children`); if (f) return f; }
    }
    return null;
  };
  return walk(scene.nodes as unknown[], "/nodes");
}
export function allNodeIds(scene: SceneDocument): string[] {
  const out: string[] = [];
  const walk = (nodes: SceneDocument["nodes"]) => { for (const n of nodes) { out.push(n.id); if (n.type === "group") walk(n.children); } };
  walk(scene.nodes);
  return out;
}
