# Animatic — Architecture

Animatic is an agentic 2D animation engine: everything is code, every edit is a
JSON-schema-validated tool call, and `renderFrame(scene, t)` is a pure function
of `(scene, t)`. Time is an input, never a side effect.

## Packages

| Package | Responsibility |
|---|---|
| `core` | math (Vec2/Mat3/Transform/Color/Rect), seeded PRNG, simplex noise, easing + analytic springs, time model, tracks/keyframes, timeline/clips/markers, scene graph + scene JSON + zod schemas + migrations, RFC 6902 patch, typed builder DSL, pure `FrameState` evaluator |
| `rig` | skeletal rigs, FK, 2-bone IK, FABRIK, look-at/aim, angle limits, spring bones (deterministic from t=0), pose library/blending, part slots, procedural characters (stickman/blob/humanoid) |
| `motion` | Movement Core: locomotion (no foot slide), gestures/actions, idle life, animation-principles post-processors, motion state machine, steering/navigation, prop physics-lite, camera direction, transitions, retargeting by named bone roles |
| `lipsync` | Lip-Sync Core: WAV I/O + ffmpeg fallback, hand-written DSP (FFT, mel/MFCC-lite, YIN pitch, VAD), G2P (English rules + dictionary + Bangla fallback), three aligners behind `PhonemeAligner`, 9/15 viseme sets, coarticulation polish, speech-performance layer, multi-speaker, TTS adapters, formant synth, lip-sync QA + auto-tune |
| `render` | skia-canvas backend, SVG backend, streaming ffmpeg pipeline (raw RGBA → stdin, audio mux), Shorts/YouTube presets, parallel range rendering, contact sheets / previews |
| `agent` | tool API (zod in/out, structured errors with fix hints), MCP server, CLI, planner loop with `LLMClient`, text-native perception (`describe_frame/timeline`), QA critic with suggested patches, skill registry, replayable `run.jsonl` logs |
| `assets` | built-in characters, mouth art sets, props, backgrounds |

## Data flow

```mermaid
flowchart LR
  Brief["Text brief / tool calls"] --> Planner["agent/planner.ts<br/>LLMClient + local planner"]
  Planner --> Tools["agent/tools.ts<br/>zod-validated tool API"]
  Tools --> Scene["Scene JSON (core/schemas)<br/>+ RFC6902 patches"]
  Scene --> Eval["core FrameState evaluator<br/>renderFrame(scene, t) pure"]
  Motion["motion generators<br/>→ tracks"] --> Scene
  Lip["lipsync pipeline<br/>audio → phonemes → visemes → mouth tracks"] --> Scene
  Eval --> Canvas["render/canvas.ts (skia)"]
  Eval --> SVG["render/svg.ts"]
  Canvas --> FF["render/ffmpeg.ts<br/>stdin RGBA → libx264 + AAC mux"]
  SVG --> FF
  Tools --> QA["agent/qa.ts critic<br/>lint_scene with patches"]
  QA -. patches .-> Tools
  Eval --> Desc["describe_frame / describe_timeline (text)"]
  Desc --> Planner
```

```mermaid
flowchart LR
  WAV["WAV / mp3 (ffmpeg fallback)"] --> DSP["dsp.ts FFT·RMS·mel·YIN·VAD"]
  DSP --> A1["TranscriptAligner<br/>G2P + duration model + DTW"]
  DSP --> A2["AcousticAligner<br/>features → mouth class"]
  Ext["Rhubarb / Whisper / MFA / TTS events"] --> A3["ExternalAligner"]
  A1 --> PH["Phoneme timeline"]
  A2 --> PH
  A3 --> PH
  PH --> VIS["viseme tables (9 / 15)"]
  VIS --> CO["coarticulation<br/>anticipation·min-hold·merge·bilabial"]
  CO --> MT["discrete mouth track"]
  CO --> BT["blend tracks: jaw/width/round/teeth"]
  CO --> PERF["performance: nod/brow/breath/gaze"]
```

## Core invariants

1. **Determinism.** Seeded PRNG everywhere randomness is needed; no `Math.random`,
   no wall-clock in the core. Spring bones are simulated from `t = 0` with
   fixed substeps and cached checkpoints, so random access by time is exact.
2. **Purity.** `renderFrame(scene, t) -> FrameState` mutates nothing. The same
   scene + seed yields byte-identical frames (verified by frame hashing tests).
3. **Headless.** No display needed; skia-canvas is a CPU rasterizer. The only
   external binary is `ffmpeg`.
4. **Text-native.** An agent without vision verifies work through
   `describe_frame(t)` / `describe_timeline()` JSON + ASCII, plus optional PNGs.
5. **No required AI services.** Lip-sync works from a plain WAV; TTS/aligners
   are adapters behind interfaces.

## Scene model (summary)

A scene is a versioned JSON document (`core/schemas.ts`): output settings
(width/height/fps/aspect), a node tree (group/sprite/shape/text/character/
camera/overlay), tracks bound to node channels (`<node>.<channel>` evaluated
at time `t`), a timeline (clips, markers/labels addressable as `at("label")`),
dialogue entries (character, text and/or audio path, emotion, offset), and
audio tracks. The typed builder DSL in `core/builder.ts` compiles to the same
JSON, and the agent edits scenes with RFC 6902 patches.

See `docs/SCHEMA.md` (generated from the zod schemas) and `docs/DECISIONS.md`.
