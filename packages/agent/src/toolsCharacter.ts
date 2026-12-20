import { z } from "zod";
import { ToolError } from "./actions.js";
import { characterNode, snapshot } from "./actions.js";
import {
  STUDIO_LOOKS, OUTFITS, HAIR_STYLES, ACCESSORIES, HANDS, FACE_SHAPES,
  buildStudioLook, customizeCharacter, summarizeCharacterStyle, StudioCharacterError,
  PaletteSchema, FaceSpecSchema,
} from "@animatic/character";
import type { ToolExecutor, ToolDef } from "./tools.js";

/** v4 Phase 1 — Studio Character v2 tools (looks + restyle). */
export function registerCharacterTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);
  add({
    name: "list_character_looks",
    description: "List the Studio Character v2 catalog: 8 curated looks (id, name, role, description, outfit/hair/accessory summary) plus valid outfits, hair styles, accessories, hands and face shapes for add_character and apply_character_look.",
    inputSchema: z.object({}),
    execute: () => ({
      count: STUDIO_LOOKS.length,
      looks: STUDIO_LOOKS.map((l) => {
        const s = l.spec;
        return {
          id: l.id, name: l.name, role: l.role, description: l.description, tags: l.tags,
          outfit: s.outfit ?? null, hairStyle: s.hairStyle ?? null, accessories: s.accessories ?? [],
          hands: s.hands ?? "mitten", base: s.base ?? "humanoid",
        };
      }),
      options: { outfits: OUTFITS, hairStyles: HAIR_STYLES, accessories: ACCESSORIES, hands: HANDS, faceShapes: FACE_SHAPES },
    }),
  });
  add({
    name: "apply_character_look",
    description: "Restyle an existing character in place: apply a curated studio look (rebuilds body/face/hands), or patch outfit, hairStyle, accessories, gloves, hands, face and palette while keeping the node, transform and animation tracks. Use list_character_looks to see available looks and options.",
    inputSchema: z.object({
      character: z.string().min(1),
      look: z.string().min(1).optional(),
      outfit: z.enum(OUTFITS).optional(),
      hairStyle: z.enum(HAIR_STYLES).optional(),
      accessories: z.array(z.enum(ACCESSORIES)).max(12).optional(),
      hands: z.enum(HANDS).optional(),
      gloves: z.boolean().optional(),
      face: FaceSpecSchema.optional(),
      palette: PaletteSchema.optional(),
      height: z.number().positive().min(40).max(2000).optional(),
    }),
    execute: (_p, input) => {
      const scene = P.scene;
      const node = characterNode(scene, input.character);
      snapshot(P);
      let def;
      try {
        if (input.look !== undefined) {
          if (!STUDIO_LOOKS.some((l) => l.id === input.look)) {
            throw new ToolError("LOOK_NOT_FOUND", `Unknown studio look "${input.look}"`, `Available looks: ${STUDIO_LOOKS.map((l) => l.id).join(", ")}.`);
          }
          def = buildStudioLook(input.look, {
            ...(input.height !== undefined ? { height: input.height } : {}),
            ...(input.outfit ? { outfit: input.outfit } : {}),
            ...(input.hairStyle ? { hairStyle: input.hairStyle } : {}),
            ...(input.accessories ? { accessories: input.accessories } : {}),
            ...(input.hands ? { hands: input.hands } : {}),
            ...(input.gloves !== undefined ? { gloves: input.gloves } : {}),
            ...(input.face ? { face: input.face } : {}),
            ...(input.palette ? { palette: input.palette } : {}),
          });
        } else {
          const patch = {
            ...(input.outfit ? { outfit: input.outfit } : {}),
            ...(input.hairStyle ? { hairStyle: input.hairStyle } : {}),
            ...(input.accessories ? { accessories: input.accessories } : {}),
            ...(input.hands ? { hands: input.hands } : {}),
            ...(input.gloves !== undefined ? { gloves: input.gloves } : {}),
            ...(input.face ? { face: input.face } : {}),
            ...(input.palette ? { palette: input.palette } : {}),
          };
          if (Object.keys(patch).length === 0 && input.height === undefined) {
            throw new ToolError("VALIDATION", "apply_character_look needs a look or at least one style field", "Pass {character, look} or fields like {outfit}, {hairStyle}, {accessories}, {palette}.");
          }
          def = customizeCharacter(node.character, patch);
          if (input.height !== undefined) {
            throw new ToolError("VALIDATION", "height rebuild requires a look", "Pass {character, look, height} to rebuild proportions; height cannot be patched on without a look.");
          }
        }
      } catch (e) {
        if (e instanceof StudioCharacterError) throw new ToolError("VALIDATION", e.message, "Check apply_character_look inputs against list_character_looks.");
        throw e;
      }
      node.character = def;
      const summary = summarizeCharacterStyle(def);
      return { id: node.id, look: input.look ?? null, ...summary };
    },
  });
  return executor;
}
