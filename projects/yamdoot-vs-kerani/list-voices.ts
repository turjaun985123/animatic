#!/usr/bin/env tsx
/**
 * List ElevenLabs voices on the account (id, name, labels) so Bangla-capable
 * voices can be picked for voices.json. Reads ELEVENLABS_API_KEY from the
 * environment or ./ .env (gitignored) via loadProjectEnv. Never prints the key.
 * Usage: npx tsx projects/yamdoot-vs-kerani/list-voices.ts
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectEnv } from "./voice.js";

const here = dirname(fileURLToPath(import.meta.url));
interface ElVoice { voice_id: string; name: string; category?: string; labels?: Record<string, string>; description?: string }

async function main(): Promise<void> {
  await loadProjectEnv(here);
  const key = process.env["ELEVENLABS_API_KEY"];
  if (!key) {
    console.error("ELEVENLABS_API_KEY is not set (env or projects/yamdoot-vs-kerani/.env).");
    console.error("Create a key at https://elevenlabs.io/app/settings/developers and add:");
    console.error("  ELEVENLABS_API_KEY=<your key>   to projects/yamdoot-vs-kerani/.env (gitignored, never commit it)");
    process.exit(2);
  }
  const res = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } });
  if (!res.ok) throw new Error(`ElevenLabs /v1/voices failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { voices: ElVoice[] };
  console.log(`Found ${data.voices.length} voices. Pick Bangla/multilingual male voices and put their IDs in voices.json (or ELEVENLABS_VOICE_* env):`);
  for (const v of data.voices) {
    const labels = v.labels ? Object.entries(v.labels).map(([k, val]) => `${k}=${val}`).join(", ") : "";
    console.log(`- ${v.voice_id}  ${v.name}${v.category ? ` [${v.category}]` : ""}${labels ? ` (${labels})` : ""}`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
