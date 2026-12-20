/**
 * Quick start example for Part-Kit Character Builder, 2.5D Scene Angles & Depth Movement on the main repo.
 * Run: npx tsx examples/run-partkit.ts
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPartCharacter, customizePartCharacter, CHARACTER_TEMPLATES } from "@animatic/character";
import { applySceneAngle, SCENE_ANGLE_PRESETS } from "@animatic/motion";
import { buildScene25D } from "@animatic/templates";
import { createFullExecutor } from "@animatic/agent";

async function main() {
  // 1. Build a custom character part by part (head, mouth, hand, leg)
  const def = buildPartCharacter({
    base: "nusrat",
    height: 236,
    head: { shape: "heart", nose: "button", hairStyle: "ponytail", jawWidth: 1.0 },
    mouth: { set: "vis15", style: "pout", lipColor: "#b44350" },
    hand: { variant: "five", poseL: "open", poseR: "thumbsUp", cuff: "buttoned" },
    leg: { footStyle: "sandal", trouserFit: "slim" },
  });
  console.log("Custom character built:", {
    bones: def.rig.bones.length,
    head: def.params["partHeadShape"],
    mouth: def.mouthSet,
    rightHand: def.params["handPoseR"],
    shoes: def.params["footStyle"],
  });

  // 2. Restyle parts idempotently without losing rig identity
  const restyled = customizePartCharacter(def, { hand: { poseR: "peace" }, leg: { footStyle: "sneaker" } });
  console.log("Restyled hand pose:", restyled.params["handPoseR"], "footStyle:", restyled.params["footStyle"]);

  // 3. Build a complete 2.5D multiplane scene from templates + angles + Bengali lip-sync
  const { scene } = await buildScene25D({
    name: "quickstart-25d",
    backdrop: "dhaka-riverfront",
    angle: "three-quarter-left",
    depthWalk: true,
    cast: CHARACTER_TEMPLATES.slice(0, 3).map((t, i) => ({
      id: `actor-${i}`, template: t.id, depth: i === 1 ? 0 : 90 * (i - 1),
    })),
  });
  const angled = applySceneAngle(scene, "three-quarter-right", { turnHeads: true });
  console.log("2.5D scene:", {
    size: `${angled.settings.width}x${angled.settings.height}`,
    duration: angled.duration,
    depthPlanes: angled.nodes.filter((n) => (n.depth ?? 0) !== 0).length,
    anglesAvailable: SCENE_ANGLE_PRESETS.map((a) => a.id).length,
  });

  // 4. Use the 7 new unified agent tools (90 tools total on createFullExecutor)
  const workDir = mkdtempSync(join(tmpdir(), "animatic-partkit-ex-"));
  const ex = createFullExecutor(workDir);
  const r = await ex.execute("create_part_scene", { angle: "low-angle", backdrop: "stage-night" });
  console.log("Agent tool create_part_scene ok:", r.ok, "executor tool count:", ex.tools.size);
}

main().catch((e) => { console.error(e); process.exit(1); });
