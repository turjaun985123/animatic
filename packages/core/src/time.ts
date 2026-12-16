// Time model: seconds float64 internally; frame<->time via integer frame index (no drift).
export function frameToTime(frame: number, fps: number): number { return frame / fps; }
export function timeToFrame(t: number, fps: number, round: "round" | "floor" | "ceil" = "round"): number {
  const f = t * fps;
  return round === "floor" ? Math.floor(f) : round === "ceil" ? Math.ceil(f) : Math.round(f);
}
export function frameCount(duration: number, fps: number): number { return Math.max(0, Math.ceil(duration * fps - 1e-9)); }
export class Timebase {
  constructor(public readonly fps: number, public readonly startFrame = 0) {
    if (!(fps > 0)) throw new Error("fps must be > 0");
  }
  frameAt(t: number): number { return this.startFrame + timeToFrame(t, this.fps); }
  timeAtFrame(frame: number): number { return (frame - this.startFrame) / this.fps; }
  quantize(t: number): number { return this.timeAtFrame(this.frameAt(t)); }
}
export const clampTime = (t: number, duration: number): number => Math.min(duration, Math.max(0, t));
export function formatTimecode(t: number, fps = 30): string {
  const totalFrames = Math.max(0, Math.round(t * fps));
  const f = totalFrames % Math.round(fps), s = Math.floor(totalFrames / Math.round(fps));
  const mm = String(Math.floor(s / 60)).padStart(2, "0"), ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}:${String(f).padStart(2, "0")}`;
}
