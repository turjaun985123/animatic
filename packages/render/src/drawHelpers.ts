import type { SkiaCtx } from "./skiaTypes.js";

export function pathFromPoints(ctx: SkiaCtx, pts: Array<{ x: number; y: number }>, close: boolean): void {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  if (close) ctx.closePath();
}
export function limb(ctx: SkiaCtx, a: { x: number; y: number }, b: { x: number; y: number }, width: number, color: string, shade = false): void {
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
export function circle(ctx: SkiaCtx, c: { x: number; y: number }, r: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(0.1, r), 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
export function ellipseAt(ctx: SkiaCtx, c: { x: number; y: number }, rx: number, ry: number, rot: number, fill?: string, stroke?: string, lw = 3): void {
  ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
