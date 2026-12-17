/**
 * Presets: named bundles of style pack + camera grammar + pacing + music
 * + caption style. applyPreset clones the scene, applies the style pack,
 * sets camera zoom grammar, and records preset metadata in scene.style.
 */
import type { SceneDocument } from "@animatic/core";
import { applyStylePackToScene } from "@animatic/assets";

export type CameraGrammar = "wide" | "medium" | "closeup";
export interface PresetDef {
  id: string;
  name: string;
  description: string;
  stylePack: string;
  cameraGrammar: CameraGrammar;
  pacing: number;
  music: "none" | "gentle" | "upbeat";
  captionStyle: { fontSize: number; color: string };
}
export const PRESETS: PresetDef[] = [
  { id: "kids-bedtime-story", name: "Kids Bedtime Story", description: "Soft flat look, wide framing, slow pace, gentle music, big captions.", stylePack: "flat", cameraGrammar: "wide", pacing: 0.8, music: "gentle", captionStyle: { fontSize: 48, color: "#ffffff" } },
  { id: "tech-explainer", name: "Tech Explainer", description: "Clean flat vector, medium framing, brisk pace, no music bed.", stylePack: "flat", cameraGrammar: "medium", pacing: 1.1, music: "none", captionStyle: { fontSize: 36, color: "#ffffff" } },
  { id: "punchy-comedy-short", name: "Punchy Comedy Short", description: "Sketchy energy, closeups, fast pacing, upbeat bed.", stylePack: "sketchy", cameraGrammar: "closeup", pacing: 1.3, music: "upbeat", captionStyle: { fontSize: 44, color: "#fde047" } },
  { id: "noir-documentary", name: "Noir Documentary", description: "Chalkboard noir grade, wide framing, measured pace.", stylePack: "chalkboard", cameraGrammar: "wide", pacing: 0.9, music: "none", captionStyle: { fontSize: 38, color: "#e2e8f0" } },
];
export function getPreset(id: string): PresetDef | undefined { return PRESETS.find((p) => p.id === id); }
const GRAMMAR_ZOOM: Record<CameraGrammar, number> = { wide: 0.8, medium: 1.0, closeup: 1.5 };

export function applyPreset(scene: SceneDocument, presetId: string): SceneDocument {
  const preset = getPreset(presetId);
  if (!preset) throw new Error(`Unknown preset "${presetId}". Available: ${PRESETS.map((p) => p.id).join(", ")}`);
  const clone = JSON.parse(JSON.stringify(scene)) as SceneDocument;
  applyStylePackToScene(clone, preset.stylePack);
  const style = clone.style as Record<string, unknown>;
  style["presetId"] = preset.id;
  style["pacing"] = preset.pacing;
  style["music"] = preset.music;
  style["captionStyle"] = preset.captionStyle;
  const setZoom = (nodes: SceneDocument["nodes"]): boolean => {
    for (const n of nodes) {
      if (n.type === "camera") { (n as unknown as { zoom: number }).zoom = GRAMMAR_ZOOM[preset.cameraGrammar]; return true; }
      if (n.type === "group" && setZoom(n.children)) return true;
    }
    return false;
  };
  setZoom(clone.nodes);
  return clone;
}
