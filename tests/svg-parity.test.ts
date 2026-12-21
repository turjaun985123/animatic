import { describe, it, expect } from "vitest";
import { parseScene, renderFrame } from "@animatic/core";
import { renderFrameToSvg } from "@animatic/render";

function sceneWith(nodes: unknown[]): string {
  const scene = parseScene({
    version: 3,
    name: "svg-parity",
    seed: 1,
    settings: { width: 640, height: 360, fps: 30, background: { color: "#0f172a" } },
    duration: 1,
    nodes: [
      { id: "cam", type: "camera", zoom: 1, transform: { x: 320, y: 180, rot: 0 } },
      ...nodes,
    ],
  });
  return renderFrameToSvg(renderFrame(scene, 0));
}

describe("SVG export parity (v4 P7)", () => {
  it("emits userSpaceOnUse linear gradients for fillGradient shapes", () => {
    const svg = sceneWith([
      {
        id: "card", type: "shape", transform: { x: 40, y: 30 },
        shape: {
          kind: "rect", points: [[0, 0], [220, 0], [220, 120], [0, 120]], fill: "#f97316",
          fillGradient: { kind: "linear", stops: [{ at: 0, color: "#f97316" }, { at: 1, color: "#38bdf8" }] },
        },
      },
    ]);
    expect(svg).toContain("<linearGradient");
    expect(svg).toContain('gradientUnits="userSpaceOnUse"');
    expect(svg).toContain('fill="url(#grad-card-0)"');
    expect(svg).toContain('offset="0"');
    expect(svg).toContain('offset="1"');
    // Deterministic: same scene renders byte-identical SVG ids/attrs.
    expect(sceneWith([
      {
        id: "card", type: "shape", transform: { x: 40, y: 30 },
        shape: {
          kind: "rect", points: [[0, 0], [220, 0], [220, 120], [0, 120]], fill: "#f97316",
          fillGradient: { kind: "linear", stops: [{ at: 0, color: "#f97316" }, { at: 1, color: "#38bdf8" }] },
        },
      },
    ])).toBe(svg);
  });
  it("emits radial gradients with node-mapped center and radius", () => {
    const svg = sceneWith([
      {
        id: "orb", type: "shape", transform: { x: 100, y: 80 },
        shape: {
          kind: "rect", points: [[0, 0], [160, 0], [160, 160], [0, 160]], fill: "#ef4444",
          fillGradient: { kind: "radial", stops: [{ at: 0, color: "#ffffff" }, { at: 1, color: "#ef4444" }] },
        },
      },
    ]);
    expect(svg).toContain("<radialGradient");
    expect(svg).toContain('fill="url(#grad-orb-0)"');
    // Default center = bbox center in world coords: (100+80, 80+80) = (180,160).
    expect(svg).toContain('cx="180.00"');
    expect(svg).toContain('cy="160.00"');
    expect(svg).toContain('r="80.00"');
  });
  it("maps blendMode to mix-blend-mode and blur filter to feGaussianBlur", () => {
    const svg = sceneWith([
      {
        id: "soft", type: "shape", blendMode: "screen", filter: { blur: 6 }, transform: { x: 20, y: 20 },
        shape: { kind: "rect", points: [[0, 0], [100, 0], [100, 80], [0, 80]], fill: "#38bdf8" },
      },
    ]);
    expect(svg).toContain("mix-blend-mode:screen");
    expect(svg).toContain("<feGaussianBlur");
    expect(svg).toContain('stdDeviation="3.00"'); // CSS blur(6px) ≈ 2*sigma
    expect(svg).toContain('filter="url(#blur-soft-1)"');
  });
  it("legacy flat shapes are unchanged (no defs, no extra attrs)", () => {
    const svg = sceneWith([
      {
        id: "plain", type: "shape", transform: { x: 10, y: 10 },
        shape: { kind: "rect", points: [[0, 0], [50, 0], [50, 40], [0, 40]], fill: "#84cc16" },
      },
    ]);
    expect(svg).not.toContain("<linearGradient");
    expect(svg).not.toContain("feGaussianBlur");
    expect(svg).not.toContain("mix-blend-mode");
    expect(svg).toContain('fill="#84cc16"');
  });
});
