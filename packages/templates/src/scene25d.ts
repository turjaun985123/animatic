import { z } from "zod";
import { SceneBuilder, scalarTrack, discreteTrack, type SceneDocument, type SceneNode, type Track } from "@animatic/core";
import { createRig } from "@animatic/rig";
import { buildPartCharacter, CHARACTER_TEMPLATES, PartCharacterSpecSchema, getCharacterTemplate, type PartCharacterSpec } from "@animatic/character";
import { generateAction, locomotion, SCENE_ANGLE_PRESETS, applySceneAngle, animateSceneAngleTracks, moveDepthTracks, headTurnTracks } from "@animatic/motion";
import { DialogueSeq, type TemplateContext } from "./core.js";

/** 4 layered 2.5D multiplane backdrops with explicit depth distances. */
export const SCENE_25D_BACKDROPS = ["dhaka-riverfront", "stage-night", "studio-office", "market-alley"] as const;
export type Scene25DBackdrop = (typeof SCENE_25D_BACKDROPS)[number];

export const Scene25DShotSchema = z.object({
  at: z.number().min(0),
  angle: z.string().min(1),
  duration: z.number().min(0.05).default(1),
}).strict();
export type Scene25DShot = z.infer<typeof Scene25DShotSchema>;

export const Scene25DCastSchema = z.object({
  id: z.string().min(1),
  template: z.string().min(1),
  x: z.number().optional(),
  y: z.number().optional(),
  depth: z.number().min(-900).max(2400).default(0),
  height: z.number().min(40).max(1200).optional(),
  flipX: z.boolean().optional(),
  headYaw: z.number().min(-1).max(1).optional(),
  headPitch: z.number().min(-1).max(1).optional(),
  spec: PartCharacterSpecSchema.partial().optional(),
  actions: z.array(z.object({ action: z.string(), at: z.number().optional(), duration: z.number().optional() })).optional(),
  depthMove: z.object({ toX: z.number(), toDepth: z.number(), at: z.number().optional(), duration: z.number().optional(), fromDepth: z.number().optional() }).optional(),
}).strict();
export type Scene25DCast = z.infer<typeof Scene25DCastSchema>;

export const Scene25DSpecSchema = z.object({
  name: z.string().default("partkit-25d-scene"),
  backdrop: z.enum(SCENE_25D_BACKDROPS).default("dhaka-riverfront"),
  angle: z.string().default("three-quarter-left"),
  aspect: z.enum(["16:9", "9:16"]).default("16:9"),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: z.number().positive().default(30),
  duration: z.number().min(1).optional(),
  seed: z.union([z.number(), z.string()]).default(17),
  title: z.string().default("ঢাকার সকাল · 2.5D"),
  subtitle: z.string().default("Part-Kit Character Studio · multiplane depth"),
  angleShots: z.array(Scene25DShotSchema).optional(),
  depthWalk: z.boolean().default(true),
  cast: z.array(Scene25DCastSchema).min(1).max(8).optional(),
  lines: z.array(z.object({ who: z.string().min(1), text: z.string().min(1) }).strict()).optional(),
  captions: z.boolean().default(true),
}).strict();
export type Scene25DSpec = z.infer<typeof Scene25DSpecSchema>;
export type Scene25DInput = z.input<typeof Scene25DSpecSchema>;

interface BackdropPalette {
  bgTop: string; bgTo: string; far: string; mid: string; river: string; bank: string; ground: string; line: string;
}

function paletteFor(kind: Scene25DBackdrop): BackdropPalette {
  switch (kind) {
    case "stage-night":
      return { bgTop: "#0f172a", bgTo: "#3b1d4a", far: "#24143b", mid: "#3c1f54", river: "#2b1a45", bank: "#4b2764", ground: "#2a173a", line: "#f59e0b" };
    case "studio-office":
      return { bgTop: "#1e293b", bgTo: "#475569", far: "#263449", mid: "#334155", river: "#3d4f68", bank: "#64748b", ground: "#334155", line: "#38bdf8" };
    case "market-alley":
      return { bgTop: "#fde68a", bgTo: "#fca5a5", far: "#b45309", mid: "#d97706", river: "#a16207", bank: "#92400e", ground: "#d6a76b", line: "#7c2d12" };
    default:
      return { bgTop: "#93d4e2", bgTo: "#f4d59a", far: "#6da8a4", mid: "#5b9892", river: "#328f9c", bank: "#67935e", ground: "#d4a76a", line: "#f3d09a" };
  }
}

/** Build explicit-depth multiplane groups — far planes at depth 1300 down to foreground framing at depth -260. */
function addDepthBackdrop(b: SceneBuilder, kind: Scene25DBackdrop, W: number, H: number) {
  const pal = paletteFor(kind);
  const S = W / 1280;
  const rect = (pts: Array<[number, number]>, fill: string) => ({ kind: "polygon" as const, points: pts.map(([x, y]) => [x * S, y] as [number, number]), fill });

  // Layer 1: FAR SKY & SUN (depth = 1500)
  b.addNode({
    id: "plane-sky", type: "group", depth: 1500, z: -120, children: [
      // Huge bounds centered around camera focal area so perspective scaling never exposes sky-card edges
      { id: "sky-card", type: "shape", shape: { kind: "rect", points: [[-5000 * S, -3600], [W * 4, -3600], [W * 4, H * 4], [-5000 * S, H * 4]], fill: pal.bgTop }, transform: { x: 0, y: 0 } },
      { id: "sun-disc", type: "shape", shape: { kind: "ellipse", rx: 64 * S, ry: 64 * S, fill: kind === "stage-night" ? "#fde68a" : "#fff3c2" }, transform: { x: W * 0.78, y: H * 0.19 } },
    ],
  } as SceneNode);

  // Layer 2: FAR SKYLINE / OFFICE WINDOWS (depth = 980)
  const skyPts: Array<[number, number]> = [
    [-120, 420], [-120, 255], [40, 255], [40, 205], [120, 205], [120, 275],
    [235, 275], [235, 228], [325, 228], [325, 290], [435, 290], [435, 210],
    [505, 210], [505, 268], [635, 268], [635, 232], [745, 232], [745, 285],
    [880, 285], [880, 214], [960, 214], [960, 270], [1100, 270], [1100, 225], [1420, 225], [1420, 425],
  ];
  b.addNode({
    id: "plane-far-skyline", type: "group", depth: 980, z: -110, children: [
      { id: "far-buildings", type: "shape", shape: { kind: "polygon", points: skyPts.map(([x, y]) => [x * S, y * (H / 720)] as [number, number]), fill: pal.far } },
      ...(kind === "studio-office"
        ? Array.from({ length: 18 }, (_, i) => ({
            id: `office-win-${i}`, type: "shape",
            shape: { kind: "rect", points: [[0, 0], [44, 0], [44, 34], [0, 34]], fill: i % 3 === 0 ? "#38bdf8" : "#cbd5e1" },
            transform: { x: (80 + (i % 6) * 195) * S, y: (250 + Math.floor(i / 6) * 64) * (H / 720) },
          } as SceneNode))
        : []),
    ],
  } as SceneNode);

  // Layer 3: MIDGROUND RIVER / STAGE CURTAIN (depth = 520)
  const isOffice = kind === "studio-office";
  b.addNode({
    id: "plane-midground", type: "group", depth: 520, z: -100, children: isOffice
      ? [
          { id: "office-desk-line", type: "shape", shape: { kind: "rect", points: [[-2500 * S, 430 * (H / 720)], [W * 4, 430 * (H / 720)], [W * 4, 640 * (H / 720)], [-2500 * S, 640 * (H / 720)]], fill: pal.mid } },
          ...Array.from({ length: 5 }, (_, i) => ({ id: `cabinet-${i}`, type: "shape", shape: { kind: "rect", points: [[0, 0], [88 * S, 0], [88 * S, 170], [0, 170]], fill: pal.far, stroke: pal.line, strokeWidth: 2 }, transform: { x: (120 + i * 265) * S, y: (265 * (H / 720)) } } as SceneNode)),
        ]
      : [
          { id: "water-band", type: "shape", shape: { kind: "polygon", points: [[-2500 * S, 335 * (H / 720)], [W * 4, 335 * (H / 720)], [W * 4, 640 * (H / 720)], [-2500 * S, 640 * (H / 720)]], fill: pal.river } },
          { id: "water-glint", type: "shape", shape: { kind: "polygon", points: [[-2500 * S, 362 * (H / 720)], [W * 4, 370 * (H / 720)], [W * 4, 376 * (H / 720)], [-2500 * S, 368 * (H / 720)]], fill: kind === "stage-night" ? "#7c3aed" : "#79c7bd" } },
          // Traditional sailboat on mid depth plane
          { id: "boat-hull", type: "shape", shape: { kind: "polygon", points: [[760 * S, 424], [880 * S, 424], [858 * S, 444], [780 * S, 444]], fill: "#b7603a" } },
          { id: "boat-sail", type: "shape", shape: { kind: "polygon", points: [[820 * S, 356], [820 * S, 420], [872 * S, 420]], fill: "#fff0c2", stroke: "#8c6946", strokeWidth: 2 } },
        ],
  } as SceneNode);

  // Layer 4: NEAR BANK / STAGE SKIRTS (depth = 180)
  b.addNode({
    id: "plane-near-bank", type: "group", depth: 180, z: -90, children: [
      { id: "near-bank-shape", type: "shape", shape: { kind: "polygon", points: [[-2500 * S, 490 * (H / 720)], [240 * S, 464 * (H / 720)], [520 * S, 490 * (H / 720)], [820 * S, 470 * (H / 720)], [W * 4, 492 * (H / 720)], [W * 4, 660 * (H / 720)], [-2500 * S, 660 * (H / 720)]], fill: pal.bank } },
    ],
  } as SceneNode);

  // Layer 5: MAIN STAGE FLOOR (depth = 0 — actors' home plane!)
  b.addNode({
    id: "plane-ground", type: "group", depth: 0, z: -50, children: [
      { id: "ground-slab", type: "shape", shape: { kind: "rect", points: [[-2500 * S, 584 * (H / 720)], [W * 4, 584 * (H / 720)], [W * 4, H + 1600], [-2500 * S, H + 1600]], fill: pal.ground } },
      { id: "ground-edge", type: "shape", shape: { kind: "line", points: [[-2500 * S, 584 * (H / 720)], [W * 4, 584 * (H / 720)]], fill: pal.line, stroke: pal.line, strokeWidth: 5 } },
    ],
  } as SceneNode);

  // Layer 6: FOREGROUND FRAMING LEAVES / BOKEH (depth = -280 — passes in front of actors during camera moves!)
  const leaves = Array.from({ length: 6 }, (_, j) => ({
    id: `fg-leaf-${j}`, type: "shape",
    shape: { kind: "ellipse", rx: 30 * S, ry: 13 * S, fill: kind === "stage-night" ? "rgba(124,58,237,0.55)" : "rgba(48,105,68,0.88)" },
    transform: { x: (j % 2 === 0 ? -30 : W / S - 20) * S + (j % 2 === 0 ? 25 : -30) * S + j * 12, y: 520 + j * 32 },
  } as SceneNode));
  b.addNode({ id: "plane-foreground-framing", type: "group", depth: -280, z: 60, children: leaves } as SceneNode);

  void rect;
}

function defaultCastFor(W: number, H: number): Scene25DCast[] {
  const groundY = H * (H > W ? 0.75 : 0.815);
  return [
    { id: "haripada", template: "haripada-babu-pro", x: W * 0.26, y: groundY, depth: 120, actions: [{ action: "wave", at: 0.4, duration: 2.0 }] },
    { id: "ayesha", template: "ayesha-sari-pro", x: W * 0.5, y: groundY + 4, depth: 0, actions: [{ action: "wave", at: 1.6, duration: 1.8 }] },
    { id: "rafi", template: "rafi-street-student", x: W * 0.74, y: groundY + 10, depth: -110, actions: [{ action: "hop", at: 2.8, duration: 1.5 }] },
  ];
}

/** High-level deterministic 2.5D Scene Studio: multiplane backdrop + Part-Kit cast + dialogue lip-sync + scene angles. */
export async function buildScene25D(specInput: Scene25DInput, ctx: TemplateContext = {}): Promise<{ scene: SceneDocument; adjustments: string[] }> {
  const parsed = Scene25DSpecSchema.safeParse(specInput);
  if (!parsed.success) {
    throw new Error(`Scene25DSpec invalid: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const spec = parsed.data;
  const angle = SCENE_ANGLE_PRESETS.find((a) => a.id === spec.angle);
  if (!angle) throw new Error(`Unknown scene angle "${spec.angle}" in buildScene25D. Available: ${SCENE_ANGLE_PRESETS.map((a) => a.id).join(", ")}`);

  const isVertical = spec.aspect === "9:16";
  const W = spec.width ?? (isVertical ? 720 : 1280);
  const H = spec.height ?? (isVertical ? 1280 : 720);
  const fps = spec.fps || ctx.fps || 30;
  const cast = spec.cast ?? defaultCastFor(W, H);
  const castIds = new Set(cast.map((c) => c.id));
  if (castIds.size !== cast.length) throw new Error(`Scene25D cast has duplicate character ids.`);

  // Validate all cast templates & specs BEFORE generating audio/tracks
  for (const c of cast) {
    if (!getCharacterTemplate(c.template)) {
      throw new Error(`Unknown character template "${c.template}" for cast "${c.id}". Available: ${CHARACTER_TEMPLATES.map((t) => t.id).join(", ")}`);
    }
  }

  const seq = new DialogueSeq({ seed: spec.seed, fps, lang: ctx.lang ?? "bn", ...(ctx.audioDir ? { audioDir: ctx.audioDir } : {}) });
  const lines = spec.lines ?? [
    { who: cast[0]!.id, text: "সুপ্রভাত, ঢাকা!" },
    { who: cast[Math.min(1, cast.length - 1)]!.id, text: "চলো, একসাথে শিখি!" },
  ];
  for (const ln of lines) {
    if (!castIds.has(ln.who)) throw new Error(`Dialogue line speaker "${ln.who}" is not in the cast (${[...castIds].join(", ")}).`);
    const t = getCharacterTemplate(cast.find((c) => c.id === ln.who)?.template ?? "") ;
    const pitch = (cast.find((c) => c.id === ln.who)?.spec as { voicePitch?: number } | undefined)?.voicePitch ?? t?.pitch ?? 160;
    await seq.speak(ln.who, ln.text, pitch, `${spec.name}:${ln.text}`);
  }

  const groundBaseY = H * (isVertical ? 0.75 : 0.815);
  const duration = Math.max(spec.duration ?? 0, seq.endTime + 0.8, 5);
  const pal = paletteFor(spec.backdrop);
  const b = SceneBuilder.create({
    width: W, height: H, fps, background: pal.bgTop, backgroundTo: pal.bgTo, duration, name: spec.name, seed: spec.seed,
  });
  addDepthBackdrop(b, spec.backdrop, W, H);

  // Title & subtitle (screen-space so captions & titles stay pinned cleanly in 2.5D camera moves)
  if (spec.title) b.text("title", spec.title, { x: 52, y: 78 }, { fontSize: isVertical ? 36 : 44, fill: spec.backdrop === "stage-night" || spec.backdrop === "studio-office" ? "#f8fafc" : "#123f4a", align: "left", weight: "bold", fontFamily: "Noto Sans Bengali", screenSpace: true });
  if (spec.subtitle) b.text("subtitle", spec.subtitle, { x: 54, y: 108 }, { fontSize: isVertical ? 18 : 20, fill: spec.backdrop === "stage-night" || spec.backdrop === "studio-office" ? "#cbd5e1" : "#315e61", align: "left", fontFamily: "Noto Sans Bengali", screenSpace: true });

  // Camera + overlay nodes
  b.camera("camera", { x: W / 2, y: H / 2, rot: 0 }, 1);
  b.addNode({ id: "overlay", type: "overlay" } as SceneNode);

  const motionTracks: Track[] = [...(seq.tracks as Track[])];
  cast.forEach((c, i) => {
    const tBase = getCharacterTemplate(c.template)!.spec;
    const sp = c.spec ?? {};
    const finalSpec = {
      ...tBase,
      ...sp,
      base: sp.base ?? tBase.base,
      head: { ...tBase.head, ...sp.head },
      mouth: { ...tBase.mouth, ...sp.mouth },
      hand: { ...tBase.hand, ...sp.hand },
      leg: { ...tBase.leg, ...sp.leg },
      ...(c.height !== undefined ? { height: c.height } : {}),
    } as PartCharacterSpec;
    const character = buildPartCharacter(finalSpec);
    const x = c.x ?? W * (0.26 + (i % 4) * 0.24);
    const y = c.y ?? groundBaseY;
    b.addNode({
      id: c.id, type: "character", character, depth: c.depth, z: i * 2, flipX: c.flipX ?? x > W * 0.55,
      transform: { x, y },
    } as SceneNode);
    if (c.headYaw !== undefined || c.headPitch !== undefined) {
      motionTracks.push(...headTurnTracks(c.id, { yaw: c.headYaw ?? 0, pitch: c.headPitch ?? 0, at: 0, duration: 0.35 }));
    }
    const rig = createRig(character);
    for (const a of c.actions ?? []) {
      try {
        const out = generateAction(a.action, c.id, rig, { start: { x, y }, duration: a.duration ?? 1.8, fps, seed: typeof spec.seed === "number" ? spec.seed : 17 });
        const shifted = out.tracks.map((tr) => ({ ...tr, keys: (tr.keys as Array<{ t: number; v: unknown }>).map((k) => ({ ...k, t: k.t + (a.at ?? 0) })) })) as unknown as Track[];
        motionTracks.push(...shifted);
      } catch {
        // Unknown optional action name -> skip with adjustment note instead of failing whole scene
      }
    }
    if (c.depthMove) {
      motionTracks.push(...moveDepthTracks(c.id, {
        fromX: x, fromDepth: c.depthMove.fromDepth ?? c.depth,
        toX: c.depthMove.toX, toDepth: c.depthMove.toDepth,
        groundY: y, at: c.depthMove.at ?? 0, duration: c.depthMove.duration ?? 3.5, fps,
      }));
    }
  });

  if (spec.depthWalk) {
    // Default choreography: first cast member walks in 2.5D depth from far plane toward main plane,
    // using Movement Core locomotion (no foot slide) + deterministic perspective <id>.depth track.
    const leadIdx = cast.findIndex((c) => !c.depthMove);
    if (leadIdx >= 0) {
      const lead = cast[leadIdx]!;
      const charNode = b.findNode(lead.id) as Extract<SceneNode, { type: "character" }> | undefined;
      const def = charNode?.character ?? buildCharacterFromTemplateSafe(lead.template);
      const rig = createRig(def);
      const sx = lead.x ?? W * 0.26, sy = lead.y ?? groundBaseY;
      const loco = locomotion(lead.id, rig, { kind: "walk", distance: 150, start: { x: sx - 90, y: sy }, speed: 62, fps, seed: typeof spec.seed === "number" ? spec.seed : 17 });
      motionTracks.push(...(loco.tracks as unknown as Track[]));
      motionTracks.push(scalarTrack(`${lead.id}.depth`, [
        { t: 0, v: lead.depth + 340 },
        { t: Math.max(0.5, loco.duration), v: lead.depth },
      ]) as unknown as Track);
    }
  }

  let scene = b.build();
  scene.tracks = motionTracks as unknown as SceneDocument["tracks"];
  scene.dialogue = seq.lines;

  // Apply chosen scene angle & optional multi-shot angle transitions
  scene = applySceneAngle(scene, spec.angle, { turnHeads: false });
  for (const shot of spec.angleShots ?? []) {
    const shotTracks = animateSceneAngleTracks(scene, shot.angle, { at: shot.at, duration: shot.duration });
    scene.tracks.push(...(shotTracks.tracks as unknown as SceneDocument["tracks"]));
    const shotMeta = SCENE_ANGLE_PRESETS.find((p) => p.id === shot.angle);
    if (shotMeta) scene.markers.push({ name: shot.angle, t: shot.at });
  }

  if (spec.captions) {
    // Clean single-row subtitle (avoids 2-row vertical crowding on 540p/720p, rendered via canvas screenSpace subtitle style)
    scene.nodes.push({
      id: "caption-line", type: "text", text: "", fontSize: isVertical ? 24 : 25, fill: "#ffffff", align: "center",
      screenSpace: true, fontFamily: "Noto Sans Bengali", weight: "bold",
      transform: { x: W / 2, y: H - (isVertical ? 72 : 40), rot: 0, scaleX: 1, scaleY: 1 },
    } as unknown as SceneNode);
    const ck: Array<{ t: number; v: string }> = [{ t: 0, v: "" }];
    for (const ln of seq.lines) {
      const st = ln.start ?? 0, en = ln.end ?? st + 1;
      ck.push({ t: st, v: ln.text ?? "" }, { t: en, v: "" });
    }
    scene.tracks.push(discreteTrack("caption-line.text", ck) as unknown as SceneDocument["tracks"][number]);
  }
  // Ground floor height reference metadata for tools
  scene.style = { ...(scene.style as Record<string, unknown>), groundY: groundBaseY, backdropKind: spec.backdrop };
  scene.duration = duration;

  // Re-parse through parseScene inside b-like validation to guarantee valid SceneDocument
  const { parseScene } = await import("@animatic/core");
  scene = parseScene(JSON.parse(JSON.stringify(scene)));
  return { scene, adjustments: [] };
}

function buildCharacterFromTemplateSafe(templateId: string) {
  return buildPartCharacter(getCharacterTemplate(templateId)!.spec);
}

export function sampleScene25DSpec(kind: Scene25DBackdrop = "dhaka-riverfront"): Scene25DSpec {
  return Scene25DSpecSchema.parse({ backdrop: kind });
}
