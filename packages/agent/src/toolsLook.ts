import { z } from "zod";
import {
  BLEND_MODES, CameraLensSchema, FillGradientSchema, NodeFilterSchema, NodeMaskSchema,
  type SceneDocument,
} from "@animatic/core";
import { ToolError, findNode, snapshot } from "./actions.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

const LightIn = z.object({
  id: z.string().min(1),
  kind: z.enum(["ambient", "point", "spot"]).default("point"),
  x: z.number().optional(), y: z.number().optional(),
  color: z.string().default("#fff2cc"),
  intensity: z.number().min(0).max(2).default(0.6),
  radius: z.number().positive().max(5000).default(320),
  spread: z.number().positive().max(Math.PI * 2).default(Math.PI / 3),
  direction: z.number().default(-Math.PI / 2),
  softness: z.number().min(0).max(1).default(0.6),
  mode: z.enum(["screen", "overlay", "soft-light", "multiply"]).default("screen"),
});

function findCameraNode(scene: SceneDocument, id?: string): Extract<SceneDocument["nodes"][number], { type: "camera" }> {
  const walk = (nodes: SceneDocument["nodes"]): Extract<SceneDocument["nodes"][number], { type: "camera" }> | null => {
    for (const n of nodes) {
      if (n.type === "camera" && (!id || n.id === id)) return n;
      if (n.type === "group") { const f = walk(n.children); if (f) return f; }
    }
    return null;
  };
  const cam = walk(scene.nodes);
  if (!cam) throw new ToolError("CAMERA_NOT_FOUND", `Camera "${id ?? "camera"}" not found`, "Call create_project or set_camera first to ensure a camera exists.");
  return cam;
}

/** v4 Phase 2 — scene v3 look/light tools: lights, camera lens, per-node appearance. */
export function registerLookTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "add_light",
    description: "Add a scene v3 light node (ambient/point/spot) with color, intensity, radius, spread, softness and blend mode; position and intensity/radius/color can be animated with tracks. Lights render camera-aware over the scene.",
    inputSchema: LightIn,
    execute: (_p, input) => {
      const s = P.scene;
      if (findNode(s, input.id)) throw new ToolError("DUPLICATE_ID", `Node "${input.id}" already exists`, "Choose a different id or remove the existing node.");
      snapshot(P);
      const light = {
        kind: input.kind, color: input.color, intensity: input.intensity, radius: input.radius,
        spread: input.spread, direction: input.direction, softness: input.softness, mode: input.mode,
      };
      s.nodes.push({
        id: input.id, type: "light", light,
        transform: { x: input.x ?? s.settings.width / 2, y: input.y ?? s.settings.height * 0.3 },
      } as never);
      return { id: input.id, light };
    },
  });

  add({
    name: "set_camera_lens",
    description: "Set camera lens effects (v3): vignette, depth-of-field blur with focusY/focusRange, and bloom with bloomRadius. Values can be animated with tracks on `<camera>.lens.<field>`. Pass clear:true to remove lens effects.",
    inputSchema: z.object({
      camera: z.string().optional(),
      vignette: z.number().min(0).max(1).optional(),
      dof: z.number().min(0).max(40).optional(),
      focusY: z.number().min(0).max(1).optional(),
      focusRange: z.number().min(0).max(1).optional(),
      bloom: z.number().min(0).max(1).optional(),
      bloomRadius: z.number().min(0).max(80).optional(),
      clear: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      const cam = findCameraNode(P.scene, input.camera);
      if (input.clear) {
        snapshot(P);
        delete cam.lens;
        return { camera: cam.id, lens: null };
      }
      const { camera: _camera, clear: _clear, ...patch } = input;
      if (Object.keys(patch).length === 0) throw new ToolError("VALIDATION", "set_camera_lens needs at least one lens field or clear:true", "Pass fields like {vignette:0.3, dof:4} or {clear:true}.");
      snapshot(P);
      const merged = { ...cam.lens, ...patch };
      cam.lens = CameraLensSchema.parse(merged);
      return { camera: cam.id, lens: cam.lens };
    },
  });

  add({
    name: "style_node",
    description: "Apply scene v3 look properties to one node: blendMode (multiply/screen/overlay/add/...), filter (blur/brightness/contrast/saturate/hueRotate/grayscale/sepia/dropShadow; null to clear), mask (rect/ellipse/polygon in node-local coords; null to clear), or shape fillGradient (linear/radial stops; null to clear). Pass clear:true to reset all look properties.",
    inputSchema: z.object({
      id: z.string().min(1),
      blendMode: z.enum(BLEND_MODES).optional(),
      filter: z.union([NodeFilterSchema.partial(), z.null()]).optional(),
      mask: z.union([NodeMaskSchema, z.null()]).optional(),
      fillGradient: z.union([FillGradientSchema, z.null()]).optional(),
      clear: z.boolean().optional(),
    }),
    execute: (_p, input) => {
      const found = findNode(P.scene, input.id);
      if (!found) throw new ToolError("NOT_FOUND", `Node "${input.id}" not found`, "Check the node id (describe_scene lists all node ids).");
      const node = found.node as unknown as Record<string, unknown>;
      if (node["type"] === "camera" || node["type"] === "overlay" || node["type"] === "light") {
        throw new ToolError("NOT_STYLABLE", `Node "${input.id}" (${String(node["type"])}) cannot take blend/filter/mask styling`, "Style drawable nodes (shape, sprite, text, character, particles).");
      }
      const hasField = input.blendMode !== undefined || input.filter !== undefined || input.mask !== undefined || input.fillGradient !== undefined || input.fillGradient === null;
      if (!input.clear && !hasField) throw new ToolError("VALIDATION", "style_node needs a look field or clear:true", "Pass blendMode, filter, mask, fillGradient, or {clear:true}.");
      const hasShape = node["shape"] !== undefined && typeof node["shape"] === "object" && node["shape"] !== null;
      if (input.fillGradient && !hasShape) throw new ToolError("NOT_SHAPE", `Node "${input.id}" has no shape for fillGradient`, "Use style_node fillGradient only on shape or sprite nodes; use filter/blendMode/mask for other node types.");
      snapshot(P);
      if (input.clear) {
        delete node["blendMode"]; delete node["filter"]; delete node["mask"];
        if (hasShape) delete (node["shape"] as Record<string, unknown>)["fillGradient"];
      } else {
        if (input.blendMode !== undefined) node["blendMode"] = input.blendMode;
        if (input.filter === null) delete node["filter"]; else if (input.filter !== undefined) node["filter"] = input.filter;
        if (input.mask === null) delete node["mask"]; else if (input.mask !== undefined) node["mask"] = input.mask;
        if (input.fillGradient === null) { if (hasShape) delete (node["shape"] as Record<string, unknown>)["fillGradient"]; }
        else if (input.fillGradient !== undefined) (node["shape"] as Record<string, unknown>)["fillGradient"] = input.fillGradient;
      }
      const shape = hasShape ? (node["shape"] as Record<string, unknown>) : null;
      return {
        id: input.id, nodeType: node["type"],
        style: {
          blendMode: node["blendMode"] ?? null, filter: node["filter"] ?? null,
          mask: node["mask"] ?? null, fillGradient: shape?.["fillGradient"] ?? null,
        },
      };
    },
  });
  return executor;
}
