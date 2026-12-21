// Cast definitions and character placement (Studio Character v2 looks + Motion Core idle/actions).
import type { CharacterDef, Track } from "@animatic/core";
import { buildStudioCharacter } from "@animatic/character";
import { createRig } from "@animatic/rig";
import { idleLife, generateAction } from "@animatic/motion";
import type { AnyBuilder } from "./core.js";
import { FPS } from "./core.js";

export function miraDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 340, outfit: "jacket", hairStyle: "tuft", accessories: ["scarf"],
    hands: "five", gloves: false, build: "child", face: { shape: "round", eyeStyle: "oval" },
    palette: {
      skin: "#e9b58d", hair: "#1f1a17", jacket: "#f2c23e", shirt: "#f2c23e", scarf: "#c81e1e",
      pants: "#1e3a63", shoe: "#c8a24a", line: "#141a26", accent: "#c81e1e",
    },
  });
}

export function eliasDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 450, outfit: "jacket", hairStyle: "side", accessories: ["beard"],
    hands: "five", build: "elder", face: { shape: "oval", ageLines: true, eyeStyle: "dot" },
    palette: {
      skin: "#d8a67f", hair: "#cfd8e3", beard: "#cfd8e3", jacket: "#22385c", shirt: "#22385c",
      pants: "#16233a", shoe: "#0b1220", line: "#0f172a", accent: "#d4a64a",
    },
  });
}

export function fisherDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 420, outfit: "jacket", hairStyle: "cap", accessories: ["beard"],
    hands: "five", build: "elder", face: { shape: "square", ageLines: true },
    palette: {
      skin: "#c9956d", hair: "#b9c2cc", beard: "#b9c2cc", jacket: "#5a4632", shirt: "#5a4632",
      pants: "#2a2f3a", shoe: "#1a1a1f", line: "#16130f", accent: "#d9a441", cap: "#2f4034",
    },
  });
}

export function childDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 235, outfit: "jacket", hairStyle: "curly", hands: "five",
    build: "child", face: { shape: "round" },
    palette: {
      skin: "#d9a47d", hair: "#231815", jacket: "#b44a3a", shirt: "#b44a3a", pants: "#2a3550",
      shoe: "#231f1c", line: "#1a1720", accent: "#f0b35a",
    },
  });
}

export function shopkeeperDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 400, outfit: "jacket", hairStyle: "bun", accessories: ["apron"],
    hands: "five", build: "average", face: { shape: "oval" },
    palette: {
      skin: "#c58d66", hair: "#2a211b", jacket: "#3f5a4e", shirt: "#3f5a4e", pants: "#2f3540",
      shoe: "#201a16", line: "#171b18", apron: "#c9b28a", accent: "#e0a458",
    },
  });
}

export function neighborDef(): CharacterDef {
  return buildStudioCharacter({
    base: "humanoid", height: 380, outfit: "hoodie", hairStyle: "long", hands: "five",
    build: "average", face: { shape: "oval" },
    palette: {
      skin: "#b97f5a", hair: "#1b1a1c", hoodie: "#3b4d63", shirt: "#3b4d63", pants: "#2a3140",
      shoe: "#191d24", line: "#12161c", accent: "#e0a458",
    },
  });
}

export function shiftTracks(tracks: Track[], dt: number): Track[] {
  return tracks.map((tr) => ({
    ...tr,
    keys: (tr.keys as Array<{ t: number; v?: unknown }>).map((k) => ({ ...k, t: k.t + dt })),
  } as unknown as Track));
}

export function defFor(kind: string): CharacterDef {
  switch (kind) {
    case "mira": return miraDef();
    case "elias": return eliasDef();
    case "fisher": return fisherDef();
    case "child": return childDef();
    case "shopkeeper": return shopkeeperDef();
    default: return neighborDef();
  }
}

export interface CharOpts {
  id: string; kind: string; x: number; y: number; dur: number; seed?: number; intensity?: number;
  flipX?: boolean; visible?: Array<[number, boolean]>;
  actions?: Array<{ action: string; at: number; duration?: number; intensity?: number; direction?: 1 | -1 }>;
  customTracks?: Track[];
}

/** Add a character node with idle life, optional actions and visibility keys. */
export function addCharacter(b: AnyBuilder, tracks: Track[], opts: CharOpts): void {
  const def = defFor(opts.kind);
  // Per-shot height override via scale is handled by caller if needed; keep canonical height.
  b.addNode({
    id: opts.id, type: "character", character: def,
    transform: { x: opts.x, y: opts.y }, ...(opts.flipX ? { flipX: true } : {}),
  } as never);
  const rig = createRig(def);
  const idle = idleLife(opts.id, rig, { duration: opts.dur, start: { x: opts.x, y: opts.y }, seed: opts.seed ?? 11, intensity: opts.intensity ?? 0.55 });
  tracks.push(...idle.tracks);
  for (const act of opts.actions ?? []) {
    const out = generateAction(act.action, opts.id, rig, {
      start: { x: opts.x, y: opts.y }, duration: act.duration ?? 1.5, direction: act.direction ?? 1,
      intensity: act.intensity ?? 0.85, fps: FPS,
    });
    tracks.push(...shiftTracks(out.tracks, act.at));
  }
  if (opts.visible) {
    tracks.push({
      target: `${opts.id}.visible`, kind: "discrete",
      keys: opts.visible.map(([t, v]) => ({ t, v })),
    } as unknown as Track);
  }
  if (opts.customTracks) tracks.push(...opts.customTracks);
}
