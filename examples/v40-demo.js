import { mkdirSync } from "node:fs";
import { exportFilm, orchestrateFilm } from "../src/index.js";

// V4.0 headless orchestration demo:
// shot 1 replans around a moving cart and schedules a greeting;
// shot 2 deliberately starts from mismatched authored positions so the
// continuity repair can carry the previous shot's end poses forward.
const input = {
  fade: 0.28,
  continuity: "repair",
  recover: true,
  shots: [
    {
      width: 640, height: 360, fps: 15, duration: 5.6, set: "park",
      camera: [{ at: 0, duration: 0.6, x: 320, y: 180, zoom: 1.02 }],
      obstacles: [
        { id: "moving-cart", x: 560, y: 252, width: 54, height: 108, padding: 3, visible: true, color: "#9c836b",
          moves: [
            { at: 0.6, duration: 1.5, x: 245, y: 252 },
            { at: 3.0, duration: 1.0, x: 500, y: 252 },
          ] },
      ],
      props: [{ id: "ball", type: "ball", x: 430, y: 285, size: 25, color: "#e5a23b" }],
      characters: [
        { id: "kael", x: 72, y: 300, size: 46, spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" }, motion: { preset: "natural", intensity: 1.0 } },
        { id: "mina", x: 492, y: 300, size: 46, yaw: -8, spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" }, motion: { preset: "soft", intensity: 0.95, hair: 1.2 } },
        { id: "tariq", x: 590, y: 300, size: 46, yaw: -5, spec: { name: "Tariq", hairStyle: "short", hair: "#342c2a", shirt: "#4a9877", pants: "#45516a" }, motion: { preset: "heavy", intensity: 0.85 } },
      ],
      intents: [
        { id: "kael-route", actor: "kael", kind: "move", x: 395, y: 300, duration: 3.0, style: "run" },
        { id: "kael-line", actor: "kael", kind: "speak", text: "Watch out! That cart is moving!", at: 0.25, duration: 1.6 },
        { id: "mina-surprised", actor: "mina", kind: "emote", face: "surprised", reaction: "recoil", at: 0.55, duration: 0.9 },
        { id: "approach-mina", actor: "kael", kind: "approach", target: "mina", dependsOn: "kael-route", duration: 0.65 },
        { id: "greeting", actor: "kael", kind: "interact", target: "mina", interaction: "high-five", autoApproach: false, dependsOn: "approach-mina", duration: 0.8 },
        { id: "tariq-nod", actor: "tariq", kind: "emote", face: "happy", reaction: "nod", at: 4.35, duration: 0.75 },
      ],
    },
    {
      width: 640, height: 360, fps: 15, duration: 4.0, set: "park",
      camera: [{ at: 0, duration: 0.6, x: 330, y: 180, zoom: 1.0 }],
      props: [{ id: "ball", type: "ball", x: 80, y: 285, size: 25, color: "#e5a23b" }],
      characters: [
        { id: "kael", x: 80, y: 300, size: 46, spec: { name: "Kael", hairStyle: "spiky", hair: "black", shirt: "#426fbd", pants: "#33415f" }, motion: { preset: "natural", intensity: 1.0 } },
        { id: "mina", x: 540, y: 300, size: 46, yaw: 0, spec: { name: "Mina", hairStyle: "ponytail", hair: "chestnut", shirt: "#d85d83", pants: "#405078" }, motion: { preset: "soft", intensity: 0.95, hair: 1.2 } },
        { id: "tariq", x: 600, y: 300, size: 46, yaw: 0, spec: { name: "Tariq", hairStyle: "short", hair: "#342c2a", shirt: "#4a9877", pants: "#45516a" }, motion: { preset: "heavy", intensity: 0.85 } },
      ],
      intents: [
        { id: "mina-line", actor: "mina", kind: "speak", text: "That was close. Everyone okay?", at: 0.25, duration: 1.6 },
        { id: "kael-follow", actor: "kael", kind: "follow", target: "mina", at: 0.3, duration: 2.7, distance: 84, style: "walk" },
        { id: "tariq-reassure", actor: "tariq", kind: "gesture", gesture: "thumbs-up", hand: "right", at: 0.6, duration: 0.9 },
        { id: "kael-smile", actor: "kael", kind: "emote", face: "happy", reaction: "settle", at: 3.0, duration: 0.8 },
      ],
    },
  ],
};

const planned = orchestrateFilm(input, {
  continuity: "repair",
  recover: true,
  repair: { maxRepairDistance: 520 },
});
console.log("V4.0 orchestration:", planned.orchestration);
console.log("Continuity diagnostics:", planned.diagnostics.map((item) => `${item.code}: ${item.message}`).join(" | ") || "none");
console.log("Shot schedule:", planned.film.shots.map((shot, index) => `shot ${index + 1} ${shot.start.toFixed(2)}-${(shot.start + shot.frames / shot.scene.fps).toFixed(2)}s`).join(" | "));

mkdirSync("out", { recursive: true });
const result = await exportFilm({ shots: planned.shots, fade: input.fade }, "out/animatic-v4.0-demo.mp4", {
  workers: 1,
  quality: "standard",
  onProgress: ({ frames, total }) => {
    if (frames % 30 === 0 || frames === total) process.stdout.write(`\rRendering ${frames}/${total} frames`);
  },
});
console.log("\n", result);
