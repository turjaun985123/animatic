#!/usr/bin/env tsx
/**
 * Generates the 300-brief hard eval suite (eval/briefs-v4-hard/*.json),
 * deterministic from seeded category templates, frozen with a SHA-256
 * manifest (same format as eval/briefs-v3-frozen/manifest.json).
 *
 * Hard = multi-character staging, emotional/bilabial-heavy dialogue, camera
 * moves, 2.5D depth walks, Bangla lip-sync, subtext tells, night lighting —
 * the axes the saturated 100-brief v3 suite (100/100, mean 99.18) does not
 * discriminate. Briefs are planner input text; rendering/eval execution is
 * P11 (see docs/V4_REPORT.md). Run: npx tsx tools/gen-hard-briefs.ts
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Mulberry32 } from "@animatic/core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "eval", "briefs-v4-hard");
const NAMES = ["Mia", "Leo", "Asha", "Rafi", "Nina", "Omar", "Tara", "Kabir", "Lila", "Arif", "Sadia", "Tanvir"];
const EMOTIONS = ["proud", "mischievous", "serious", "calm", "embarrassed", "confused", "fear", "disgust"];
const BILABILAL_LINES = [
  "Please bring the purple paper package by noon.",
  "My baby brother bought bright blue balloons.",
  "Peter Piper picked a peck of pickled peppers.",
  "A big black bear promised better butter.",
  "Please bubble-wrap my precious porcelain map.",
];
const BN_LINES = [
  "আমি ভাত খাই আর পানি খাই, তুমি চা খাবে?",
  "আমরা সবাই মিলে ঢাকার নদী দেখতে যাব।",
  "সে খুব ভালো ছবি আঁকে, তুমি দেখেছ?",
  "বাংলা আমাদের মাতৃভাষা, আমরা গর্বিত।",
];
const pick2 = (rand: Mulberry32): [string, string] => {
  const a = NAMES[Math.floor(rand.next() * NAMES.length)]!;
  let b = NAMES[Math.floor(rand.next() * NAMES.length)]!;
  if (b === a) b = NAMES[(NAMES.indexOf(a) + 1) % NAMES.length]!;
  return [a, b];
};

interface CategorySpec {
  build: (rand: Mulberry32, a: string, b: string) => string;
  aspect?: string;
}
const CATEGORIES: Record<string, CategorySpec> = {
  "dialogue-duel": {
    aspect: "16:9",
    build: (rand, a, b) => {
      const e1 = EMOTIONS[Math.floor(rand.next() * EMOTIONS.length)]!;
      const e2 = EMOTIONS[Math.floor(rand.next() * EMOTIONS.length)]!;
      const l1 = BILABILAL_LINES[Math.floor(rand.next() * BILABILAL_LINES.length)]!;
      const l2 = BILABILAL_LINES[Math.floor(rand.next() * BILABILAL_LINES.length)]!;
      return [
        `${a} and ${b} face each other center frame.`,
        `${a} says (${e1}): "${l1}"`,
        `${b} replies (${e2}): "${l2}"`,
        `${a} steps closer, gestures firmly, then turns away.`,
        "Slow push-in during the exchange, hold two-shot at the end.",
      ].join("\n");
    },
  },
  "depth-walk-2.5d": {
    aspect: "16:9",
    build: (_rand, a, b) => [
      `2.5D multiplane riverfront scene. ${a} walks from the far background toward camera, growing larger.`,
      `${b} waits in the foreground, turns head to follow ${a}.`,
      `${a} says: "From far away it all looked so small!"`,
      "Camera angle shifts from eye-level to three-quarter as they meet.",
    ].join("\n"),
  },
  "vertical-hook": {
    aspect: "9:16",
    build: (_rand, a, b) => [
      `Vertical 9:16 Short. ${a} bursts in from the left in the first second.`,
      `${a} says: "Wait — look at this!"`,
      `${b} rushes in from the right, both stare at a glowing prop on the ground.`,
      "Fast push-in, freeze-frame style held reactions for the last beat.",
    ].join("\n"),
  },
  "bangla-dialogue": {
    aspect: "16:9",
    build: (rand, a, b) => {
      const l1 = BN_LINES[Math.floor(rand.next() * BN_LINES.length)]!;
      const l2 = BN_LINES[Math.floor(rand.next() * BN_LINES.length)]!;
      return [
        `${a} আর ${b} বাজারে দাঁড়িয়ে।`,
        `${a} বলে: "${l1}"`,
        `${b} উত্তর দেয়: "${l2}"`,
        "দুজনেই হাসে, ক্যামেরা ধীরে ধীরে কাছে আসে।",
      ].join("\n");
    },
  },
  "crowd-staging": {
    aspect: "16:9",
    build: (rand, a, b) => {
      const c = NAMES[Math.floor(rand.next() * NAMES.length)]!;
      const d = NAMES[Math.floor(rand.next() * NAMES.length)]!;
      return [
        `${a}, ${b}, ${c} and ${d} enter from both sides and form a loose semicircle.`,
        `${a} points at ${c} and says: "You were hiding behind the banner!"`,
        `${c} shrugs, ${b} and ${d} react with surprise.`,
        "Eyelines track the speaker; wide shot easing into a medium shot.",
      ].join("\n");
    },
  },
  "product-spot": {
    aspect: "9:16",
    build: (_rand, a) => [
      `${a} places a glowing lamp on a table, steps back.`,
      `${a} says: "One lamp. Every room in Dhaka lights up."`,
      "Light blooms warmly across the frame; gentle camera dolly-in.",
      "Caption text appears: BRIGHTER NIGHTS.",
    ].join("\n"),
  },
  "chase-locomotion": {
    aspect: "16:9",
    build: (_rand, a, b) => [
      `${a} runs left to right across a street set, ${b} chases two paces behind.`,
      `${a} jumps over a crate, ${b} sneaks around it.`,
      `${a} stops, turns, waves mockingly.`,
      "Camera pans to follow both runners; keep both in frame.",
    ].join("\n"),
  },
  "explainer-reveal": {
    aspect: "16:9",
    build: (_rand, a, b) => [
      `${a} stands by an empty board. ${b} watches from the right.`,
      `${a} says: "First, everything runs on code." A chart prop appears.`,
      `${a} points at the chart: "Then the frames draw themselves!"`,
      `${b} nods, impressed. Camera pushes in on the final reveal.`,
    ].join("\n"),
  },
  "comedy-subtext": {
    aspect: "16:9",
    build: (_rand, a, b) => [
      `${a} smiles sweetly but crosses two fingers behind the back.`,
      `${a} says: "I absolutely love waiting in this queue."`,
      `${b} raises an eyebrow, suspicious.`,
      `${a} coughs nervously; ${b} folds arms, deadpan.`,
    ].join("\n"),
  },
  "night-look": {
    aspect: "9:16",
    build: (_rand, a, b) => [
      `Night street set, dark blue grade, one warm point light. ${a} stands in the light pool.`,
      `${b} steps out of the shadow holding an umbrella.`,
      `${a} says: "You came... in all this rain?"`,
      "Vignette lens, soft bloom on the lamp, slow push-in to two-shot.",
    ].join("\n"),
  },
};

async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const rand = new Mulberry32(4026);
  const entries: Array<{ file: string; sha256: string; category: string }> = [];
  let idx = 0;
  for (const [category, spec] of Object.entries(CATEGORIES)) {
    for (let variant = 0; variant < 30; variant++) {
      idx++;
      const id = `hard-${String(idx).padStart(3, "0")}`;
      const [a, b] = pick2(rand);
      const body = spec.build(rand, a, b);
      const text = JSON.stringify({ id, category, brief: body, ...(spec.aspect ? { aspect: spec.aspect } : {}) }, null, 2) + "\n";
      await writeFile(join(outDir, `${id}.json`), text);
      entries.push({ file: `${id}.json`, sha256: createHash("sha256").update(text).digest("hex"), category });
    }
  }
  const manifest = { version: 4, frozen: "2026-12-v4-p4-diagnostics", count: idx, entries };
  await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const byCat = Object.entries(CATEGORIES).map(([c]) => `${c}=${entries.filter((e) => e.category === c).length}`).join(", ");
  console.log(`wrote ${idx} hard briefs to ${outDir} (${byCat})`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
