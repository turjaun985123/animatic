import { SPRING_SUBSTEP, stepSpringChain, initSpringChain, cloneChain, type SpringChainState, type Vec2 } from "@animatic/core";
export interface SpringBoneOptions { stiffness: number; damping: number; gravity?: number; iterations?: number }
/**
 * Deterministic spring-bone chain simulator. Simulates from t=0 at fixed
 * substeps with checkpoints, so stateAt(t) is a pure function of inputs
 * (cache is memoization only). targetsAt(tau) must return
 * [anchor, ...boneTipTargets].
 */
export class SpringBoneChain {
  private main: SpringChainState | null = null;
  private checkpoints: SpringChainState[] = [];
  constructor(
    private readonly lengths: number[],
    private readonly opts: SpringBoneOptions,
    private readonly targetsAt: (tau: number) => Vec2[],
  ) {
    const bad = (v: number) => !Number.isFinite(v);
    if (lengths.some((l) => bad(l) || l < 0)) throw new Error("Spring lengths must be non-negative numbers");
    if (bad(opts.stiffness) || bad(opts.damping) || opts.damping < 0 || opts.damping > 1) throw new Error("Spring damping must be 0..1 and stiffness finite");
  }
  private ensure(t: number): SpringChainState {
    const h = SPRING_SUBSTEP;
    const stepOpts = { stiffness: this.opts.stiffness, damping: this.opts.damping, gravity: this.opts.gravity ?? 900, iterations: this.opts.iterations ?? 3 };
    if (!this.main) { const tg = this.targetsAt(0); this.main = initSpringChain(tg[0]!, tg.slice(1)); }
    if (t >= this.main.t) {
      while (this.main.t < t - 1e-12) {
        this.main = stepSpringChain(this.main, this.targetsAt(this.main.t + h), this.lengths, stepOpts, h);
        if (Math.abs(this.main.t - Math.round(this.main.t)) < 1e-9) this.checkpoints.push(cloneChain(this.main));
      }
      return this.main;
    }
    let base: SpringChainState | null = null;
    for (const c of this.checkpoints) if (c.t <= t && (!base || c.t > base.t)) base = c;
    let state = base ? cloneChain(base) : (() => { const tg = this.targetsAt(0); return initSpringChain(tg[0]!, tg.slice(1)); })();
    while (state.t < t - 1e-12) state = stepSpringChain(state, this.targetsAt(state.t + h), this.lengths, stepOpts, h);
    return state;
  }
  stateAt(t: number): SpringChainState { return cloneChain(this.ensure(Math.max(0, t))); }
  pointsAt(t: number): Vec2[] { return this.stateAt(t).points.map((p) => ({ ...p })); }
  reset(): void { this.main = null; this.checkpoints = []; }
}
export function simulateSpringChain(lengths: number[], opts: SpringBoneOptions, targetsAt: (tau: number) => Vec2[], t: number): Vec2[] {
  return new SpringBoneChain(lengths, opts, targetsAt).pointsAt(t);
}
