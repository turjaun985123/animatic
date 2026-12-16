import type { ParticlesEmitterDef } from "@animatic/core";

export type ParticlePresetKind = "dustPuff" | "sparkle" | "confetti" | "smoke" | "rain" | "snow" | "fire" | "impactBurst" | "speedLines" | "hearts" | "stars";
export const PARTICLE_PRESETS: Record<ParticlePresetKind, Partial<ParticlesEmitterDef> & { kind: ParticlesEmitterDef["kind"] }> = {
  dustPuff: { kind: "circle", rate: 26, lifetime: [0.4, 1.1], speed: [8, 42], spread: Math.PI * 2, gravity: -60, drag: 2.2, turbulence: 0.6, size: [4, 12], colors: ["#d6cbb8", "#b8a88f"], shape: "circle" },
  sparkle: { kind: "point", rate: 30, lifetime: [0.3, 0.9], speed: [6, 36], spread: Math.PI * 2, gravity: -30, drag: 1.2, turbulence: 0.3, size: [2, 5], colors: ["#fde68a", "#ffffff", "#fbbf24"], shape: "star" },
  confetti: { kind: "rect", rate: 40, lifetime: [1.4, 2.6], speed: [20, 90], spread: 0.9, direction: -Math.PI / 2, gravity: 260, drag: 0.7, turbulence: 0.8, size: [3, 7], colors: ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#ec4899"], shape: "rect" },
  smoke: { kind: "circle", rate: 14, lifetime: [1.2, 2.6], speed: [6, 24], spread: Math.PI * 2, gravity: -160, drag: 1.4, turbulence: 0.5, size: [8, 22], colors: ["#9ca3af", "#6b7280"], shape: "circle" },
  rain: { kind: "line", rate: 240, lifetime: [0.5, 0.9], speed: [320, 420], spread: 0.12, direction: Math.PI / 2, gravity: 500, drag: 0, turbulence: 0.1, size: [1, 2], colors: ["#93c5fd", "#bfdbfe"], shape: "rect" },
  snow: { kind: "rect", rate: 34, lifetime: [2.5, 5], speed: [14, 40], spread: 0.5, direction: Math.PI / 2, gravity: 60, drag: 0.4, turbulence: 0.9, size: [2, 5], colors: ["#ffffff"], shape: "circle" },
  fire: { kind: "circle", rate: 90, lifetime: [0.3, 0.8], speed: [30, 110], spread: 0.7, direction: -Math.PI / 2, gravity: -420, drag: 1.6, turbulence: 0.5, size: [3, 9], colors: ["#f97316", "#ef4444", "#fbbf24"], shape: "circle" },
  impactBurst: { kind: "point", rate: 160, lifetime: [0.25, 0.7], speed: [120, 320], spread: Math.PI * 2, gravity: 500, drag: 1.8, turbulence: 0, size: [2, 6], colors: ["#ffffff", "#fde68a"], shape: "star" },
  speedLines: { kind: "point", rate: 120, lifetime: [0.18, 0.4], speed: [500, 900], spread: 0.25, direction: Math.PI, gravity: 0, drag: 0.4, turbulence: 0, size: [2, 4], colors: ["#e0f2fe", "#ffffff"], shape: "rect" },
  hearts: { kind: "point", rate: 10, lifetime: [1.2, 2.2], speed: [16, 44], spread: 0.8, direction: -Math.PI / 2, gravity: -120, drag: 0.8, turbulence: 0.4, size: [4, 9], colors: ["#f472b6", "#ec4899"], shape: "star" },
  stars: { kind: "point", rate: 16, lifetime: [0.8, 1.8], speed: [10, 50], spread: Math.PI * 2, gravity: 60, drag: 0.6, turbulence: 0.3, size: [3, 8], colors: ["#fde68a", "#ffffff"], shape: "star" },
};
export function particleEmitter(preset: ParticlePresetKind, opts: Partial<ParticlesEmitterDef> & { x?: number; y?: number } = {}): ParticlesEmitterDef {
  const base = PARTICLE_PRESETS[preset];
  return {
    kind: base.kind,
    x: opts.x ?? 0, y: opts.y ?? 0,
    x2: opts.x2, y2: opts.y2, radius: opts.radius,
    rate: opts.rate ?? base.rate ?? 20,
    lifetime: opts.lifetime ?? base.lifetime ?? [0.4, 1.2],
    speed: opts.speed ?? base.speed ?? [10, 60],
    direction: opts.direction ?? base.direction,
    spread: opts.spread ?? base.spread ?? Math.PI * 2,
    gravity: opts.gravity ?? base.gravity ?? 300,
    drag: opts.drag ?? base.drag ?? 0.2,
    turbulence: opts.turbulence ?? base.turbulence ?? 0,
    size: opts.size ?? base.size ?? [2, 5],
    colors: opts.colors ?? base.colors ?? ["#ffffff"],
    shape: opts.shape ?? base.shape ?? "circle",
    seed: opts.seed ?? preset,
    groundY: opts.groundY, bounce: opts.bounce,
  };
}
export const PARTICLE_PRESET_KINDS = Object.keys(PARTICLE_PRESETS) as ParticlePresetKind[];
