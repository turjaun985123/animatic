import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// Agent-native V3.6 showcase: shared hand contact, collision response,
// a character push, and a prop kick with a deterministic rolling impulse.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 8,
  set: "park",
  camera: [
    { at: 1.0, duration: 0.5, x: 310, y: 235, zoom: 1.08 },
    { at: 4.8, duration: 0.5, x: 365, y: 240, zoom: 1.1 },
    { at: 6.7, duration: 0.5, x: 320, y: 230, zoom: 1.0 },
  ],
  props: [{ id: "ball", type: "ball", x: 410, size: 30, color: "#ef6b58" }],
  characters: [
    {
      id: "kael", x: 170, size: 55,
      spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" },
      motion: { preset: "natural", intensity: 1.05 },
      actions: [
        { type: "walk", at: 0, duration: 1, to: 240, style: "walk" },
        { type: "interact", target: "mina", kind: "high-five", at: 1.2, duration: 0.8 },
        { type: "say", at: 2.15, duration: 1.0, text: "We made it!" },
        { type: "walk", at: 4.2, duration: 1.0, to: 360, style: "run" },
        { type: "interact", target: "ball", kind: "kick", direction: 1, strength: 1.15, at: 5.35, duration: 0.9 },
        { type: "face", face: "happy", at: 6.35, duration: 0.55 },
        { type: "say", at: 6.45, duration: 1.0, text: "Nice shot!" },
      ],
    },
    {
      id: "mina", x: 330, size: 55, yaw: -8,
      spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" },
      motion: { preset: "soft", intensity: 0.95, hair: 1.4, cloth: 0.9 },
      actions: [
        { type: "face", face: "happy", at: 0.8, duration: 0.6 },
        { type: "say", at: 2.0, duration: 1.0, text: "That was close!" },
        { type: "interact", target: "kael", kind: "push", strength: 1.35, at: 3.25, duration: 0.9 },
        { type: "say", at: 3.35, duration: 1.0, text: "Watch where you are going!" },
        { type: "react", kind: "settle", at: 5.0, duration: 0.8 },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.6-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
