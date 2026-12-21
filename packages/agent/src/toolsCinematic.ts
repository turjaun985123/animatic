/**
 * v4 Phase 6 — shot grammar tools: plans shots from the current scene
 * (subjects + dialogue) and runs the animatic gate. Dry-run by default;
 * apply:true appends camera tracks + cut markers only when the gate passes.
 */
import { z } from "zod";
import { planShots, evaluateAnimaticGate, type ShotPlanSpec } from "@animatic/cinematic";
import { snapshot, ToolError } from "./actions.js";
import type { ToolExecutor, ToolDef } from "./tools.js";
import type { SceneDocument } from "@animatic/core";

function findCameraId(scene: SceneDocument): string {
  const walk = (nodes: SceneDocument["nodes"]): string | null => {
    for (const n of nodes) {
      if (n.type === "camera") return n.id;
      if (n.type === "group") { const f = walk(n.children); if (f) return f; }
    }
    return null;
  };
  return walk(scene.nodes) ?? "camera";
}

export function registerCinematicTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "plan_shots",
    description: "Plan cinematic shots (wide/two-shot/medium/close-up/insert) from the current scene's characters and dialogue, run the animatic gate (dialogue coverage, shot tiling/durations, framing, camera bounds), and optionally apply camera tracks + cut markers. Dry-run unless apply:true; applies only when the gate passes.",
    inputSchema: z.object({
      minShotSec: z.number().min(0.2).max(10).optional(),
      apply: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      const scene = P.scene;
      const subjects: ShotPlanSpec["subjects"] = [];
      const collect = (nodes: SceneDocument["nodes"]) => {
        for (const n of nodes) {
          if (n.type === "character") {
            subjects.push({
              id: n.id,
              x: n.transform?.x ?? scene.settings.width / 2,
              y: n.transform?.y ?? scene.settings.height * 0.82,
              height: n.character.height ?? scene.settings.height * 0.45,
            });
          } else if (n.type === "group") collect(n.children);
        }
      };
      collect(scene.nodes);
      if (!subjects.length) {
        throw new ToolError("NO_SUBJECTS", "plan_shots needs at least one character in the scene.", "Add a character with add_character first.");
      }
      const spec: ShotPlanSpec = {
        width: scene.settings.width,
        height: scene.settings.height,
        duration: Math.max(0.1, scene.duration || 0),
        fps: scene.settings.fps || 30,
        cameraId: findCameraId(scene),
        subjects,
        lines: scene.dialogue.map((d) => ({ id: d.id, character: d.character, start: d.start, end: d.end ?? d.start })),
        ...(input.minShotSec !== undefined ? { minShotSec: input.minShotSec } : {}),
      };
      const plan = planShots(spec);
      const gate = evaluateAnimaticGate(spec, plan);
      let applied = false;
      let tracksAdded = 0;
      let markersAdded = 0;
      if (input.apply && gate.pass) {
        snapshot(P);
        P.scene.tracks.push(...(plan.tracks as unknown as SceneDocument["tracks"]));
        tracksAdded = plan.tracks.length;
        const existing = new Set(P.scene.markers.map((m) => m.name));
        for (const marker of plan.markers) {
          if (!existing.has(marker.name)) {
            P.scene.markers.push({ name: marker.name, t: marker.t });
            markersAdded++;
          }
        }
        applied = true;
      }
      return {
        applied,
        gate: { pass: gate.pass, coveragePct: gate.coveragePct, issues: gate.issues },
        shots: plan.shots.map((s) => ({
          id: s.id, kind: s.kind, start: s.start, end: s.end,
          subjects: s.subjectIds, focal: s.focalSubjectId ?? null, camera: s.camera,
        })),
        shotCount: plan.shots.length,
        tracksAdded,
        markersAdded,
      };
    },
  });

  return executor;
}
