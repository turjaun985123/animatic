import type { CharacterDef } from "@animatic/core";
import type { Rig } from "@animatic/rig";
import type { MotionOutput, GenOptions } from "@animatic/motion";
import type { VisemeSetDef } from "@animatic/lipsync";

export interface SkillManifest { name: string; description: string; kind: "action" | "character" | "visemeSet"; version?: string }
export type ActionSkillFn = (charId: string, rig: Rig, opts: GenOptions & Record<string, unknown>) => MotionOutput;
export type CharacterSkillFn = (opts: Record<string, unknown>) => CharacterDef;
interface SkillEntry { manifest: SkillManifest; action?: ActionSkillFn; character?: CharacterSkillFn; visemeSet?: VisemeSetDef }
const registry = new Map<string, SkillEntry>();
export function registerSkill(manifest: SkillManifest, impl: { action?: ActionSkillFn; character?: CharacterSkillFn; visemeSet?: VisemeSetDef }): void {
  if (!impl.action && !impl.character && !impl.visemeSet) throw new Error(`Skill "${manifest.name}" provides no implementation (action/character/visemeSet required)`);
  if (manifest.kind === "action" && !impl.action) throw new Error(`Action skill "${manifest.name}" must provide an action generator`);
  if (manifest.kind === "character" && !impl.character) throw new Error(`Character skill "${manifest.name}" must provide a character builder`);
  if (manifest.kind === "visemeSet" && !impl.visemeSet) throw new Error(`VisemeSet skill "${manifest.name}" must provide a visemeSet definition`);
  registry.set(manifest.name, { manifest, ...impl });
}
export function unregisterSkill(name: string): boolean { return registry.delete(name); }
export function clearSkills(): void { registry.clear(); }
export function listSkills(): SkillManifest[] { return [...registry.values()].map((e) => e.manifest); }
export function getActionSkill(name: string): ActionSkillFn | undefined {
  const e = registry.get(name);
  return e?.manifest.kind === "action" ? e.action : undefined;
}
export function getCharacterSkill(kind: string): CharacterSkillFn | undefined {
  const e = registry.get(kind);
  return e?.manifest.kind === "character" ? e.character : undefined;
}
export function getVisemeSetSkill(name: string): VisemeSetDef | undefined {
  const e = registry.get(name);
  return e?.manifest.kind === "visemeSet" ? e.visemeSet : undefined;
}
export function listSkillNames(): string[] { return [...registry.keys()]; }
