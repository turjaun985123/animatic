import { mkdirSync } from "node:fs";
import { exportMp4 } from "../src/index.js";
const scene = {
  duration: 9, set: "room",
  props: [
    { id: "chair", type: "chair", x: 430, size: 72 },
    { id: "table", type: "table", x: 690, size: 72 },
    { id: "cup", type: "cup", on: "table", size: 72 },
    { id: "ball", type: "ball", x: 1000, size: 72, moves: [{ at: 6.5, duration: 1, x: 780, arc: 260 }, { at: 7.5, duration: 0.8, x: 560, arc: 90 }] },
  ],
  characters: [
    { id: "mina", x: 150, size: 72, spec: { hairStyle: "ponytail", hair: "chestnut" }, actions: [
      { type: "walk", at: 0.2, duration: 2, to: 430 },
      { type: "sit", at: 2.4, duration: 6, on: "chair" },
      { type: "say", at: 3.2, duration: 2, text: "Time for a break." },
      { type: "face", at: 3, duration: 3, face: "happy" },
    ] },
    { id: "rafi", x: 950, size: 72, yaw: -15, spec: { skin: "tan", hairStyle: "short", shirt: "#4c8fd6" }, actions: [
      { type: "hold", at: 1, duration: 4.5, prop: "cup" },
      { type: "say", at: 5.4, duration: 1.8, text: "Catch the ball!" },
      { type: "face", at: 6.4, duration: 2.4, face: "laugh" },
    ] },
  ],
};
mkdirSync("out", { recursive: true });
console.log(await exportMp4(scene, "out/props.mp4"));
