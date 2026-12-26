import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// Agent-native V3.2 feature showcase: independent tracks, easing, gaze and
// bilateral two-bone IK. Every instruction is plain JSON; no editor is needed.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 8,
  set: "park",
  camera: [
    { at: 2.2, duration: 0.8, x: 305, y: 220, zoom: 1.16 },
    { at: 5.4, duration: 0.8, x: 320, y: 225, zoom: 1.08 },
  ],
  props: [{ id: "gift", type: "box", x: 320, y: 270, size: 38, color: "#e2a24a" }],
  characters: [
    {
      id: "mira", x: 160, size: 48,
      spec: { hairStyle: "ponytail", hair: "chestnut", shirt: "#e86b68" },
      tracks: {
        root: [
          { at: 0, x: 160, ease: "ease-out" },
          { at: 2.0, x: 205, ease: "smooth" },
          { at: 6.8, x: 205, y: -3 },
        ],
        pose: [
          { at: 0, value: "stand", ease: "smooth" },
          { at: 1.8, value: "wave", ease: "smooth" },
          { at: 3.3, value: "point", ease: "smooth" },
          { at: 5.8, value: "stand" },
        ],
        face: [
          { at: 0, value: "neutral", ease: "smooth" },
          { at: 1.5, value: "happy", ease: "smooth" },
          { at: 4.2, value: "surprised", ease: "smooth" },
          { at: 6.3, value: "laugh" },
        ],
        look: [
          { at: 0, x: 0, y: 0, ease: "smooth" },
          { at: 2.8, x: 0.7, y: -0.15, ease: "smooth" },
          { at: 5.8, x: 0.1, y: 0 },
        ],
      },
      actions: [
        { type: "say", at: 1.65, duration: 1.7, text: "I made something for you!" },
        { type: "reach", hand: "right", at: 3.8, duration: 1.5, x: 320, y: 245, bend: 1 },
      ],
    },
    {
      id: "rafi", x: 485, size: 48, yaw: -12,
      spec: { skin: "tan", hairStyle: "spiky", shirt: "#4c8fd6" },
      tracks: {
        pose: [
          { at: 0, value: "stand" },
          { at: 3.0, value: "think", ease: "smooth" },
          { at: 5.5, value: "cheer" },
        ],
        face: [
          { at: 0, value: "neutral", ease: "smooth" },
          { at: 2.4, value: "surprised", ease: "smooth" },
          { at: 5.3, value: "happy" },
        ],
        look: [
          { at: 0, x: -0.4, y: 0, ease: "smooth" },
          { at: 3.4, x: -0.9, y: -0.1 },
          { at: 6.2, x: 0, y: 0 },
        ],
      },
      actions: [
        { type: "say", at: 3.0, duration: 1.1, text: "For me? Wow!" },
        { type: "reach", hand: "left", at: 4.0, duration: 1.3, x: 320, y: 250, bend: -1 },
        { type: "say", at: 5.65, duration: 1.35, text: "This is wonderful. Thank you!" },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.2-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
