import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// V3.7 headless-agent showcase: a deterministic throw/catch, a coordinated
// two-character box carry, object mass, grounded pulling and balance estimates.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 9,
  set: "park",
  camera: [
    { at: 0.8, duration: 0.5, x: 295, y: 228, zoom: 1.06 },
    { at: 4.1, duration: 0.5, x: 420, y: 230, zoom: 1.08 },
    { at: 6.6, duration: 0.5, x: 250, y: 230, zoom: 1.0 },
  ],
  props: [
    { id: "ball", type: "ball", x: 195, size: 23, mass: 0.35, friction: 0.28, restitution: 0.82, color: "#ef6b58" },
    { id: "crate", type: "box", x: 385, size: 42, mass: 4.2, friction: 0.65, color: "#d8a25e" },
    { id: "cup", type: "cup", x: 190, size: 18, mass: 0.3, color: "#4c8fd6" },
  ],
  characters: [
    {
      id: "kael", x: 160, size: 52,
      spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" },
      motion: { preset: "natural", intensity: 1.0, arms: 0.9 },
      actions: [
        { type: "hold", prop: "ball", at: 0.1, duration: 0.65 },
        { type: "face", face: "determined", at: 0.7, duration: 0.45 },
        { type: "throw", prop: "ball", to: 425, at: 1.0, duration: 0.9, flightTime: 1.4, height: 76 },
        { type: "say", text: "Your turn!", at: 2.75, duration: 0.9 },
        { type: "interact", target: "cup", kind: "pull", at: 7.0, duration: 0.9, strength: 1.15 },
      ],
    },
    {
      id: "mina", x: 350, size: 52, yaw: -8,
      spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" },
      motion: { preset: "soft", intensity: 1.0, hair: 1.3, cloth: 0.9 },
      actions: [
        { type: "catch", prop: "ball", at: 2.0, duration: 0.7 },
        { type: "face", face: "happy", at: 2.3, duration: 0.55 },
        { type: "put", x: 365, at: 3.0, duration: 0.7 },
        { type: "team-carry", target: "tariq", prop: "crate", to: 450, at: 4.2, duration: 2.0 },
        { type: "say", text: "Lift together!", at: 4.25, duration: 1.0 },
      ],
    },
    {
      id: "tariq", x: 460, size: 52, yaw: 8,
      spec: { name: "Tariq", hairStyle: "short", hair: "#342c2a", shirt: "#4a9877", pants: "#45516a" },
      motion: { preset: "heavy", intensity: 0.85, body: 1.1 },
      actions: [
        { type: "pose", pose: "think", at: 3.7, duration: 0.45 },
        { type: "react", kind: "anticipate", at: 4.1, duration: 0.6 },
        { type: "face", face: "determined", at: 4.3, duration: 0.5 },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.7-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
