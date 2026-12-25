import { discreteTrack, scalarTrack, type Track } from "@animatic/core";
import type { Pose } from "./rig.js";
export type { Pose };
/** Named part slots driven by discrete channels (mouth/eyes/hands/brows swap via tracks). */
export const PART_SLOTS = ["mouth", "eye_L", "eye_R", "brow_L", "brow_R", "hand_L", "hand_R", "outfit"] as const;
export type PartSlot = (typeof PART_SLOTS)[number];
export interface PartAssignment { slot: PartSlot; part: string; from: number; to?: number }
export function slotTrackKeys(slot: PartSlot, assignments: PartAssignment[], fallback = "rest"): Array<{ t: number; v: string }> {
  void slot;
  const own = assignments.filter((a) => a.slot === slot);
  const keys = own.map((a) => ({ t: a.from, v: a.part }));
  // an assignment with `to` reverts to fallback unless another one starts there
  for (const a of own) if (a.to !== undefined && !own.some((o) => o.from === a.to)) keys.push({ t: a.to, v: fallback });
  return keys.sort((x, y) => x.t - y.t);
}
/** Build discrete swap tracks for the given part assignments of one character. */
export function partSwapTracks(characterId: string, assignments: PartAssignment[]): Track[] {
  const slots = new Set(assignments.map((a) => a.slot));
  const tracks: Track[] = [];
  for (const slot of slots) {
    const keys = slotTrackKeys(slot, assignments);
    if (keys.length) tracks.push(discreteTrack(`${characterId}.${slot}`, keys) as unknown as Track);
  }
  return tracks;
}
/** Scalar channel track (blink/jaw/brow…) keys builder used by idle + lipsync layers. */
export function scalarChannelTrack(characterId: string, channel: string, keys: Array<{ t: number; v: number }>): Track {
  return scalarTrack(`${characterId}.${channel}`, keys) as unknown as Track;
}
export function mergeSlotChannels<T extends Record<string, unknown>>(base: T, over: Partial<T>): T { return { ...base, ...over }; }
