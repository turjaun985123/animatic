import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// V3.8 headless showcase: navigate around a bench, approach a person,
// high-five, then coordinate a two-person formation move.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 9,
  set: "park",
  camera: [
    { at: 0.4, duration: 0.6, x: 320, y: 180, zoom: 1.02 },
    { at: 5.8, duration: 0.6, x: 325, y: 180, zoom: 1.04 },
  ],
  obstacles: [
    { id: "stone-bench", x: 190, y: 285, width: 154, height: 96, padding: 4, visible: true, color: "#9b8d7a" },
  ],
  characters: [
    {
      id: "kael", x: 82, y: 300, size: 50,
      spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" },
      motion: { preset: "natural", intensity: 1.0, hair: 1.1, arms: 0.9 },
      actions: [
        { type: "navigate", x: 380, y: 300, at: 0.3, duration: 3.5, style: "walk" },
        { type: "face", face: "happy", at: 3.7, duration: 0.5 },
        { type: "approach", target: "mina", at: 4.0, duration: 1.25, style: "walk" },
        { type: "interact", target: "mina", kind: "high-five", at: 5.35, duration: 0.8 },
        { type: "say", text: "Made it around!", at: 5.5, duration: 1.0 },
        { type: "walk", to: 380, at: 6.2, duration: 1.0 },
      ],
    },
    {
      id: "mina", x: 500, y: 300, size: 50, yaw: -8,
      spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" },
      motion: { preset: "soft", intensity: 0.9, hair: 1.35, cloth: 1.0 },
      actions: [
        { type: "face", face: "happy", at: 5.0, duration: 0.5 },
        { type: "formation", target: "tariq", x: 510, y: 300, spacing: 120, at: 6.55, duration: 2.0, style: "walk" },
        { type: "say", text: "Let's move together.", at: 7.0, duration: 1.0 },
      ],
    },
    {
      id: "tariq", x: 590, y: 300, size: 50, yaw: 8,
      spec: { name: "Tariq", hairStyle: "short", hair: "#342c2a", shirt: "#4a9877", pants: "#45516a" },
      motion: { preset: "heavy", intensity: 0.8, body: 1.1 },
      actions: [
        { type: "pose", pose: "think", at: 6.0, duration: 0.4 },
        { type: "face", face: "determined", at: 6.6, duration: 0.5 },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.8-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
