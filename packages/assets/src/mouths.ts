import { VISEME_9, VISEME_15, getVisemeSet, type MouthArt, type VisemeSetDef } from "@animatic/lipsync";
export type { MouthArt, VisemeSetDef };
export { VISEME_9, VISEME_15, getVisemeSet };
export interface MouthGeometry { openH: number; widthMul: number; round: number; teeth: number; tongue: number; closed: boolean }
/** Geometry (in head-radius units) for drawing a viseme mouth. */
export function mouthGeometry(viseme: string, setName = "vis9"): MouthGeometry {
  const art = getVisemeSet(setName).art[viseme] ?? getVisemeSet(setName).art["REST"]!;
  return {
    openH: art.jawOpen, widthMul: 0.35 + art.lipWidth * 0.65,
    round: art.lipRound, teeth: art.teethShow, tongue: art.tongueShow ?? 0,
    closed: viseme === "REST" || viseme === "MBP",
  };
}
export interface MouthSetDef { name: string; visemes: string[]; art: Record<string, MouthArt> }
export const MOUTH_SETS: MouthSetDef[] = [
  { name: "vis9", visemes: VISEME_9.visemes, art: VISEME_9.art },
  { name: "vis15", visemes: VISEME_15.visemes, art: VISEME_15.art },
];
export function listMouthSets(): MouthSetDef[] { return MOUTH_SETS; }
