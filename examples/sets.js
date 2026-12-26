import { writeFileSync, mkdirSync } from "node:fs";
import { toPng } from "../src/raster.js";
import { createScene, renderScene, SETS } from "../src/index.js";
mkdirSync("out", { recursive: true });
for (const set of SETS.slice(1)) {
  const scene = createScene({ set, duration: 1, characters: [{ id: "a", x: 500, size: 72 }, { id: "b", x: 800, size: 72, spec: { hairStyle: "short", shirt: "#f2a93b" } }] });
  writeFileSync(`out/${set}.png`, await toPng(renderScene(scene, 0.5)));
}
