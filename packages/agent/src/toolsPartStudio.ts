import { z } from "zod";
import {
  HeadPartSpecSchema, MouthPartSpecSchema, HandPartSpecSchema, LegPartSpecSchema,
  PART_HEAD_SHAPES, NOSE_STYLES, EAR_STYLES, PART_HAIR_STYLES, MOUTH_STYLES, MOUTH_CORNER_STYLES,
  HAND_POSE_NAMES, CUFF_STYLES, SLEEVE_LENGTHS, FOOT_STYLES, TROUSER_FITS, STANCE_STYLES,
  OUTFITS, PaletteSchema, CHARACTER_TEMPLATES, getCharacterTemplate,
  buildPartCharacter, customizePartCharacter, PartCharacterSpecSchema,
} from "@animatic/character";
import { SCENE_ANGLE_PRESETS, applySceneAngle, moveDepthTracks, headTurnTracks, generateAction } from "@animatic/motion";
import { createRig } from "@animatic/rig";
import { buildScene25D, SCENE_25D_BACKDROPS, type Scene25DSpec } from "@animatic/templates";
import type { SceneDocument, SceneNode } from "@animatic/core";
import { ToolError, findNode, snapshot } from "./actions.js";
import type { ToolExecutor, ToolDef } from "./tools.js";

function findCharacterNode(scene: SceneDocument, id: string): Extract<SceneNode, { type: "character" }> {
  const f = findNode(scene, id);
  if (!f || f.node.type !== "character") {
    throw new ToolError("CHARACTER_NOT_FOUND", `Character node "${id}" not found in current scene.`, "Add one first with add_part_character (or pass a character id from describe_scene).");
  }
  return f.node;
}

/** Register the 7 Part-Kit Character & 2.5D Scene Studio tools onto the unified executor. */
export function registerPartStudioTools(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);

  add({
    name: "list_part_catalog",
    description: "List the Part-Kit Character Studio catalog: 7 head shapes, 6 nose styles, mouth styles & vis9/vis15 sets, 8 hand poses, cuffs, sleeves, 6 foot/shoe styles, trouser fits, hair styles, 12 CHARACTER_TEMPLATES with full part specs, 12 SCENE_ANGLE_PRESETS and 4 2.5D backdrops.",
    inputSchema: z.object({}),
    execute: () => ({
      characterTemplateCount: CHARACTER_TEMPLATES.length,
      templates: CHARACTER_TEMPLATES.map((t) => ({ id: t.id, name: t.name, role: t.role, description: t.description, tags: t.tags, pitch: t.pitch, spec: t.spec })),
      parts: {
        headShapes: PART_HEAD_SHAPES, noseStyles: NOSE_STYLES, earStyles: EAR_STYLES, hairStyles: PART_HAIR_STYLES,
        mouthStyles: MOUTH_STYLES, mouthSets: ["vis9", "vis15"], mouthCorners: MOUTH_CORNER_STYLES,
        handVariants: ["five", "mitten"], handPoses: HAND_POSE_NAMES, cuffs: CUFF_STYLES, sleeves: SLEEVE_LENGTHS,
        footStyles: FOOT_STYLES, trouserFits: TROUSER_FITS, stances: STANCE_STYLES, outfits: OUTFITS,
      },
      angles: SCENE_ANGLE_PRESETS.map((a) => ({ id: a.id, label: a.label, description: a.description, cam: a.cam, focal: a.focal })),
      backdrops: SCENE_25D_BACKDROPS,
    }),
  });

  add({
    name: "add_part_character",
    description: "Add a deeply customizable Part-Kit character to the scene from one of 12 CHARACTER_TEMPLATES (e.g. haripada-babu-pro, ayesha-sari-pro, yamraj-commander) with optional overrides for head, mouth, hand and leg parts. Supports placement (x, y), 2.5D depth and flipX.",
    inputSchema: z.object({
      id: z.string().min(1),
      template: z.string().min(1).optional(),
      spec: PartCharacterSpecSchema.partial().optional(),
      x: z.number().optional(), y: z.number().optional(), depth: z.number().min(-1500).max(3000).optional(),
      flipX: z.boolean().optional(),
      head: HeadPartSpecSchema.optional(), mouth: MouthPartSpecSchema.optional(),
      hand: HandPartSpecSchema.optional(), leg: LegPartSpecSchema.optional(),
    }),
    execute: (_p, input) => {
      if (findNode(P.scene, input.id)?.node) throw new ToolError("DUPLICATE_ID", `Node id "${input.id}" already exists in scene.`, "Choose a unique character id.");
      const tmpl = input.template ? getCharacterTemplate(input.template) : undefined;
      if (input.template && !tmpl) throw new ToolError("TEMPLATE_NOT_FOUND", `Unknown character template "${input.template}".`, `Use list_part_catalog to see the ${CHARACTER_TEMPLATES.length} templates: ${CHARACTER_TEMPLATES.map((t) => t.id).join(", ")}.`);
      const baseSpec = tmpl ? tmpl.spec : { base: "humanoid" };
      const merged = {
        ...baseSpec, ...input.spec, base: input.spec?.base ?? baseSpec.base,
        ...(input.head ? { head: { ...baseSpec.head, ...input.head } } : {}),
        ...(input.mouth ? { mouth: { ...baseSpec.mouth, ...input.mouth } } : {}),
        ...(input.hand ? { hand: { ...baseSpec.hand, ...input.hand } } : {}),
        ...(input.leg ? { leg: { ...baseSpec.leg, ...input.leg } } : {}),
      };
      let def;
      try { def = buildPartCharacter(merged as never); }
      catch (e) {
        throw new ToolError("INVALID_PART_SPEC", e instanceof Error ? e.message : String(e), "Check part enum values with list_part_catalog.");
      }
      snapshot(P);
      const w = P.scene.settings.width, h = P.scene.settings.height;
      const x = input.x ?? w / 2, y = input.y ?? h * 0.82, depth = input.depth ?? 0;
      const node = { id: input.id, type: "character", character: def, transform: { x, y, rot: 0 }, depth, flipX: input.flipX ?? false, z: 0 } as unknown as SceneNode;
      P.scene.nodes.push(node);
      P.scene.style = { ...(P.scene.style as Record<string, unknown>), depth25d: true };
      return { id: input.id, character: input.id, template: input.template ?? null, bones: def.rig.bones.length, height: def.height, mouthSet: def.mouthSet, handVariant: def.params["handVariant"], footStyle: def.params["footStyle"], depth, pos: { x, y } };
    },
  });

  add({
    name: "edit_character_parts",
    description: "Deeply rebuild the parts of an existing character in place while preserving its id, transform and animation tracks: head (shape, nose, hairStyle, size, jawWidth), mouth (style, set vis9/vis15, lipColor, width, corner), hand (variant five/mitten, pose or poseL/poseR, cuff, sleeve, gloves), leg (footStyle, trouserFit, legScale, footScale, stance), plus outfit, accessories and palette.",
    inputSchema: z.object({
      character: z.string().min(1),
      head: HeadPartSpecSchema.optional(), mouth: MouthPartSpecSchema.optional(),
      hand: HandPartSpecSchema.optional(), leg: LegPartSpecSchema.optional(),
      outfit: z.string().optional(), accessories: z.array(z.string()).max(12).optional(), palette: PaletteSchema.optional(),
    }),
    execute: (_p, input) => {
      const node = findCharacterNode(P.scene, input.character);
      snapshot(P);
      try {
        node.character = customizePartCharacter(node.character, {
          ...(input.head ? { head: input.head } : {}), ...(input.mouth ? { mouth: input.mouth } : {}),
          ...(input.hand ? { hand: input.hand } : {}), ...(input.leg ? { leg: input.leg } : {}),
          ...(input.outfit ? { outfit: input.outfit } : {}), ...(input.accessories ? { accessories: input.accessories } : {}), ...(input.palette ? { palette: input.palette } : {}),
        });
      } catch (e) {
        throw new ToolError("INVALID_PART_PATCH", e instanceof Error ? e.message : String(e), "Check part enum values with list_part_catalog.");
      }
      const d = node.character;
      return { id: node.id, bones: d.rig.bones.length, mouthSet: d.mouthSet, handVariant: d.params["handVariant"], handPoseL: d.params["handPoseL"], handPoseR: d.params["handPoseR"], footStyle: d.params["footStyle"], headShape: d.params["partHeadShape"], noseStyle: d.params["noseStyle"], outfit: d.params["outfit"] };
    },
  });

  add({
    name: "set_scene_angle",
    description: "Apply one of 12 cinematic scene/camera angle presets to the current scene (eye-level, 3/4 left/right, side-profile, low-angle, high-angle, bird's-eye, worm's-eye, dutch-tilt, over-the-shoulder, diagonal-raking, intimate-closeup). Enables 2.5D multiplane perspective projection and optionally turns character heads.",
    inputSchema: z.object({
      angle: z.string().min(1),
      zoom: z.number().positive().optional(), yaw: z.number().optional(), pitch: z.number().optional(), focal: z.number().positive().optional(),
      turnHeads: z.boolean().optional().default(true),
    }),
    execute: (_p, input) => {
      if (!SCENE_ANGLE_PRESETS.some((a) => a.id === input.angle)) {
        throw new ToolError("ANGLE_NOT_FOUND", `Unknown scene angle "${input.angle}".`, `Available angles: ${SCENE_ANGLE_PRESETS.map((a) => a.id).join(", ")}.`);
      }
      snapshot(P);
      P.scene = applySceneAngle(P.scene, input.angle, { ...(input.zoom !== undefined ? { zoom: input.zoom } : {}), ...(input.yaw !== undefined ? { yaw: input.yaw } : {}), ...(input.pitch !== undefined ? { pitch: input.pitch } : {}), ...(input.focal !== undefined ? { focal: input.focal } : {}), turnHeads: input.turnHeads });
      const camNode = (function findCam(ns: SceneNode[]): Extract<SceneNode, { type: "camera" }> | null {
        for (const n of ns) { if (n.type === "camera") return n; if (n.type === "group") { const f = findCam(n.children); if (f) return f; } } return null;
      })(P.scene.nodes);
      return { angle: input.angle, style: { projection: (P.scene.style as Record<string, unknown>)["projection"], focalLength: (P.scene.style as Record<string, unknown>)["focalLength"] }, camera: camNode ? { zoom: camNode.zoom, yaw: camNode.yaw ?? 0, pitch: camNode.pitch ?? 0, transform: camNode.transform } : null };
    },
  });

  add({
    name: "animate_depth_move",
    description: "Animate a character walking through 2.5D depth: moves toward/away from the camera along depth (-1500 close foreground .. 0 main plane .. +2500 far horizon) with perspective scaling and a synchronized no-slide leg/arm walk cycle on x, y, depth and limb tracks.",
    inputSchema: z.object({
      character: z.string().min(1), toX: z.number(), toDepth: z.number().min(-1200).max(4000),
      fromX: z.number().optional(), fromDepth: z.number().min(-1200).max(4000).optional(),
      at: z.number().min(0).optional().default(0), duration: z.number().min(0.2).optional().default(3),
      withWalkCycle: z.boolean().optional().default(true),
    }),
    execute: (_p, input) => {
      const node = findCharacterNode(P.scene, input.character);
      snapshot(P);
      const tracks = moveDepthTracks(node.id, {
        toX: input.toX, toDepth: input.toDepth,
        ...(input.fromX !== undefined ? { fromX: input.fromX } : { fromX: node.transform?.x ?? input.toX }),
        ...(input.fromDepth !== undefined ? { fromDepth: input.fromDepth } : { fromDepth: node.depth ?? 0 }),
        groundY: node.transform?.y ?? P.scene.settings.height * 0.82,
        at: input.at, duration: input.duration, fps: P.scene.settings.fps, withWalkCycle: input.withWalkCycle,
      });
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      P.scene.style = { ...(P.scene.style as Record<string, unknown>), depth25d: true, projection: "perspective25d" };
      P.scene.duration = Math.max(P.scene.duration, input.at + input.duration + 0.4);
      return { character: input.character, tracksAdded: tracks.length, duration: input.duration, toDepth: input.toDepth, toX: input.toX };
    },
  });

  add({
    name: "set_head_angle",
    description: "Animate a character's 2.5D head turn (yaw -1 left profile .. 0 front .. +1 right profile; pitch -1 down .. +1 up). Facial features (eyes, brows, nose, mouth) foreshorten and shift in 2.5D space while keeping lip-sync visemes attached.",
    inputSchema: z.object({
      character: z.string().min(1), yaw: z.number().min(-1).max(1), pitch: z.number().min(-1).max(1).optional().default(0),
      fromYaw: z.number().min(-1).max(1).optional(), at: z.number().min(0).optional().default(0), duration: z.number().min(0.05).optional().default(0.6),
    }),
    execute: (_p, input) => {
      findCharacterNode(P.scene, input.character);
      snapshot(P);
      const tracks = headTurnTracks(input.character, { yaw: input.yaw, pitch: input.pitch, ...(input.fromYaw !== undefined ? { fromYaw: input.fromYaw } : {}), at: input.at, duration: input.duration });
      P.scene.tracks.push(...(tracks as unknown as SceneDocument["tracks"]));
      P.scene.duration = Math.max(P.scene.duration, input.at + input.duration + 0.2);
      return { character: input.character, headYaw: input.yaw, headPitch: input.pitch, tracksAdded: tracks.length };
    },
  });

  add({
    name: "create_part_scene",
    description: "One-call 2.5D multiplane scene creation from Part-Kit character templates: builds a depth-layered backdrop (dhaka-riverfront, stage-night, studio-office, market-alley), casts Part-Kit characters with depth positions and actions, optional lip-synced dialogue (local formant synth), and a chosen scene angle preset. Optionally replaces current project scene.",
    inputSchema: z.object({
      name: z.string().optional(), backdrop: z.enum(SCENE_25D_BACKDROPS).optional(),
      angle: z.string().optional(), aspect: z.enum(["16:9", "9:16"]).optional(),
      title: z.string().optional(), subtitle: z.string().optional(),
      duration: z.number().min(1).optional(), seed: z.union([z.number(), z.string()]).optional(),
      cast: z.array(z.object({
        id: z.string(), template: z.string(),
        x: z.number().optional(), y: z.number().optional(), depth: z.number().optional(),
        flipX: z.boolean().optional(), headYaw: z.number().optional(), height: z.number().optional(),
        actions: z.array(z.object({ action: z.string(), at: z.number().optional(), duration: z.number().optional() })).optional(),
      })).optional(),
      lines: z.array(z.object({ who: z.string(), text: z.string() })).optional(),
      replace: z.boolean().optional().default(true),
    }),
    execute: async (_p, input) => {
      const castSpec = input.cast?.map((c) => ({
        id: c.id, template: c.template, depth: c.depth ?? 0,
        ...(c.x !== undefined ? { x: c.x } : {}), ...(c.y !== undefined ? { y: c.y } : {}),
        ...(c.flipX !== undefined ? { flipX: c.flipX } : {}), ...(c.headYaw !== undefined ? { headYaw: c.headYaw } : {}), ...(c.height !== undefined ? { height: c.height } : {}),
        ...(c.actions ? { actions: c.actions } : {}),
      }));
      const spec = {
        name: input.name ?? "partkit-25d-scene",
        backdrop: input.backdrop ?? "dhaka-riverfront",
        angle: input.angle ?? "three-quarter-left",
        aspect: input.aspect ?? "16:9",
        title: input.title ?? "ঢাকার সকাল · 2.5D",
        subtitle: input.subtitle ?? "Part-Kit Character Studio · multiplane depth",
        duration: input.duration ?? 7,
        seed: input.seed ?? 17,
        ...(castSpec ? { cast: castSpec } : {}),
        ...(input.lines ? { lines: input.lines } : {}),
      } as Scene25DSpec;
      let built;
      try { built = await buildScene25D(spec, { fps: P.scene.settings.fps || 30 }); }
      catch (e) {
        throw new ToolError("SCENE25D_BUILD_FAILED", e instanceof Error ? e.message : String(e), "Check template ids (list_part_catalog), angle ids and speaker ids in cast.");
      }
      if (input.replace !== false) {
        snapshot(P);
        P.scene = built.scene;
        P.actionsMeta = [];
      }
      return {
        name: built.scene.name, width: built.scene.settings.width, height: built.scene.settings.height, duration: built.scene.duration,
        nodes: built.scene.nodes.map((n) => ({ id: n.id, type: n.type, depth: n.depth ?? 0 })),
        castCount: built.scene.nodes.filter((n) => n.type === "character").length,
        dialogueCount: built.scene.dialogue.length, trackCount: built.scene.tracks.length,
        angle: (built.scene.style as Record<string, unknown>)["sceneAngle"],
      };
    },
  });

  // Quiet reference so tree-shakers keep generateAction import shared if used in future updates
  void generateAction;
  void createRig;
  return executor;
}
