#!/usr/bin/env tsx
/**
 * Generates the 100-brief eval suite (eval/briefs/*.json) deterministically
 * from category templates. Run: npx tsx tools/gen-eval-briefs.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Mulberry32 } from "@animatic/core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "eval", "briefs");
const NAMES = ["Mia", "Leo", "Asha", "Rafi", "Nina", "Omar", "Tara", "Kabir", "Lila", "Arif"];
const GREETINGS = ["Hello there, welcome in!", "Hi everyone, great to see you!", "Hey, you made it!", "Good morning, what a day!", "Hello hello, come on in!"];
const TOPICS: Array<[string, string[]]> = [
  ["greeting", GREETINGS],
  ["dialogue", ["Did you see that? Tell me everything.", "Wait, really? Show me again!", "I cannot believe that worked.", "That is exactly what I meant."]],
  ["chase", ["Catch me if you can!", "Too slow, too slow!", "Almost had you that time!", "Look behind you!"]],
  ["explainer", ["First, everything runs on code.", "Here is how the frames are made.", "Let me point at the important part.", "And that is how it works."]],
  ["comedy", ["I practiced that all week!", "That was not supposed to happen.", "Oops. Blame the banana peel.", "Worth every rehearsal."]],
  ["product", ["Introducing the brightest lamp ever.", "It shines longer and costs less.", "Try it today, you will love it.", "Order now and save big."]],
  ["music", ["Feel the beat, move your feet!", "One more time, louder now!", "Dance like nobody is watching.", "Keep the rhythm going strong."]],
  ["kids", ["Once upon a time there was a tiny star.", "The little moon wanted to play.", "They danced until bedtime.", "And they lived happily ever after."]],
  ["bangla", ["আমি ভালো আছি, তুমি কেমন আছো?", "আমরা সবাই মজা করি।", "সে খুব ভালো গান গায়।", "কাল সকালে দেখা হবে।"]],
  ["multi", ["Everyone look over there!", "Wave of surprise, coming through!", "All together now, one two three!", "Happy birthday to you all!"]],
];
async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const rand = new Mulberry32(2026);
  let idx = 0;
  const write = async (category: string, brief: string, aspect?: string) => {
    idx++;
    const id = `brief-${String(idx).padStart(3, "0")}`;
    await writeFile(join(outDir, `${id}.json`), JSON.stringify({ id, category, brief, ...(aspect ? { aspect } : {}) }, null, 2) + "\n");
  };
  for (const [category, lines] of TOPICS) {
    for (let variant = 0; variant < 10; variant++) {
      const a = NAMES[Math.floor(rand.next() * NAMES.length)]!;
      const b = NAMES[Math.floor(rand.next() * NAMES.length)]!;
      const l1 = lines[Math.floor(rand.next() * lines.length)]!;
      const l2 = lines[Math.floor(rand.next() * lines.length)]!;
      const vertical = category === "music" || variant % 3 === 0;
      const brief = [
        `${a} walks in.`,
        `${a} says: "${l1}"`,
        `${b} says: "${l2}"`,
        `${a} waves.`,
        vertical ? "A 9:16 vertical Short." : "A friendly 16:9 scene.",
      ].join("\n");
      await write(category, brief, vertical ? "9:16" : "16:9");
    }
  }
  console.log(`wrote ${idx} briefs to ${outDir}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
