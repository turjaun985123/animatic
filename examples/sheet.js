import { writeFileSync, mkdirSync } from "node:fs";
import { characterGroup, svgDocument, EXPRESSIONS, HAIR_STYLES, POSES } from "../src/index.js";

const hero = { name: "Mina", hairStyle: "bob" };
let out = "";
const label = (t, x, y) => `<text x="${x}" y="${y}" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#3a2430">${t}</text>`;
Object.keys(EXPRESSIONS).forEach((face, i) => { const x = 110 + i * 200; out += characterGroup(hero, { x, y: 290, size: 62, face }) + label(face, x, 325); });
[-28, -14, 0, 14, 28].forEach((yaw, i) => { const x = 160 + i * 320; out += characterGroup({ hairStyle: "ponytail", hair: "chestnut", shirt: "#3fa58c" }, { x, y: 620, size: 68, yaw }) + label(`yaw ${yaw}`, x, 655); });
const cast = [{ skin: "brown", hairStyle: "short", shirt: "#f2a93b" }, { skin: "porcelain", hair: "blonde", hairStyle: "long", shirt: "#7b68c8" }, { skin: "tan", hairStyle: "bun", glasses: true, shirt: "#4c8fd6" }, { skin: "deep", hairStyle: "spiky", shirt: "#66b86a" }, { hair: "pink", hairStyle: "bob", shirt: "#ffffff", build: "tall" }];
const poses = Object.keys(POSES);
cast.forEach((c, i) => { const x = 160 + i * 320; out += characterGroup(c, { x, y: 970, size: 62, pose: poses[i], face: "happy", yaw: (i - 2) * 8 }) + label(`${c.hairStyle} / ${poses[i]}`, x, 1005); });
void HAIR_STYLES;
mkdirSync("out", { recursive: true });
const svg = svgDocument(1600, 1030, out);
writeFileSync("out/sheet.svg", svg);
const { Resvg } = await import("@resvg/resvg-js").catch(() => ({}));
if (Resvg) writeFileSync("out/sheet.png", new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
