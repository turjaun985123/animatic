/**
 * Global SSIM (single-window formulation) between two raw RGBA frames.
 * Returns 1 for identical frames; typical same-scene variants score >0.98.
 */
export function computeSSIM(a: Buffer, b: Buffer, width: number, height: number): number {
  if (a.length !== b.length) throw new Error(`SSIM frame size mismatch: ${a.length} vs ${b.length}`);
  const n = width * height;
  if (n === 0) return 1;
  let score = 0;
  const C1 = 0.01 * 255 * 0.01 * 255;
  const C2 = 0.03 * 255 * 0.03 * 255;
  for (let c = 0; c < 3; c++) {
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i * 4 + c]!; mb += b[i * 4 + c]!; }
    ma /= n; mb /= n;
    let va = 0, vb = 0, cov = 0;
    for (let i = 0; i < n; i++) {
      const da = a[i * 4 + c]! - ma;
      const db = b[i * 4 + c]! - mb;
      va += da * da; vb += db * db; cov += da * db;
    }
    va /= n; vb /= n; cov /= n;
    const ssim = ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
    score += ssim / 3;
  }
  return Math.max(-1, Math.min(1, score));
}
