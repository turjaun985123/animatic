import type { SkiaCtx } from "./skiaTypes.js";
import { craftWidth } from "./craft.js";

export function pathFromPoints(ctx: SkiaCtx, pts: Array<{ x: number; y: number }>, close: boolean): void {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  if (close) ctx.closePath();
}
interface LimbSeg { ax: number; ay: number; bx: number; by: number; width: number; color: string }
let limbBatch: LimbSeg[] | null = null;
export function beginLimbBatch(): void { limbBatch = []; }
export function flushLimbBatch(ctx: SkiaCtx): void {
  if (!limbBatch || !limbBatch.length) { limbBatch = null; return; }
  const groups = new Map<string, LimbSeg[]>();
  for (const seg of limbBatch) {
    const key = `${seg.color}|${seg.width}`;
    const arr = groups.get(key) ?? [];
    arr.push(seg);
    groups.set(key, arr);
  }
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const segs of groups.values()) {
    ctx.strokeStyle = segs[0]!.color;
    ctx.lineWidth = craftWidth(segs[0]!.width);
    ctx.beginPath();
    for (const seg of segs) { ctx.moveTo(seg.ax, seg.ay); ctx.lineTo(seg.bx, seg.by); }
    ctx.stroke();
  }
  limbBatch = null;
}
export function limb(ctx: SkiaCtx, a: { x: number; y: number }, b: { x: number; y: number }, width: number, color: string, shade = false): void {
  if (limbBatch && !shade) {
    limbBatch.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, width, color });
  } else {
    ctx.strokeStyle = color; ctx.lineWidth = craftWidth(width); ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  if (shade) {
    // soft underside shading: thinner darker line offset along the limb normal
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * width * 0.2, ny = (dx / len) * width * 0.2;
    ctx.strokeStyle = "rgba(0,0,0,0.20)"; ctx.lineWidth = craftWidth(Math.max(1, width * 0.42));
    ctx.beginPath(); ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny); ctx.stroke();
  }
}
export function circle(ctx: SkiaCtx, c: { x: number; y: number }, r: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(0.1, r), 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = craftWidth(lw); ctx.stroke(); }
}
export function ellipseAt(ctx: SkiaCtx, c: { x: number; y: number }, rx: number, ry: number, rot: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = craftWidth(lw); ctx.stroke(); }
}
