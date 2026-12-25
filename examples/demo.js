import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";

const scene = {
  duration: 12,
  set: "park",
  camera: [
    { at: 3.2, duration: 1.2, x: 470, y: 460, zoom: 1.7 },
    { at: 6.6, duration: 1, x: 830, y: 460, zoom: 1.7 },
    { at: 9.4, duration: 1.2, x: 640, y: 390, zoom: 1.1 },
  ],
  characters: [
    { id: "mina", x: -90, size: 72, spec: { hairStyle: "ponytail", hair: "chestnut" }, actions: [
      { type: "walk", at: 0.3, duration: 3, to: 420 },
      { type: "pose", at: 3.6, duration: 2, pose: "wave" },
      { type: "face", at: 3.5, duration: 3.3, face: "happy" },
      { type: "say", at: 3.8, duration: 2.6, text: "Hi Rafi! Look what I made." },
      { type: "turn", at: 3.4, duration: 0.4, yaw: 20 },
      { type: "jump", at: 10, duration: 0.6 },
      { type: "face", at: 9.8, duration: 2.2, face: "laugh" },
      { type: "pose", at: 9.8, duration: 2.2, pose: "cheer" },
    ] },
    { id: "rafi", x: 880, size: 72, yaw: -20, spec: { skin: "tan", hairStyle: "spiky", shirt: "#4c8fd6" }, actions: [
      { type: "face", at: 6.6, duration: 2.8, face: "surprised" },
      { type: "say", at: 7, duration: 2.4, text: "Wow, you can move now!" },
      { type: "pose", at: 9.8, duration: 2.2, pose: "cheer" },
      { type: "face", at: 9.8, duration: 2.2, face: "laugh" },
      { type: "jump", at: 10.3, duration: 0.6 },
    ] },
  ],
};
mkdirSync("out", { recursive: true });
console.log(await exportMp4(scene, "out/demo.mp4"));
