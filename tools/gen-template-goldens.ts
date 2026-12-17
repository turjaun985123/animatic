#!/usr/bin/env tsx
/** Regenerate GOLDEN_HASHES in packages/templates/src/fill.ts from sample fills. */
import { TEMPLATES, fillTemplate } from "@animatic/templates";
import { hashFrameAt } from "@animatic/render";
const out: Record<string, string> = {};
for (const t of TEMPLATES) {
  const { scene } = await fillTemplate(t.id, structuredClone(t.sampleData), { seed: 7, fps: 30 });
  out[t.id] = hashFrameAt(scene, scene.duration * 0.5, { width: 320, height: 180 });
  console.log(t.id, out[t.id]);
}
console.log(JSON.stringify(out, null, 2));
