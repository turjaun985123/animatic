# Animatic

An agentic 2D animation engine where **everything is code**. No GUI, no manual
timeline editing: an LLM agent (or you, via the library API) goes from a text
brief to a finished, lip-synced, fully animated MP4 using only schema-validated
tool calls. The two default cores are the **Movement Core** (locomotion,
gestures, idle life, steering, camera, state machines) and the **Lip-Sync Core**
(audio DSP → phonemes → visemes → mouth/blend tracks, with or without a
transcript, and with optional ElevenLabs/cloud TTS adapters).

`renderFrame(scene, t)` is a pure function — same scene + same seed ⇒
byte-identical frames (hash-verified in tests). Headless-first: the only
external binary is `ffmpeg`. Encoding uses a **hardware GPU encoder by default**
(VAAPI / NVENC / VideoToolbox is auto-probed with a 1-frame test encode;
software libx264 is the fallback). Rasterization is skia-canvas (CPU).

## 5-minute quickstart

```bash
# prerequisites: Node 20+, pnpm (corepack enable), ffmpeg
corepack enable
pnpm install

# typecheck + full test suite (73+ tests: unit, property, determinism, E2E tool flow)
pnpm typecheck
pnpm test

# render clip 1 of the acceptance suite (10s stickman: walk in, wave, lip-synced line, walk out)
npx tsx examples/run-e2e.ts 1

# list every capability the agent has (tools, actions, characters, viseme sets)
npx tsx packages/agent/src/cli.ts tools

# QA a scene file (exit 1 on errors)
npx tsx packages/agent/src/cli.ts qa path/to/scene.json

# brief -> finished Short (local deterministic planner; --mock replays a recorded run.jsonl)
npx tsx packages/agent/src/cli.ts run brief.md --out out.mp4
```

Outputs land in `examples/out/` (`e2e1-stickman.mp4`, `e2e2-dialogue.mp4`,
`e2e3-short.mp4`, scene JSONs, `run.jsonl` logs, contact sheets).

## The yamdoot project

`projects/yamdoot-vs-kerani/` is a complete vertical short built on Animatic
(“যমদূত বনাম সরকারি কেরানি”, ~60s, 1080×1920). Voices can come from ElevenLabs
(multilingual v2, Bangla) — set `ELEVENLABS_API_KEY` and voice IDs in
`voices.json`, then run `npx tsx projects/yamdoot-vs-kerani/build.ts --final`.
Without a key it renders with the built-in local Bangla formant synth.

## Default Bangladesh scene

The template registry opens with `bangladesh-starter` (“A Morning in Dhaka”):
a layered riverfront, Bengali title and dialogue, caption-safe framing, and a
three-character cast. Built-in presets include Haripada Babu, Ayesha, Rafi,
and Nusrat. Use them from code with `buildBangladeshiCharacter("ayesha")`,
or through the agent tool with `add_character` and `preset: "ayesha"`.
`getDefaultTemplate()` returns the starter template; `fillTemplate` accepts
its ID and sample data for a ready-to-edit scene.

## As an MCP server (for LLM agents)

```bash
npx tsx packages/agent/src/mcp.ts /path/to/workdir
```

Exposes every tool (`create_project`, `add_character`, `add_dialogue`,
`add_action`, `describe_frame`, `lint_scene`, `render_final`, …) over stdio
with the same zod schemas. Start with `list_capabilities`, verify work with
`describe_frame` / `describe_timeline` (text-native perception — no vision
required), and fix issues from `lint_scene` suggested patches.

## Layout

```
packages/core      math, time, easing/springs, tracks, timeline, scene JSON + zod, RFC 6902 patch, pure evaluator
packages/rig       bones, FK/2-bone IK/FABRIK, spring bones, poses, procedural characters
packages/motion    Movement Core: locomotion (no foot slide), gestures, idle, principles, state machine, steering, camera
packages/lipsync   Lip-Sync Core: WAV/DSP, G2P (EN + Bangla fallback), 3 aligners, visemes, coarticulation, QA/auto-tune, TTS adapters (local/HTTP/ElevenLabs)
packages/render    skia-canvas + SVG backends, ffmpeg streaming pipeline (GPU encode by default), parallel ranges, previews
packages/agent     tool API, MCP server, CLI, planner loop, QA critic, skill registry
packages/assets    built-in characters, mouth art, props, backgrounds
examples/          E2E acceptance clips (run-e2e.ts)
projects/          yamdoot-vs-kerani example Short
tests/             unit/property/determinism/golden/agent/E2E tests
docs/              ARCHITECTURE, AGENT_GUIDE, SCHEMA (generated), DECISIONS, FINAL_REPORT
```

Docs: [ARCHITECTURE](docs/ARCHITECTURE.md) · [AGENT_GUIDE](docs/AGENT_GUIDE.md) ·
[SCHEMA](docs/SCHEMA.md) · [DECISIONS](docs/DECISIONS.md) · [FINAL_REPORT](docs/FINAL_REPORT.md)

## GPU rendering

`renderVideo` probes for a working hardware encoder (1-frame test encode,
cached) and uses it by default: VAAPI on Linux (`/dev/dri/renderD128`),
NVENC where CUDA exists, VideoToolbox on macOS. Force software with
`{ gpu: false }`, `ANIMATIC_GPU=0`, or `ANIMATIC_ENCODER=libx264`.
Parallel range rendering (child processes) uses the same encoder per segment.
Note honestly: **frame rasterization is skia-canvas (CPU)**; the GPU accelerates
the H.264 encode. Identical pixels either way — determinism is by frame hash.
