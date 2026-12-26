import { mkdirSync } from "node:fs";
import { exportMp4, planScene } from "../src/index.js";

// V3.9 headless orchestration showcase: an intent DAG schedules a route,
// dialogue, automatic approach/high-five, then a live follow of a moving target.
const scene = planScene({
  width: 640,
  height: 360,
  fps: 15,
  duration: 9,
  set: "park",
  camera: [
    { at: 0, duration: 0.5, x: 320, y: 180, zoom: 1.0 },
    { at: 5.0, duration: 0.8, x: 500, y: 180, zoom: 1.03 },
  ],
  obstacles: [
    { id: "stone-bench", x: 190, y: 270, width: 132, height: 82, padding: 5, visible: true, color: "#958875" },
  ],
  characters: [
    { id: "kael", x: 68, y: 300, size: 46, spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" }, motion: { preset: "natural", intensity: 1.05 } },
    { id: "mina", x: 455, y: 300, size: 46, yaw: -8, spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" }, motion: { preset: "soft", intensity: 0.95, hair: 1.2 } },
    { id: "tariq", x: 570, y: 300, size: 46, yaw: -5, spec: { name: "Tariq", hairStyle: "short", hair: "#342c2a", shirt: "#4a9877", pants: "#45516a" }, motion: { preset: "heavy", intensity: 0.8 } },
  ],
  intents: [
    { id: "kael-route", actor: "kael", kind: "move", x: 345, y: 300, duration: 2.8, style: "walk" },
    { id: "kael-line", actor: "kael", kind: "speak", text: "I found the way around!", at: 0.35, duration: 1.9 },
    { id: "approach-mina", actor: "kael", kind: "approach", target: "mina", dependsOn: "kael-route", duration: 1.25 },
    { id: "greeting", actor: "kael", kind: "interact", target: "mina", interaction: "high-five", autoApproach: false, dependsOn: "approach-mina", duration: 0.8 },
    { id: "mina-leaves", actor: "mina", kind: "move", x: 545, y: 292, at: 5.1, duration: 1.9, style: "walk" },
    { id: "tariq-follows", actor: "tariq", kind: "follow", target: "mina", at: 5.1, duration: 2.2, distance: 82, style: "walk" },
    { id: "mina-happy", actor: "mina", kind: "emote", face: "happy", reaction: "nod", at: 4.4, duration: 0.75 },
    { id: "tariq-line", actor: "tariq", kind: "speak", text: "Wait for me!", at: 6.1, duration: 1.3 },
  ],
});

mkdirSync("out", { recursive: true });
console.log("V3.9 planned order:", scene.plan.order.join(" -> "));
console.log("Resolved schedule:", scene.plan.nodes.map(({ id, at, end }) => `${id} ${at.toFixed(2)}-${end.toFixed(2)}s`).join(" | "));
const result = await exportMp4(scene, "out/animatic-v3.9-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
