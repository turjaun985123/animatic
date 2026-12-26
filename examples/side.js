import { writeFileSync, mkdirSync } from "node:fs";
import { toPng } from "../src/raster.js";
import { characterGroup, svgDocument, HAIR_STYLES } from "../src/index.js";
mkdirSync("out", { recursive: true });
let out = "";
HAIR_STYLES.forEach((hairStyle, i) => { out += characterGroup({ hairStyle, shirt: "#3fa58c", hair: "chestnut" }, { x: 110 + i * 200, y: 290, size: 62, side: 1, step: i * 1.05, face: "happy" }); });
writeFileSync("out/side.png", await toPng(svgDocument(1200, 320, out)));
