import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// Agent-native V3.5 showcase: deterministic spring follow-through on two
// different character materials, including gait, jump, impact and recovery.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 8,
  set: "park",
  camera: [
    { at: 2.1, duration: 0.6, x: 320, y: 235, zoom: 1.08 },
    { at: 4.1, duration: 0.5, x: 350, y: 245, zoom: 1.13 },
    { at: 6.2, duration: 0.5, x: 320, y: 230, zoom: 1.0 },
  ],
  characters: [
    {
      id: "kael", x: 105, size: 58,
      spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" },
      motion: { preset: "natural", intensity: 1.1, hair: 1.25, cloth: 1.1, head: 0.9, body: 1, arms: 0.9 },
      actions: [
        { type: "walk", at: 0, duration: 1.8, to: 250, style: "run" },
        { type: "jump", at: 2.2, duration: 0.95 },
        { type: "react", kind: "recoil", at: 3.5, duration: 0.8 },
        { type: "fall", at: 4.35, duration: 0.75, direction: 1 },
        { type: "recover", at: 5.25, duration: 1.0 },
        { type: "say", at: 6.45, duration: 1.15, text: "That was closer than I thought." },
      ],
    },
    {
      id: "mina", x: 500, size: 53, yaw: -8,
      spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" },
      motion: { preset: "soft", intensity: 0.9, hair: 1.5, cloth: 0.8, head: 1.1 },
      tracks: {
        face: [
          { at: 0, value: "concerned" },
          { at: 3.4, value: "fearful", ease: "smooth" },
          { at: 6.1, value: "happy", ease: "smooth" },
        ],
        head: [
          { at: 0, yaw: -12, tilt: 2 },
          { at: 3.3, yaw: 18, tilt: -5, ease: "smooth" },
          { at: 6.0, yaw: 0, tilt: 0, ease: "smooth" },
        ],
      },
      actions: [
        { type: "gesture", hand: "right", gesture: "stop", at: 0.4, duration: 0.8 },
        { type: "say", at: 0.65, duration: 1.25, text: "Careful! Watch your step." },
        { type: "react", kind: "anticipate", at: 3.3, duration: 0.8 },
        { type: "gesture", hand: "both", gesture: "open", at: 4.2, duration: 0.8 },
        { type: "say", at: 6.6, duration: 1.0, text: "Are you alright?" },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.5-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
