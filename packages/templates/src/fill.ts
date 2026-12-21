/**
 * Template registry + fill: slot validation, deterministic builds with
 * auto-fit duration adjustments, and golden frame hashes per template
 * (regenerate with tools/gen-template-goldens when builders change).
 */
import type { SceneDocument } from "@animatic/core";
import { validateSlotData, type TemplateContext, type TemplateData, type TemplateDef } from "./core.js";
import { explainer, productDemo, storyShort, newsBite, quiz, tutorial } from "./builders1.js";
import { comedySkit, lyricVideo, testimonial, countdownList, beforeAfter, announcement } from "./builders2.js";
import { bangladeshStarter } from "./bangladesh.js";

export const DEFAULT_TEMPLATE_ID = "bangladesh-starter";
export const TEMPLATES: TemplateDef[] = [
  bangladeshStarter, explainer, productDemo, storyShort, newsBite, quiz, tutorial,
  comedySkit, lyricVideo, testimonial, countdownList, beforeAfter, announcement,
];
export function getTemplate(id: string): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
export function getDefaultTemplate(): TemplateDef { return bangladeshStarter; }
export class TemplateFillError extends Error {
  readonly code = "TEMPLATE_FILL_INVALID";
  constructor(readonly errors: string[]) {
    super(`Template fill failed: ${errors.join("; ")}`);
    this.name = "TemplateFillError";
  }
}
export interface FillResult { scene: SceneDocument; adjustments: string[]; templateId: string }
export async function fillTemplate(templateId: string, data: TemplateData, ctx: TemplateContext = {}): Promise<FillResult> {
  const template = getTemplate(templateId);
  if (!template) throw new TemplateFillError([`unknown template "${templateId}". Available: ${TEMPLATES.map((t) => t.id).join(", ")}`]);
  const { errors, values } = validateSlotData(template, data);
  if (errors.length) throw new TemplateFillError(errors);
  let built: { scene: SceneDocument; adjustments: string[] };
  try {
    built = await template.build(values, ctx);
  } catch (e) {
    if (e instanceof TemplateFillError) throw e;
    throw new TemplateFillError([e instanceof Error ? e.message : String(e)]);
  }
  return { scene: built.scene, adjustments: built.adjustments, templateId };
}
/** Golden mid-frame hash per template (sample data, no audio dir). Regenerate on builder changes. */
export const GOLDEN_HASHES: Record<string, string> = {
  "bangladesh-starter": "fb4c630c11c1bfc08cba921d071810c966ca720a3bcf983ec21f22ee01c3e45a",
  // explainer regenerated in v4 P5: MBP closure guarantee 110->150ms shifts a bilabial boundary frame (intentional, measured closure gain).
  "explainer": "04b927d25f9312ec2b9cae748a2deaf8ecc405a4c5303a73cfc6084b81d21c43",
  "product-demo": "40e01b1df4c2bf3c5addb02114899f32f46aed22ec27ba164e28a994867f2e20",
  "story-short": "acf7f8d4c28d0346be4389a65178a63cbffdcd28774a469b5867b80df25fd1bf",
  "news-bite": "47275f8b1be5390773cfe9d0600e56b639653d1a7c692e2baf9517665cab0c9c",
  "quiz": "3d83c448da4f133f8ff4777c1adf79dad12adb58a40871320f9500afd2805d93",
  "tutorial": "5a75862ad78deb70280c106466a4e67144359112fe46a4248a2d56959f506675",
  "comedy-skit": "c1bdaf90d5b5bc2b0d4e265e35a68387c10367fabab3592b7cdfc84f4c1b0858",
  "lyric-video": "50a83643871c8ba2021be29a6fcec3b27b814a8ec211aa24742b4e0dcfae2e76",
  "testimonial": "5b834bd27aa061938da9bd209de5851c96e0a7df06c64c34b27a1711efe80334",
  "countdown-list": "0a557d25b2623a35cf08bea01fbf370bc60f7eae1565d363c47c1c50d865868a",
  "before-after": "bee5875ccc3218b77b1269bf2a7aacf81bbba3af78d561737b3fcc2db775bac4",
  "announcement": "3ed69e582a216c1b22edc907d4d5d03d5eb20d3d3d0eec88ac87c13e12944fa8"
};
