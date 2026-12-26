import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// Agent-native V3.3 showcase: foot-locked walk/run/sneak, inertial follow-through
// and timed acting reactions. The scene is plain JSON; no editor or GUI is used.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 10,
  set: "park",
  camera: [
    { at: 2.8, duration: 0.9, x: 320, y: 235, zoom: 1.08 },
    { at: 5.0, duration: 0.8, x: 335, y: 235, zoom: 1.16 },
    { at: 7.7, duration: 0.8, x: 320, y: 230, zoom: 1.04 },
  ],
  props: [{ id: "gift", type: "box", x: 330, y: 275, size: 34, color: "#dfaa58" }],
  characters: [
    {
      id: "mira", x: 105, size: 47,
      spec: { hairStyle: "ponytail", hair: "chestnut", shirt: "#e86b68" },
      tracks: {
        face: [
          { at: 0, value: "neutral" },
          { at: 4.6, value: "surprised", ease: "smooth" },
          { at: 5.5, value: "happy", ease: "smooth" },
        ],
        look: [
          { at: 0, x: 0, y: 0 },
          { at: 4.3, x: 0.65, y: -0.1, ease: "smooth" },
          { at: 7.4, x: 0.1, y: 0 },
        ],
      },
      actions: [
        { type: "walk", at: 0, duration: 2.8, to: 270, style: "walk" },
        { type: "walk", at: 3.0, duration: 1.25, to: 350, style: "run" },
        { type: "react", kind: "anticipate", at: 4.45, duration: 0.8 },
        { type: "pose", pose: "wave", at: 5.15, duration: 1.4 },
        { type: "say", text: "I made it! Did you see that?", at: 5.45, duration: 1.8 },
        { type: "react", kind: "nod", at: 7.7, duration: 1.1 },
      ],
    },
    {
      id: "rafi", x: 545, size: 47, yaw: -12,
      spec: { skin: "tan", hairStyle: "spiky", shirt: "#4c8fd6" },
      tracks: {
        face: [
          { at: 0, value: "neutral" },
          { at: 3.7, value: "surprised", ease: "smooth" },
          { at: 5.3, value: "happy", ease: "smooth" },
        ],
        look: [
          { at: 0, x: -0.3, y: 0 },
          { at: 4.1, x: -0.9, y: -0.1, ease: "smooth" },
          { at: 7.0, x: -0.2, y: 0 },
        ],
      },
      actions: [
        { type: "walk", at: 0.35, duration: 3.1, to: 425, style: "sneak" },
        { type: "react", kind: "recoil", at: 3.65, duration: 0.9 },
        { type: "pose", pose: "think", at: 4.6, duration: 1.2 },
        { type: "say", text: "That was fast!", at: 4.9, duration: 1.25 },
        { type: "react", kind: "shake", at: 6.6, duration: 1.0 },
        { type: "say", text: "You almost gave me a scare.", at: 7.1, duration: 1.65 },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.3-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
