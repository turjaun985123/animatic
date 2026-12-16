// Seeded PRNGs: mulberry32 + xoshiro128**. Deterministic everywhere.
export function hashSeed(seed: number | string): number {
  if (typeof seed === "number") return (seed | 0) >>> 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export class Mulberry32 {
  state: number;
  constructor(seed: number | string) { this.state = hashSeed(seed) || 1; }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + this.next() * (b - a); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)] as T; }
  chance(p: number): boolean { return this.next() < p; }
  fork(label: string): Mulberry32 { return new Mulberry32(hashSeed(String(this.state) + ":" + label)); }
}
function rotl(x: number, k: number): number { return (x << k) | (x >>> (32 - k)); }
export class Xoshiro128 {
  s: [number, number, number, number];
  constructor(seed: number | string) {
    const m = new Mulberry32(seed);
    this.s = [m.next() * 2 ** 32 | 0, m.next() * 2 ** 32 | 0, m.next() * 2 ** 32 | 0, m.next() * 2 ** 32 | 0];
    if ((this.s[0] | this.s[1] | this.s[2] | this.s[3]) === 0) this.s[0] = 1;
  }
  next(): number {
    const [a, b, c, d] = this.s;
    const result = rotl(Math.imul(b * 5, 9), 7) * 9 | 0;
    const t = b << 9;
    this.s = [a ^ d, b ^ c, c ^ a ^ t, rotl(c, 11) ^ t];
    return (result >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + this.next() * (b - a); }
}
export function mulberry32(seed: number | string): () => number { const m = new Mulberry32(seed); return () => m.next(); }
