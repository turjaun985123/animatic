import { z } from "zod";
import { cloneScene, snapshot, ToolError } from "./actions.js";
import { diffScenes } from "./diff.js";
import { checkContinuity, registerAsset, searchAssets } from "./continuity.js";
import { scoreScene } from "./repair.js";
import { createPreviewServer } from "./serve.js";
import type { ToolExecutor, ToolDef } from "./tools.js";
import type { SceneDocument } from "@animatic/core";

const ISSUE_CATALOG: Record<string, { explains: string; fix: string }> = {
  "foot-slide": { explains: "A planted foot moves horizontally while in contact, breaking the illusion that it grips the ground.", fix: "Re-bake locomotion (distance-phased IK) with add_action walk/run, or move_character. Steady-gait slide must be <1px/s." },
  "offscreen-character": { explains: "A character is mostly outside the frame (not during a deliberate closeup/cutaway, which is info-level).", fix: "Move the node into frame or widen the camera (set_camera zoom < 1)." },
  "character-overlap": { explains: "Two characters' screen boxes overlap substantially for a sustained period.", fix: "Separate with move_character, or accept if it is intentional contact (warning only)." },
  "motion-jitter": { explains: "Velocity discontinuity: a root position jumps between frames (pop).", fix: "Check for overlapping root.x tracks from multiple actions at the same time; blend with anticipation/follow-through." },
  "motion-too-fast": { explains: "Root speed exceeds plausible character motion for the scale.", fix: "Reduce speed/intensity or lengthen the action duration." },
  "limb-lock": { explains: "A limb is held perfectly straight for a sustained period (may look locked/hyperextended).", fix: "Bend the joint slightly via pose offsets, or ignore when standing straight is intended." },
  "dialogue-overlap": { explains: "Two dialogue lines overlap in time.", fix: "Same character: shift the later line. Cross-character: intentional crosstalk is supported (warning)." },
  "av-length-mismatch": { explains: "Scene duration or audio extends beyond the timeline end (audio would be cut).", fix: "Extend /duration (suggestedPatch) or move the line earlier." },
  "mouth-qa": { explains: "Lip-sync quality failed: mouth offset too large, mouth closed during speech, or viseme flicker too high.", fix: "Re-run add_dialogue (re-align), or adjust anticipation/articulation; check run_lipsync_qa details." },
  "text-too-small": { explains: "Caption/text font size below readable threshold.", fix: "Raise fontSize to at least 18 (bigger for Shorts)." },
  "text-safe-area": { explains: "Text breaches the 5% safe-area margin and may be cropped by players/UI.", fix: "Move the text node inside the safe-area guides." },
  "photosensitive-flash": { explains: "Luminance flashes exceed 3 per second (WCAG 2.3.1 photosensitivity risk).", fix: "Soften overlay flashes, limit full-screen luminance swings to <=3 per second." },
  "photosensitive-red-flash": { explains: "Saturated red flashes exceed 2 per second.", fix: "Desaturate or slow red flashing effects." },
  "continuity-costume": { explains: "Same character id appears with inconsistent kind/colors/height across nodes.", fix: "Reuse one character definition per id (asset memory)." },
  "continuity-eyeline": { explains: "Speaker gaze does not point toward the other character during dialogue.", fix: "Add gazeX/gazeY tracks toward the partner." },
  "continuity-screen-direction": { explains: "Character facing flips repeatedly, risking 180°-axis confusion.", fix: "Use turnInPlace at direction changes; keep the camera on one side of the axis." },
  "audio-loudness": { explains: "Dialogue loudness far from the −14 LUFS Shorts target.", fix: "Run normalize_loudness or adjust track gainDb." },
  "audio-clipping": { explains: "Samples at full scale (clipping distortion).", fix: "Reduce gainDb or normalize_loudness (true-peak limiter)." },
  "pacing-dead-air": { explains: "A long stretch with no dialogue or motion.", fix: "Tighten timing or fill with action/music." },
  "pacing-weak-hook": { explains: "First dialogue lands after 2s — Shorts hooks need an immediate line/action.", fix: "Move the first line earlier or open with a strong visual at t=0." },
  "pacing-rushed": { explains: "A dialogue line is implausibly short for its words.", fix: "Lengthen the line or slow delivery." },
  "pacing-tail": { explains: "Long silent tail after the last line.", fix: "End on the button line; shorten duration." },
};
export function explainIssueCode(code: string): { code: string; explains: string; fix: string } {
  const hit = ISSUE_CATALOG[code];
  if (hit) return { code, explains: hit.explains, fix: hit.fix };
  return { code, explains: "Unknown QA code.", fix: "Run lint_scene and read the issue hint field." };
}
function ensureStores(P: ToolExecutor["project"]): Required<Pick<ToolExecutor["project"], "checkpoints" | "branches" | "servers">> {
  P.checkpoints ??= new Map();
  P.branches ??= new Map();
  P.servers ??= [];
  return P as unknown as Required<Pick<ToolExecutor["project"], "checkpoints" | "branches" | "servers">>;
}
function resolveNamed(P: ToolExecutor["project"], name: string | undefined): SceneDocument {
  if (!name || name === "current") return P.scene;
  const stores = ensureStores(P);
  const hit = stores.checkpoints.get(name) ?? stores.branches.get(name);
  if (!hit) throw new ToolError("NOT_FOUND", `No checkpoint/branch named "${name}"`, "Create one with checkpoint or branch_scene first.");
  return hit;
}
export function registerV2ToolsB(executor: ToolExecutor): ToolExecutor {
  const P = executor.project;
  const add = <I, O>(def: ToolDef<I, O>) => executor.addTool(def);
  add({
    name: "checkpoint",
    description: "Save a named scene checkpoint (restore later via merge_scene/diff_scenes or load by name in diffs).",
    inputSchema: z.object({ name: z.string().min(1) }),
    execute: (_p, input) => {
      const stores = ensureStores(P);
      stores.checkpoints.set(input.name, cloneScene(P.scene));
      return { name: input.name, checkpoints: [...stores.checkpoints.keys()] };
    },
  });
  add({
    name: "branch_scene",
    description: "Branch the current scene into a named variant (A/B takes) without changing the working scene.",
    inputSchema: z.object({ name: z.string().min(1) }),
    execute: (_p, input) => {
      const stores = ensureStores(P);
      stores.branches.set(input.name, cloneScene(P.scene));
      return { name: input.name, branches: [...stores.branches.keys()] };
    },
  });
  add({
    name: "merge_scene",
    description: "Merge a branch into the current scene: nodes/tracks present in the branch but missing here are appended (documented subset).",
    inputSchema: z.object({ name: z.string().min(1) }),
    execute: (_p, input) => {
      const stores = ensureStores(P);
      const branch = stores.branches.get(input.name) ?? stores.checkpoints.get(input.name);
      if (!branch) throw new ToolError("NOT_FOUND", `No branch/checkpoint named "${input.name}"`, "Create one with branch_scene/checkpoint first.");
      snapshot(P);
      const existingNodeIds = new Set<string>();
      const collect = (nodes: SceneDocument["nodes"]) => { for (const n of nodes) { existingNodeIds.add(n.id); if (n.type === "group") collect(n.children); } };
      collect(P.scene.nodes);
      let addedNodes = 0;
      const addMissing = (nodes: SceneDocument["nodes"]) => {
        for (const n of nodes) {
          if (!existingNodeIds.has(n.id)) { P.scene.nodes.push(structuredClone(n) as never); addedNodes++; }
          else if (n.type === "group") addMissing(n.children);
        }
      };
      addMissing(branch.nodes);
      const trackKeys = new Set(P.scene.tracks.map((t) => `${t.target}:${t.kind}:${JSON.stringify(t.keys).length}`));
      let addedTracks = 0;
      for (const tr of branch.tracks) {
        const key = `${tr.target}:${tr.kind}:${JSON.stringify(tr.keys).length}`;
        if (!trackKeys.has(key)) { P.scene.tracks.push(structuredClone(tr) as never); addedTracks++; }
      }
      return { merged: input.name, addedNodes, addedTracks };
    },
  });
  add({
    name: "diff_scenes",
    description: "Human/agent-readable diff between two scene states (current, a checkpoint, or a branch).",
    inputSchema: z.object({ from: z.string().optional(), to: z.string().optional() }),
    execute: (_p, input) => {
      const a = resolveNamed(P, input.from);
      const b = resolveNamed(P, input.to);
      const diff = diffScenes(a, b);
      return diff;
    },
  });
  add({
    name: "continuity_check",
    description: "Cross-shot continuity: costume/size consistency per character id, held-prop references, eyeline vs partner, screen-direction flips.",
    inputSchema: z.object({}),
    execute: () => {
      const issues = checkContinuity(P.scene);
      return { issues, count: issues.length };
    },
  });
  add({
    name: "score_scene",
    description: "Composite quality score (0-100) from the full lint suite plus continuity, with breakdown.",
    inputSchema: z.object({}),
    execute: () => {
      const scored = scoreScene(P.scene);
      const continuity = checkContinuity(P.scene);
      const total = Math.max(0, scored.score - continuity.filter((i) => i.severity === "error").length * 10 - continuity.filter((i) => i.severity === "warning").length * 2);
      return { score: total, lint: scored, continuityIssues: continuity };
    },
  });
  add({
    name: "explain_issue",
    description: "Explain a QA issue code in plain language with a concrete fix.",
    inputSchema: z.object({ code: z.string() }),
    execute: (_p, input) => explainIssueCode(input.code),
  });
  add({
    name: "serve_preview",
    description: "Start the live preview server (scrubbable preview + QA panel + tool console) for the current project.",
    inputSchema: z.object({ port: z.number().int().positive().optional() }),
    execute: async (_p, input) => {
      const stores = ensureStores(P);
      const handle = await createPreviewServer({ executor, port: input.port });
      stores.servers.push(handle);
      return { url: handle.url, port: handle.port };
    },
  });
  add({
    name: "search_assets",
    description: "Search the local asset memory (characters/props/backgrounds registered across projects) by name/tag.",
    inputSchema: z.object({ query: z.string(), kind: z.enum(["character", "prop", "background"]).optional() }),
    execute: async (_p, input) => {
      const hits = await searchAssets(P.workDir, input.query, input.kind);
      return { hits: hits.map((h) => ({ kind: h.kind, name: h.name, tags: h.tags })) };
    },
  });
  add({
    name: "register_asset",
    description: "Register a character/prop/background into asset memory for reuse across projects (by character id or inline data).",
    inputSchema: z.object({
      kind: z.enum(["character", "prop", "background"]), name: z.string(),
      tags: z.array(z.string()).default([]), characterId: z.string().optional(), data: z.unknown().optional(),
    }),
    execute: async (_p, input) => {
      let data = input.data;
      if (input.characterId) {
        const findChar = (nodes: SceneDocument["nodes"]): unknown => {
          for (const n of nodes) {
            if (n.type === "character" && n.id === input.characterId) return n.character;
            if (n.type === "group") { const f = findChar(n.children); if (f) return f; }
          }
          return undefined;
        };
        data = findChar(P.scene.nodes);
        if (!data) throw new ToolError("NOT_FOUND", `Character "${input.characterId}" not found`, "Pass characterId of an existing character or inline data.");
      }
      if (data === undefined) throw new ToolError("VALIDATION", "register_asset needs characterId or data", "Pass characterId (existing scene character) or inline data JSON.");
      const lib = await registerAsset(P.workDir, { kind: input.kind, name: input.name, tags: input.tags ?? [], data });
      return { registered: input.name, total: lib.length };
    },
  });
  return executor;
}
export { ISSUE_CATALOG };
