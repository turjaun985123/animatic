# Animatic

An agentic 2D animation engine where **everything is code**. No GUI, no manual
timeline editing: an LLM agent (or you, via the library API) goes from a text
brief to a finished, lip-synced, fully animated MP4 using only schema-validated
tool calls. The two default cores are the **Movement Core** (locomotion,
gestures, idle life, steering, camera, state machines) and the **Lip-Sync Core**
(audio DSP → phonemes → visemes → mouth/blend tracks, with or without a
transcript, and with optional ElevenLabs/cloud TTS adapters).

`renderFrame(scene, t)` is a pure function — same scene + same seed ⇒
byte-identical frames (hash-verified in tests). Everything runs **locally**: no
containers and no required cloud/AI services (ElevenLabs is opt-in and uses
a key only when you configure it). The only external binary is `ffmpeg`.
Encoding uses a **hardware GPU encoder by default** (VAAPI / NVENC /
VideoToolbox is auto-probed with a 1-frame test encode; software libx264 is
the fallback). Rasterization is skia-canvas (CPU).

## 5-minute quickstart

```bash
# prerequisites: Node 20.19+ / 22.12+ / 24+ (24 recommended), pnpm (corepack enable), ffmpeg
corepack enable
pnpm install

# typecheck + lint + full test suite (299 tests, 35 files: unit, property, determinism, E2E tool flow)
pnpm typecheck
pnpm lint
pnpm test
# optional: whole-workspace coverage with thresholds (see vitest.config.ts)
pnpm test:coverage

# render clip 1 of the acceptance suite (10s stickman: walk in, wave, lip-synced line, walk out)
npx tsx examples/run-e2e.ts 1
# v3 acceptance clips (autorig, motion-nl, batch, studio replay, farm) and v2 acceptance clips
pnpm examples:v3
pnpm examples:v2
# Part-Kit Character Studio + 2.5D depth API example
npx tsx examples/run-partkit.ts

# browser Studio UI (React + Vite, apps/studio-web)
pnpm web:dev
pnpm web:build

# list every capability the agent has (94 tools, actions, characters, viseme sets)
npx tsx packages/agent/src/cli.ts tools

# QA a scene file (exit 1 on errors)
npx tsx packages/agent/src/cli.ts qa path/to/scene.json

# brief -> finished Short (local deterministic planner; --mock replays a recorded run.jsonl)
npx tsx packages/agent/src/cli.ts run brief.md --out out.mp4
```

Outputs land in `examples/out/` (`e2e1-stickman.mp4`, `e2e2-dialogue.mp4`,
`e2e3-short.mp4`, scene JSONs, `run.jsonl` logs, contact sheets); v3 clips land
in `examples/out_v3/` and v2 clips in `examples/out_v2/`.

## The yamdoot project

`projects/yamdoot-vs-kerani/` is a complete vertical short built on Animatic
(“যমদূত বনাম সরকারি কেরানি”, ~60s, 1080×1920). Voices can come from ElevenLabs
(`eleven_v3` default model, Bangla) — set `ELEVENLABS_API_KEY` and voice IDs in
`voices.json`, then run `npx tsx projects/yamdoot-vs-kerani/build.ts --final`.
Without a key it renders with the built-in local Bangla formant synth.

## Default Bangladesh scene

The template registry opens with `bangladesh-starter` (“A Morning in Dhaka”):
a layered riverfront, Bengali title and dialogue, caption-safe framing, and a
three-character cast. Built-in presets include Haripada Babu, Ayesha, Rafi,
and Nusrat. Use them from code with `buildBangladeshiCharacter("ayesha")`,
or through the agent tool with `add_character` and `preset: "ayesha"`.
`getDefaultTemplate()` returns the starter template; `fillTemplate` accepts
its ID and sample data for a ready-to-edit scene. There are 13 templates in
total (12 spec templates plus `bangladesh-starter`).

## As an MCP server (for LLM agents)

```bash
npx tsx packages/agent/src/mcp.ts /path/to/workdir
```

`createFullExecutor` / `registerAllTools` is the single source of truth for the
94-tool surface across the CLI, HTTP API, MCP server, planner and generated
schema docs. It exposes every tool (`create_project`, `add_character`,
`add_dialogue`, `add_action`, `describe_frame`, `lint_scene`, `render_final`,
`plan_motion`, `fill_template`, `batch_run`, `render_farm`, …) over stdio with
the same zod schemas. Start with `list_capabilities`, verify work with
`describe_frame` / `describe_timeline` (text-native perception — no vision
required), and fix issues from `lint_scene` suggested patches. Generated tool
reference: [docs/CAPABILITIES.md](docs/CAPABILITIES.md) and
[docs/SCHEMA.md](docs/SCHEMA.md).

## Layout

```
packages/core       math, time, easing/springs, tracks, timeline, scene JSON + zod, RFC 6902 patch, pure evaluator, 2.5D multiplane projection
packages/rig        bones, FK/2-bone IK/FABRIK, spring bones, poses, procedural characters
packages/motion     Movement Core: locomotion (no foot slide), gestures, idle, principles, state machine, steering, camera, transitions; scene angles, depth movement, head turns
packages/lipsync    Lip-Sync Core: WAV/DSP, G2P (12 language packs), 3 aligners + artifact contract, visemes, coarticulation, QA/auto-tune, TTS adapters
packages/render     skia-canvas + SVG backends, v3 look/light, craft polish, Part-Kit character renderer, ffmpeg streaming pipeline (GPU encode by default), parallel ranges, previews, postfx
packages/character  Studio Character v2 looks + Part-Kit Character Studio (part builder, 12 templates, part schemas)
packages/craft      deterministic procedural textures, line polish (weight/taper/roughness/ink), overlap resampling
packages/audio      procedural music, SFX/foley, loudness (BS.1770), captions (SRT/VTT/ASS)
packages/physics    deterministic rigid bodies + verlet ragdoll
packages/assets     built-in characters, mouth art, props, backgrounds, style packs, importers
packages/agent      tool API + unified executor, MCP server, CLI, planner loop, QA critic, skill registry, v3 pipeline tools, Part-Kit/2.5D studio tools
packages/autorig    raster/flat-SVG auto-rigging, Rig Doctor (RD001–RD013), character sheets, DNA
packages/motion-nl  natural-language motion: 158-verb registry, parser, timing-graph compiler, retrieval
packages/acting     face v3 (25 AUs, 16 emotions, VAD blends), blink model, hand grips, acting critic + repair
packages/studio     transaction-log editing server, panels API, offline single-file preview UI
packages/templates  13 templates (incl. bangladesh-starter), 2.5D scene studio, 4 presets, typed slots, captions, duration auto-fit, golden hashes
packages/brand      brand kit lint (BR001–BR006) + series registry
packages/collab     canonical serialization, semantic merge, comments, approval gates
packages/publish    9 publish profiles, metadata, thumbnail picker, dry-run uploads, A/B variants
packages/batch      journaled resumable batch runner + independent manifest verifier
packages/localize   unattended localization (translate/TTS/realign/reflow/loudness/QA)
packages/farm       GOP-aligned range cache, retries/quarantine, hash-identical stream-copy stitch
packages/eval       100-brief eval harness + report comparison
packages/bench      micro benchmarks + baseline compare
apps/studio-web     standalone browser Studio UI (React 19 + Vite + Tailwind v4 single-file build)
examples/           E2E acceptance clips (run-e2e.ts, run-e2e-v2.ts, run-e2e-v3.ts) + Part-Kit/2.5D example (run-partkit.ts)
projects/           yamdoot-vs-kerani example Short
tools/              schema/capabilities doc generator + Part-Kit showcase renderer
tests/              unit/property/determinism/golden/agent/E2E tests
docs/               ARCHITECTURE, AGENT_GUIDE, SCHEMA (generated), CAPABILITIES (generated), V4_REPORT, PARTKIT_AND_2_5D, V3_REPORT, CHANGELOG, limitations
```

Docs: [ARCHITECTURE](docs/ARCHITECTURE.md) · [AGENT_GUIDE](docs/AGENT_GUIDE.md) ·
[SCHEMA](docs/SCHEMA.md) · [CAPABILITIES](docs/CAPABILITIES.md) ·
[V4_REPORT](docs/V4_REPORT.md) · [PARTKIT_AND_2_5D](docs/PARTKIT_AND_2_5D.md) ·
[V3_REPORT](docs/V3_REPORT.md) · [CHANGELOG](docs/CHANGELOG.md) ·
[KNOWN_LIMITATIONS_V3](docs/KNOWN_LIMITATIONS_V3.md) · [DECISIONS](docs/DECISIONS.md) ·
[FINAL_REPORT_V2](FINAL_REPORT_V2.md)

## GPU rendering

`renderVideo` probes for a working hardware encoder (1-frame test encode,
cached) and uses it by default: VAAPI on Linux (`/dev/dri/renderD128`),
NVENC where CUDA exists, VideoToolbox on macOS. Force software with
`{ gpu: false }`, `ANIMATIC_GPU=0`, or `ANIMATIC_ENCODER=libx264`.
Parallel range rendering (child processes) uses the same encoder per segment.
Note honestly: **frame rasterization is skia-canvas (CPU)**; the GPU accelerates
the H.264 encode. Identical pixels either way — determinism is by frame hash.

## Browser Studio UI

`apps/studio-web` is a self-contained React 19 + Vite + Tailwind v4 browser UI
for Animatic: Studio canvas/timeline, 94-tool console, Motion NL planner, a
Main Repo Build tab (embedded repo ZIP/patch/MP4/PNG downloads, interactive
Part-Kit & 2.5D angle lab, rendered showcase gallery), repo docs and
clone/export helpers. It embeds a lightweight browser-side evaluator and
Canvas 2D renderer (deterministic PRNG, templates, lip-sync, motion parser,
Part-Kit hand/head/foot/yaw preview) so the UI runs without a server; the Node
`@animatic/*` packages remain the source of truth for final renders, CLI, REST
API and MCP. `apps/studio-web/src/generated/repoBundleBase64.ts` is generated
from the repo + showcase outputs by `tools/build-studio-bundle.ts`.

```bash
pnpm install
pnpm web:bundle    # refresh embedded Main Repo zip/gallery bundle
pnpm web:dev       # local dev server (runs web:bundle first)
pnpm web:build     # single-file production build in apps/studio-web/dist/
pnpm web:preview   # preview the built app
```

## License

MIT — see [LICENSE](LICENSE).
