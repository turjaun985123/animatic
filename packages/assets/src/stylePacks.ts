import type { SceneDocument } from "@animatic/core";

export interface StylePack {
  id: string; label: string;
  grade?: string; grain?: number; lineBoil?: number; stepped?: number;
  postfx?: Array<Record<string, unknown>>;
  background?: string; fontFamily?: string;
}
export const STYLE_PACKS: StylePack[] = [
  { id: "flat", label: "Flat Vector", grade: "none", grain: 0, lineBoil: 0 },
  { id: "papercut", label: "Paper Cutout", grade: "soft", grain: 0.04, lineBoil: 0.5, stepped: 2 },
  { id: "sketchy", label: "Sketchy Pencil", grade: "soft", grain: 0.12, lineBoil: 2.2, postfx: [{ effect: "posterize", levels: 5 }] },
  { id: "rubberhose", label: "Rubber-Hose Retro", grade: "cinema", grain: 0.1, lineBoil: 1.2, stepped: 2 },
  { id: "neon", label: "Neon Outline", grade: "vivid", grain: 0.03, postfx: [{ effect: "outline", threshold: 70 }, { effect: "bloom", threshold: 0.55, strength: 0.9, radius: 5 }] },
  { id: "chalkboard", label: "Chalkboard", grade: "noir", grain: 0.08, lineBoil: 1.4, postfx: [{ effect: "posterize", levels: 6 }], background: "#1d2b22" },
];
export function getStylePack(id: string): StylePack {
  const hit = STYLE_PACKS.find((p) => p.id === id);
  if (!hit) throw new Error(`Unknown style pack "${id}". Available: ${STYLE_PACKS.map((p) => p.id).join(", ")}`);
  return hit;
}
export function listStylePacks(): StylePack[] { return STYLE_PACKS; }
/** Apply a style pack to a scene (style fields + optional background/font overrides). */
export function applyStylePackToScene(scene: SceneDocument, packId: string): SceneDocument {
  const pack = getStylePack(packId);
  scene.style = {
    ...(scene.style as Record<string, unknown>),
    stylePack: pack.id,
    ...(pack.grade !== undefined ? { grade: pack.grade } : {}),
    ...(pack.grain !== undefined ? { grain: pack.grain } : {}),
    ...(pack.lineBoil !== undefined ? { lineBoil: pack.lineBoil } : {}),
    ...(pack.stepped !== undefined ? { stepped: pack.stepped } : {}),
    ...(pack.postfx ? { postfx: pack.postfx } : {}),
  };
  if (pack.background) scene.settings.background = { color: pack.background };
  if (pack.fontFamily) {
    const walk = (nodes: SceneDocument["nodes"]) => {
      for (const n of nodes) {
        if (n.type === "text") n.fontFamily = pack.fontFamily;
        if (n.type === "group") walk(n.children);
      }
    };
    walk(scene.nodes);
  }
  return scene;
}
