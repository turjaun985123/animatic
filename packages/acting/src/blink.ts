/**
 * Lognormal blink model: inter-blink intervals ~ LogNormal(median, sigma)
 * (natural blink timing is right-skewed; the previous exponential model in
 * motion/idle undershoots this). Seeded Box-Muller gaussians keep it
 * deterministic. Includes a Kolmogorov-Smirnov goodness-of-fit helper so
 * tests can verify the distribution instead of asserting vibes.
 */
import { Mulberry32, scalarTrack, type Track } from "@animatic/core";
import { blinkValueAt } from "@animatic/motion";

export interface BlinkModelOptions { median?: number; sigma?: number }
function gaussian(rnd: Mulberry32): number {
  let u = 0;
  while (u === 0) u = rnd.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd.next());
}
export function blinkIntervals(seed: number | string, count: number, opts: BlinkModelOptions = {}): number[] {
  const median = opts.median ?? 3.2;
  const sigma = opts.sigma ?? 0.45;
  const rnd = new Mulberry32(seed);
  return Array.from({ length: count }, () => median * Math.exp(sigma * gaussian(rnd)));
}
export function blinkTimesLognormal(duration: number, seed: number | string = 1, opts: BlinkModelOptions & { doubleBlinkP?: number } = {}): number[] {
  const rnd = new Mulberry32(typeof seed === "number" ? seed * 31 + 7 : seed);
  const out: number[] = [];
  let t = blinkIntervals(rnd.next() * 1e9, 1, opts)[0]! * 0.5;
  while (t < duration) {
    out.push(t);
    if (rnd.next() < (opts.doubleBlinkP ?? 0.12)) out.push(t + 0.28 + rnd.next() * 0.18);
    t += blinkIntervals(rnd.next() * 1e9, 1, opts)[0]!;
  }
  return out;
}
export function blinkTracks3(charId: string, duration: number, seed: number | string = 1, opts: BlinkModelOptions & { fps?: number; rateMul?: number } = {}): Track[] {
  const fps = opts.fps ?? 30;
  const times = blinkTimesLognormal(duration, seed, opts).map((t) => t / Math.max(0.2, opts.rateMul ?? 1));
  const keys: Array<{ t: number; v: number }> = [];
  let last = -1;
  const n = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i <= n; i++) {
    const t = (i / fps);
    if (t > duration) break;
    const v = blinkValueAt(t, times);
    if (Math.abs(v - last) > 0.02 || i % 6 === 0) { keys.push({ t, v }); last = v; }
  }
  return keys.length ? [scalarTrack(`${charId}.blink`, keys) as never] : [];
}

// --- KS goodness-of-fit against LogNormal(median, sigma) ---
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}
export function lognormalCdf(x: number, median: number, sigma: number): number {
  if (x <= 0) return 0;
  return 0.5 * (1 + erf((Math.log(x / median)) / (sigma * Math.SQRT2)));
}
export function ksLognormal(samples: number[], median: number, sigma: number): { D: number; p: number } {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  let D = 0;
  for (let i = 0; i < n; i++) {
    const F = lognormalCdf(sorted[i]!, median, sigma);
    D = Math.max(D, Math.abs(F - i / n), Math.abs(F - (i + 1) / n));
  }
  // Kolmogorov survival series (converges fast for lambda > 0.5).
  const lam = (Math.sqrt(n) + 0.12 + 0.11 / Math.sqrt(n)) * D;
  let p = 0;
  for (let k = 1; k <= 100; k++) {
    const term = Math.exp(-2 * k * k * lam * lam);
    p += (k % 2 === 1 ? 2 : -2) * term;
    if (term < 1e-12) break;
  }
  return { D, p: Math.max(0, Math.min(1, p)) };
}
