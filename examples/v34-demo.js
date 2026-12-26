import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

// Agent-native V3.4 showcase: hand gestures, independent head acting,
// expression transitions, crouching, a controlled fall and recovery.
const scene = {
  width: 640,
  height: 360,
  fps: 15,
  duration: 8,
  set: "park",
  camera: [
    { at: 2.4, duration: 0.7, x: 315, y: 235, zoom: 1.12 },
    { at: 4.4, duration: 0.6, x: 360, y: 245, zoom: 1.14 },
    { at: 6.0, duration: 0.1, x: 320, y: 170, zoom: 1.0 },
  ],
  characters: [
    {
      id: "kael", x: 320, size: 67, yaw: -5,
      spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" },
      tracks: {
        face: [
          { at: 0, value: "concerned" },
          { at: 1.4, value: "confused", ease: "smooth" },
          { at: 3.5, value: "fearful", ease: "smooth" },
          { at: 6.1, value: "determined", ease: "smooth" },
          { at: 7.1, value: "happy", ease: "smooth" },
        ],
        look: [
          { at: 0, x: -0.5, y: 0.1 },
          { at: 1.2, x: 0.75, y: -0.1, ease: "smooth" },
          { at: 3.0, x: 0.1, y: 0.4, ease: "smooth" },
          { at: 6.2, x: 0, y: 0, ease: "smooth" },
        ],
        head: [
          { at: 0, yaw: -12, tilt: 3 },
          { at: 1.2, yaw: 22, tilt: -4, ease: "smooth" },
          { at: 2.8, yaw: 5, tilt: 2, ease: "ease-out" },
          { at: 4.4, yaw: -18, tilt: 8, ease: "smooth" },
          { at: 6.0, yaw: 0, tilt: 0, ease: "smooth" },
        ],
      },
      actions: [
        { type: "gesture", hand: "right", gesture: "open", at: 0.2, duration: 1.15 },
        { type: "say", text: "Wait... did you hear that?", at: 0.55, duration: 1.5 },
        { type: "gesture", hand: "left", gesture: "point", at: 1.8, duration: 1.15 },
        { type: "pose", pose: "think", at: 2.0, duration: 1.0 },
        { type: "crouch", amount: 0.9, at: 3.15, duration: 1.0 },
        { type: "gesture", hand: "both", gesture: "stop", at: 3.55, duration: 0.9 },
        { type: "fall", direction: 1, at: 4.45, duration: 0.65 },
        { type: "recover", at: 5.35, duration: 1.15 },
        { type: "gesture", hand: "both", gesture: "thumbs-up", at: 6.9, duration: 0.85 },
        { type: "say", text: "I'm okay. Let's keep going.", at: 6.95, duration: 0.9 },
      ],
    },
  ],
};

mkdirSync("out", { recursive: true });
const result = await exportMp4(scene, "out/animatic-v3.4-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
