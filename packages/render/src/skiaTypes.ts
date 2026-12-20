export interface SkiaCtx {
  fillStyle: string | unknown; strokeStyle: string | unknown; lineWidth: number;
  globalAlpha: number; lineCap: string; lineJoin: string; font: string; textAlign: string; textBaseline: string;
  globalCompositeOperation: string; filter: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void; closePath(): void;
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
