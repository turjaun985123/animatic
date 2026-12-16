import { Mulberry32 } from "./prng.js";
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const GRAD2: ReadonlyArray<readonly [number, number]> = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
export class SimplexNoise {
  private perm: Uint8Array; private permMod12: Uint8Array;
  constructor(seed: number | string = 1) {
    const rand = new Mulberry32(seed);
    const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rand.next() * (i + 1)); const t = p[i]!; p[i] = p[j]!; p[j] = t; }
    this.perm = new Uint8Array(512); this.permMod12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) { this.perm[i] = p[i & 255]!; this.permMod12[i] = this.perm[i]! % 8; }
  }
  noise2D(xin: number, yin: number): number {
    const { perm, permMod12 } = this;
    let n0 = 0, n1 = 0, n2 = 0;
    const s = (xin + yin) * F2, i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2, x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) { const g = GRAD2[permMod12[ii + perm[jj]!]!]!; t0 *= t0; n0 = t0 * t0 * (g[0] * x0 + g[1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) { const g = GRAD2[permMod12[ii + i1 + perm[jj + j1]!]!]!; t1 *= t1; n1 = t1 * t1 * (g[0] * x1 + g[1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) { const g = GRAD2[permMod12[ii + 1 + perm[jj + 1]!]!]!; t2 *= t2; n2 = t2 * t2 * (g[0] * x2 + g[1] * y2); }
    return 70 * (n0 + n1 + n2);
  }
  noise1D(x: number, salt = 0): number { return this.noise2D(x, salt * 57.31); }
  fbm1D(x: number, octaves = 4, lacunarity = 2, gain = 0.5, salt = 0): number {
    let amp = 1, f = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) { sum += amp * this.noise1D(x * f, salt + o * 13.7); norm += amp; amp *= gain; f *= lacunarity; }
    return sum / norm;
  }
  fbm2D(x: number, y: number, octaves = 4): number {
    let amp = 1, f = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) { sum += amp * this.noise2D(x * f, y * f); norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  }
}
export function createNoise(seed: number | string = 1): SimplexNoise { return new SimplexNoise(seed); }
