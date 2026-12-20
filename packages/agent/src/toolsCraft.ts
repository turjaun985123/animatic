import { z } from "zod";
import {
  CraftColorSchema, LineStyleSchema, TEXTURE_BLENDS, TEXTURE_KINDS, TextureSchema,
  applyOverlapPolish, type OverlapOptions,
} from "@animatic/craft";
import { ToolError, snapshot } from "./actions.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

const SetTextureInput = z.object({
  kind: z.enum(TEXTURE_KINDS).optional(),
  opacity: z.number().min(0).max(1).optional(),
  strength: z.number().min(0).max(1).optional(),
  scale: z.number().min(0.25).max(8).optional(),
  seed: z.number().int().min(0).max(1_000_000_000).optional(),
  blend: z.enum(TEXTURE_BLENDS).optional(),
  color: CraftColorSchema.optional(),
  angle: z.number().min(-360).max(360).optional(),
  density: z.number().min(0.1).max(4).optional(),
  clear: z.boolean().optional(),
});

const SetLineStyleInput = z.object({
  weight: z.number().min(0.25).max(4).optional(),
  taper: z.number().min(0).max(1).optional(),
  roughness: z.number().min(0).max(12).optional(),
  ink: CraftColorSchema.optional(),
  seed: z.number().int().min(0).max(1_000_000_000).optional(),
  clear: z.boolean().optional(),
});

const PolishOverlapInput = z.object({
  omega: z.number().min(0.5).max(60).optional(),
  damping: z.number().min(0.05).max(1).optional(),
  lag: z.number().min(0).max(1).optional(),
  suffix: z.string().min(1).max(80).optional(),
  fps: z.number().positive().max(120).optional(),
});

/** v4 Phase 3 — craft polish tools: procedural textures, line polish and motion overlap. */
export function registerCraftTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "set_texture",
    description: "Set a deterministic procedural texture overlay on the scene (paper/canvas/halftone/watercolor/grunge/scanlines) with opacity, strength, scale, seed, blend, color, angle and density. Rendered after grade/grain and before captions; skipped for transparent output. Pass clear:true to remove it.",
    inputSchema: SetTextureInput,
    execute: (_p, input) => {
      const style = { ...(P.scene.style as Record<string, unknown>) };
      if (input.clear) {
        snapshot(P);
        delete style["texture"];
        P.scene.style = style;
        return { texture: null, style: P.scene.style };
      }
      if (!input.kind) {
        throw new ToolError("VALIDATION", "set_texture needs a kind or clear:true", `Pass kind: ${TEXTURE_KINDS.join("|")}, or {clear:true} to remove the texture.`);
      }
      const { clear: _clear, ...rest } = input;
      const spec = TextureSchema.parse(rest);
      snapshot(P);
      style["texture"] = spec;
      P.scene.style = style;
      return { texture: spec, style: P.scene.style };
    },
  });

  add({
    name: "set_line_style",
    description: "Set craft line polish for the scene: stroke weight multiplier, open-path taper, deterministic roughness and ink color override. Scales shape and character stroke widths and overrides line-colored outlines; rough/taper apply to open shape strokes. Pass clear:true to reset.",
    inputSchema: SetLineStyleInput,
    execute: (_p, input) => {
      const style = { ...(P.scene.style as Record<string, unknown>) };
      if (input.clear) {
        snapshot(P);
        delete style["lines"];
        P.scene.style = style;
        return { lines: null, style: P.scene.style };
      }
      const { clear: _clear, ...rest } = input;
      const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      if (Object.keys(patch).length === 0) {
        throw new ToolError("VALIDATION", "set_line_style needs at least one field or clear:true", "Pass weight, taper, roughness, ink or seed, or {clear:true}.");
      }
      const existing = LineStyleSchema.safeParse(style["lines"]);
      const base = existing.success ? existing.data : {};
      const lines = LineStyleSchema.parse({ ...base, ...patch });
      snapshot(P);
      style["lines"] = lines;
      P.scene.style = style;
      return { lines, style: P.scene.style };
    },
  });

  add({
    name: "polish_overlap",
    description: "Apply motion-overlap/follow-through polish to plain scalar rotation tracks (default suffix .rot) using a deterministic damped-spring resampler with optional lag. Acausal lag delays the follow, damping controls settle/overshoot, and a settle tail converges back to the authored final pose. Clipped/looped/offset/time-scaled tracks are skipped. Pure computation replaces the scene with an undo snapshot.",
    inputSchema: PolishOverlapInput,
    execute: (_p, input) => {
      const opts: Partial<OverlapOptions> = {};
      if (input.omega !== undefined) opts.omega = input.omega;
      if (input.damping !== undefined) opts.damping = input.damping;
      if (input.lag !== undefined) opts.lag = input.lag;
      if (input.suffix !== undefined) opts.suffix = input.suffix;
      if (input.fps !== undefined) opts.fps = input.fps;
      const result = applyOverlapPolish(P.scene, opts);
      if (result.candidates === 0) {
        throw new ToolError(
          "NO_ROTATION_TRACKS",
          `No plain scalar tracks ending in "${result.options.suffix}" with 2+ keys`,
          "Add rotation tracks (e.g. head.rot, arm.rot) first, or pass a different suffix.",
        );
      }
      if (result.modified === 0) {
        throw new ToolError(
          "NO_POLISHABLE_TRACKS",
          `All ${result.candidates} matching rotation tracks were skipped (clipped/looped/offset/time-scaled or zero duration)`,
          "Polish plain scalar tracks without clipId/loop/offset/timeScale, or unclip them first.",
        );
      }
      snapshot(P);
      P.scene = result.scene;
      return {
        options: result.options, candidates: result.candidates, modified: result.modified,
        keys: result.keys, skipped: result.skipped, style: P.scene.style,
      };
    },
  });
  return executor;
}
