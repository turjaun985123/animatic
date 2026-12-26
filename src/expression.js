/** Face controls. All numeric, so any two expressions can be blended for animation. */
const BASE = { open: 1, happyEyes: 0, wink: 0, smile: 0.35, mouth: 0, wide: 1, brow: 0, browTilt: 0, blush: 0.45, lookX: 0, lookY: 0, tear: 0 };
export const EXPRESSIONS = {
  neutral: {},
  happy: { smile: 0.9, mouth: 0.45, brow: 0.3, blush: 0.7 },
  laugh: { happyEyes: 1, smile: 1, mouth: 0.85, brow: 0.5, blush: 0.9, wide: 1.15 },
  sad: { open: 0.78, smile: -0.75, browTilt: 1, brow: -0.1, lookY: 0.5, blush: 0.2, tear: 1, wide: 0.8 },
  angry: { open: 0.75, smile: -0.6, browTilt: -1, brow: -0.45, blush: 0.2, wide: 0.9 },
  surprised: { open: 1.2, smile: 0, mouth: 0.8, wide: 0.55, brow: 1 },
  shy: { open: 0.85, smile: 0.45, browTilt: 0.5, blush: 1, lookX: -0.7, lookY: 0.6, wide: 0.65 },
  wink: { wink: 1, smile: 0.85, mouth: 0.3, brow: 0.3 },
  concerned: { open: 0.88, smile: -0.48, brow: 0.62, browTilt: 0.88, lookY: 0.28, blush: 0.2, wide: 0.9 },
  determined: { open: 0.82, smile: -0.2, brow: -0.42, browTilt: -0.72, blush: 0.12, wide: 0.92 },
  confused: { open: 0.92, smile: 0.08, brow: 0.46, browTilt: 0.72, lookX: -0.35, lookY: -0.12, blush: 0.28 },
  disgusted: { open: 0.68, smile: -0.62, brow: -0.38, browTilt: -0.55, wide: 0.82, blush: 0.12 },
  fearful: { open: 1.2, mouth: 0.72, smile: -0.12, brow: 1, lookY: 0.28, wide: 0.68, blush: 0.12 },
};
export function expression(name = "neutral", amount = 1) {
  if (!Object.hasOwn(EXPRESSIONS, name)) throw new Error(`Unknown expression "${name}". Use: ${Object.keys(EXPRESSIONS).join(", ")}`);
  return blend(BASE, { ...BASE, ...EXPRESSIONS[name] }, amount);
}
export function blend(a, b, t) {
  const k = Math.min(1, Math.max(0, t));
  return Object.fromEntries(Object.keys(BASE).map((key) => [key, a[key] + (b[key] - a[key]) * k]));
}
