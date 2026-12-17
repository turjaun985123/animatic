/**
 * Hand v3: prop-class grip library on top of the rig hand pose system
 * (five-finger/mitten variants), plus speech-act gesture classification
 * (beat / deictic / iconic / metaphoric / emblem) from text features.
 */
import { handPoseOffsets, countPoseOffsets, type HandPoseName, type HandVariant, type Pose } from "@animatic/rig";

export type PropClass = "cylinder" | "sphere" | "flat" | "handle" | "pinch" | "tray" | "phone" | "tool" | "none";
export interface GripSpec { pose: HandPoseName; amount: number }
export const PROP_GRIPS3: Record<PropClass, GripSpec> = {
  cylinder: { pose: "grip", amount: 0.85 },
  sphere: { pose: "grip", amount: 0.7 },
  flat: { pose: "open", amount: 0.35 },
  handle: { pose: "grip", amount: 1.0 },
  pinch: { pose: "pinch", amount: 0.9 },
  tray: { pose: "open", amount: 0.55 },
  phone: { pose: "grip", amount: 0.8 },
  tool: { pose: "grip", amount: 0.95 },
  none: { pose: "relaxed", amount: 0.5 },
};
export function gripPose3(handBone: string, propClass: PropClass, opts: { variant?: HandVariant; amount?: number } = {}): Pose {
  const spec = PROP_GRIPS3[propClass];
  return handPoseOffsets(handBone, spec.pose, (opts.amount ?? 1) * spec.amount, opts.variant ?? "five");
}
export function countingPose(handBone: string, count: number, opts: { variant?: HandVariant } = {}): Pose {
  return countPoseOffsets(handBone, count, 1, opts.variant ?? "five");
}

export type SpeechAct = "beat" | "deictic" | "iconic" | "metaphoric" | "emblem" | "counting";
const COUNT_RE = /\b(one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|1|2|3|4|5|6|7|8|9|10)\b/i;
export function classifySpeechAct(text: string): SpeechAct {
  const t = text.toLowerCase();
  if (COUNT_RE.test(t) && /\b(count|number|how many|first|second|third|one by one)\b/.test(t)) return "counting";
  if (/\b(this|that|these|those|here|there|look|see|watch)\b/.test(t)) return "deictic";
  if (/\b(big|small|round|tall|long|heavy|fast|slow|shape)\b/.test(t)) return "iconic";
  if (/\b(ok|okay|yes|no|please|thanks|thank you|sorry|stop|come|go away)\b/.test(t)) return "emblem";
  if (/\b(idea|think|because|so|but|actually|finally|then)\b/.test(t)) return "metaphoric";
  return "beat";
}
export interface SpeechActGesture { act: SpeechAct; pose: HandPoseName; amount: number; note: string }
const ACT_POSES: Record<SpeechAct, { pose: HandPoseName; amount: number; note: string }> = {
  beat: { pose: "relaxed", amount: 0.7, note: "rhythmic emphasis flicks on stressed words" },
  deictic: { pose: "point", amount: 1.0, note: "extended index toward referent" },
  iconic: { pose: "open", amount: 0.8, note: "hand shapes the described object/property" },
  metaphoric: { pose: "open", amount: 0.6, note: "abstract ideas presented palm-up" },
  emblem: { pose: "thumbsUp", amount: 0.9, note: "conventional emblem (ok/thanks/stop)" },
  counting: { pose: "point", amount: 1.0, note: "counting pose via countingPose()" },
};
export function speechActGesture(text: string): SpeechActGesture {
  const act = classifySpeechAct(text);
  const spec = ACT_POSES[act];
  return { act, pose: spec.pose, amount: spec.amount, note: spec.note };
}
export function speechActPose(text: string, handBone: string, opts: { variant?: HandVariant; count?: number } = {}): Pose {
  const act = classifySpeechAct(text);
  if (act === "counting") return countingPose(handBone, opts.count ?? 1, { variant: opts.variant });
  const spec = ACT_POSES[act];
  return handPoseOffsets(handBone, spec.pose, spec.amount, opts.variant ?? "five");
}
