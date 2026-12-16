// Easing library: standard easings, cubic-bezier, analytic damped spring, piecewise.
export type EasingName =
  | "linear" | "step" | "quadIn" | "quadOut" | "quadInOut" | "cubicIn" | "cubicOut" | "cubicInOut"
  | "quartIn" | "quartOut" | "quartInOut" | "sineIn" | "sineOut" | "sineInOut"
  | "expoIn" | "expoOut" | "expoInOut" | "circIn" | "circOut" | "circInOut"
  | "backIn" | "backOut" | "backInOut" | "elasticOut" | "elasticIn" | "elasticInOut"
  | "bounceOut" | "bounceIn" | "bounceInOut" | "smooth" | "smoother";
export interface SpringSpec { stiffness?: number; damping?: number; mass?: number; frequency?: number; dampingRatio?: number }
export type EasingSpec =
  | EasingName
  | { bezier: [number, number, number, number] }
  | { spring: SpringSpec }
  | { piecewise: ReadonlyArray<readonly [number, number]> }
  | { custom: string };
export const EASING_NAMES: readonly EasingName[] = [
  "linear", "step", "quadIn", "quadOut", "quadInOut", "cubicIn", "cubicOut", "cubicInOut",
  "quartIn", "quartOut", "quartInOut", "sineIn", "sineOut", "sineInOut", "expoIn", "expoOut", "expoInOut",
  "circIn", "circOut", "circInOut", "backIn", "backOut", "backInOut", "elasticOut", "elasticIn", "elasticInOut",
  "bounceOut", "bounceIn", "bounceInOut", "smooth", "smoother",
];
const c1 = 1.70158, c2 = c1 * 1.525, c3 = c1 + 1;
function bounceOutRaw(x: number): number {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}
export const EASINGS: Record<EasingName, (x: number) => number> = {
  linear: (x) => x,
  step: (x) => (x >= 1 ? 1 : 0),
  quadIn: (x) => x * x, quadOut: (x) => 1 - (1 - x) * (1 - x), quadInOut: (x) => x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2,
  cubicIn: (x) => x ** 3, cubicOut: (x) => 1 - (1 - x) ** 3, cubicInOut: (x) => x < 0.5 ? 4 * x ** 3 : 1 - ((-2 * x + 2) ** 3) / 2,
  quartIn: (x) => x ** 4, quartOut: (x) => 1 - (1 - x) ** 4, quartInOut: (x) => x < 0.5 ? 8 * x ** 4 : 1 - ((-2 * x + 2) ** 4) / 2,
  sineIn: (x) => 1 - Math.cos((x * Math.PI) / 2), sineOut: (x) => Math.sin((x * Math.PI) / 2),
  sineInOut: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
  expoIn: (x) => x === 0 ? 0 : 2 ** (10 * x - 10), expoOut: (x) => x === 1 ? 1 : 1 - 2 ** (-10 * x),
  expoInOut: (x) => x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2,
  circIn: (x) => 1 - Math.sqrt(1 - x * x), circOut: (x) => Math.sqrt(1 - (x - 1) ** 2),
  circInOut: (x) => x < 0.5 ? (1 - Math.sqrt(1 - (2 * x) ** 2)) / 2 : (Math.sqrt(1 - (-2 * x + 2) ** 2) + 1) / 2,
  backIn: (x) => c3 * x ** 3 - c1 * x ** 2, backOut: (x) => 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2,
  backInOut: (x) => x < 0.5 ? ((2 * x) ** 2 * ((c2 + 1) * 2 * x - c2)) / 2 : (((2 * x - 2) ** 2) * ((c2 + 1) * (2 * x - 2) + c2) + 2) / 2,
  elasticOut: (x) => { const C = (2 * Math.PI) / 3; return x === 0 ? 0 : x === 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * C) + 1; },
  elasticIn: (x) => { const C = (2 * Math.PI) / 3; return x === 0 ? 0 : x === 1 ? 1 : -(2 ** (10 * x - 10) * Math.sin((x * 10 - 0.75) * C)); },
  elasticInOut: (x) => { const C = (2 * Math.PI) / 4.5; return x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? -(2 ** (20 * x - 10) * Math.sin((20 * x - 11.125) * C)) / 2 : (2 ** (-20 * x + 10) * Math.sin((20 * x - 11.125) * C)) / 2 + 1; },
  bounceOut: bounceOutRaw,
  bounceIn: (x) => 1 - bounceOutRaw(1 - x),
  bounceInOut: (x) => x < 0.5 ? (1 - bounceOutRaw(1 - 2 * x)) / 2 : (1 + bounceOutRaw(2 * x - 1)) / 2,
  smooth: (x) => x * x * (3 - 2 * x),
  smoother: (x) => x * x * x * (x * (x * 6 - 15) + 10),
};
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const derivX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) { const e = sampleX(t) - x; if (Math.abs(e) < 1e-9) return sampleY(t); const d = derivX(t); if (Math.abs(d) < 1e-9) break; t -= e / d; }
    let lo = 0, hi = 1; t = x;
    if (t <= lo) return sampleY(lo); if (t >= hi) return sampleY(hi);
    while (hi - lo > 1e-9) { const xm = sampleX(t); if (Math.abs(xm - x) < 1e-9) break; if (xm < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return sampleY(t);
  };
}
/**
 * Analytic damped-spring step response (0 -> 1, zero initial velocity).
 * stiffness k, damping c, mass m. No numerical integration.
 */
export function springStep(t: number, spec: SpringSpec = {}): number {
  if (t <= 0) return 0;
  const m = spec.mass ?? 1;
  let omega = Math.sqrt(Math.max(1e-9, (spec.stiffness ?? 100) / m));
  let zeta = spec.damping !== undefined ? spec.damping / (2 * Math.sqrt((spec.stiffness ?? 100) * m)) : (spec.dampingRatio ?? 0.35);
  if (spec.frequency !== undefined) { omega = 2 * Math.PI * spec.frequency; zeta = spec.dampingRatio ?? zeta; }
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
  }
  if (zeta > 1) {
    const s = omega * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega + s, r2 = -zeta * omega - s;
    return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }
  const w = zeta * omega;
  return 1 - Math.exp(-w * t) * (1 + w * t);
}
export function piecewiseCurve(points: ReadonlyArray<readonly [number, number]>): (x: number) => number {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  return (x: number) => {
    if (pts.length === 0) return x;
    if (x <= pts[0]![0]) return pts[0]![1];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i]!;
      if (x <= x1) { const [x0, y0] = pts[i - 1]!; const u = (x - x0) / ((x1 - x0) || 1); const s = u * u * (3 - 2 * u); return y0 + (y1 - y0) * s; }
    }
    return pts[pts.length - 1]![1];
  };
}
/** Evaluate an easing spec at normalized u within a segment of duration `dt` seconds. */
export function evaluateEasing(spec: EasingSpec | undefined, u: number, dt = 1): number {
  const x = Math.min(1, Math.max(0, u));
  if (!spec) return x;
  if (typeof spec === "string") return (EASINGS[spec] ?? ((v: number) => v))(x);
  if ("bezier" in spec) return cubicBezier(...spec.bezier)(x);
  if ("piecewise" in spec) return piecewiseCurve(spec.piecewise)(x);
  if ("spring" in spec) {
    const end = springStep(Math.max(dt, 1e-6), spec.spring);
    if (Math.abs(end) < 1e-12) return x;
    return springStep(x * dt, spec.spring) / end;
  }
  return x;
}
