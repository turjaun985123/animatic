import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 8,
  set: "park",
  camera: [
    { at: 2.4, duration: 1.0, x: 270, y: 220, zoom: 1.18 },
    { at: 5.4, duration: 1.0, x: 390, y: 220, zoom: 1.12 },
  ],
  characters: [
    {
      id: "mira", x: 72, size: 48,
      spec: { hairStyle: "ponytail", hair: "chestnut", shirt: "#e86b68" },
      actions: [
        { type: "walk", at: 0.25, duration: 2.2, to: 270, cadence: 1.7 },
        { type: "face", at: 2.35, duration: 1.0, face: "happy" },
        { type: "pose", at: 2.5, duration: 1.4, pose: "wave" },
        { type: "say", at: 2.55, duration: 1.75, text: "Hey Rafi! The park looks amazing." },
        { type: "face", at: 5.5, duration: 1.0, face: "laugh" },
        { type: "pose", at: 5.55, duration: 1.4, pose: "cheer" },
      ],
    },
    {
      id: "rafi", x: 500, size: 48, yaw: -12,
      spec: { skin: "tan", hairStyle: "spiky", shirt: "#4c8fd6" },
      actions: [
        { type: "face", at: 2.5, duration: 1.1, face: "surprised" },
        { type: "say", at: 4.15, duration: 1.25, text: "It really does. Let's explore!" },
        { type: "face", at: 5.5, duration: 1.0, face: "happy" },
        { type: "pose", at: 5.65, duration: 1.3, pose: "wave" },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.1-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
