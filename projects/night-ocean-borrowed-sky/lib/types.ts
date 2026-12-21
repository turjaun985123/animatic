// Shared data types for the film project.
export interface SfxCue { kind: string; at?: number; gainDb?: number; freq?: number; surface?: string; seed?: string }
export interface SoundSpec { ambience?: string[]; musicGainDb?: number; silence?: [number, number]; sfx?: SfxCue[] }
export interface DialogueLine {
  id: string; who: "mira" | "elias"; at?: number; text: string; emotion?: string; voiceOver?: boolean;
}
export interface ShotDef {
  id: string; title: string; start: number; duration: number;
  env: string; camera: string; cameraSpec: { from: number[]; to: number[] };
  action: string; sound?: SoundSpec; dialogue?: DialogueLine[]; music?: string; bpm?: number;
}
export interface SceneDef {
  id: string; title: string; start: number; duration: number; purpose: string;
  music?: string; bpm?: number; shots: ShotDef[];
}
export interface Film {
  title: string; logline: string;
  format: { width: number; height: number; fps: number; duration: number; aspect: string };
  voices: Record<string, { voice: string; speed: number; pitch: number }>;
  characters: Record<string, { name: string; role: string }>;
  scenes: SceneDef[];
}
export interface ShotCtx {
  film: Film;
  sceneDef: SceneDef;
  shot: ShotDef;
  b: any;
  tracks: any[];
  W: number;
  H: number;
  f: number;
  dur: number;
  t: (fraction: number) => number;
}
export type ShotBuilder = (ctx: ShotCtx) => void | Promise<void>;
