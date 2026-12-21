# Animatic — Architecture

Animatic is an agentic 2D animation engine: everything is code, every edit is a
JSON-schema-validated tool call, and `renderFrame(scene, t)` is a pure function
of `(scene, t)`. Time is an input, never a side effect.

## Packages

| Package | Responsibility |
|---|---|
| `core` | math (Vec2/Mat3/Transform/Color/Rect), seeded PRNG, simplex noise, easing + analytic springs, time model, tracks/keyframes, timeline/clips/markers, scene graph + scene JSON + zod schemas + migrations, RFC 6902 patch, typed builder DSL, pure `FrameState` evaluator, 2.5D multiplane projection helpers (`depth`/`yaw`/`pitch`) |
| `rig` | skeletal rigs, FK, 2-bone IK, FABRIK, look-at/aim, angle limits, spring bones (deterministic from t=0), pose library/blending, part slots, procedural characters (stickman/blob/humanoid) |
| `motion` | Movement Core: locomotion (no foot slide), gestures/actions, idle life, animation-principles post-processors, motion state machine, steering/navigation, prop physics-lite, camera direction, transitions, retargeting by named bone roles; 2.5D scene angle presets, depth movement and head-turn tracks |
| `motion-nl` | natural-language motion: 158-verb registry, parser, timing-graph compiler, deterministic retrieval over motion corpus |
| `lipsync` | Lip-Sync Core: WAV I/O + ffmpeg fallback, hand-written DSP (FFT, mel/MFCC-lite, YIN pitch, VAD), G2P (12 language packs), aligner-adapter contract with pinned artifacts, 9/15 viseme sets, coarticulation, speech-performance layer, multi-speaker, TTS adapters, formant synth, lip-sync QA + auto-tune |
| `audio` | procedural seeded music, SFX/foley synthesis, BS.1770 loudness + normalization/ducking, captions (SRT/VTT/ASS) |
| `physics` | deterministic rigid bodies + verlet ragdoll |
| `render` | skia-canvas backend, SVG backend, v3 look/light/lens, craft texture/line polish, Part-Kit character renderer (opt-in `partKit: true`), streaming ffmpeg pipeline (raw RGBA → stdin, audio mux), GPU-encode probing with software fallback, Shorts/YouTube presets, parallel range rendering, contact sheets / previews, frame hashing |
| `character` | Studio Character v2 specs: curated looks, outfits, hair, accessories, hands, face shapes, pure restyling; Part-Kit Character Studio part schemas/builder (head/mouth/hand/leg bones + 12 templates + idempotent customization) |
| `craft` | deterministic procedural textures, line polish (weight/taper/roughness/ink) and scene-level rotation overlap/follow-through resampling |
| `assets` | built-in characters (incl. Bangladeshi presets), mouth art sets, props, backgrounds, style packs, SVG/Lottie importers |
| `autorig` | raster/flat-SVG auto-rigging, Rig Doctor (RD001–RD013), character sheets, rig DNA format |
| `acting` | face v3 (25 AUs, 16 emotions, VAD blends), blink model, hand grips, 16-metric acting critic + transactional repair, micro-performance |
| `cinematic` | shot grammar planner (wide/two-shot/medium/close-up/insert from dialogue+beats) + animatic gate (coverage/tiling/framing) |
| `templates` | 13 templates (12 spec + `bangladesh-starter`), 2.5D scene studio (`buildScene25D`: 4 multiplane backdrops, cast, dialogue, angle shots), 4 presets, typed slot validation (`TemplateFillError`), captions, duration auto-fit, golden hashes |
| `studio` | transaction-log editing server, panels API, offline single-file preview UI |
| `brand` | brand kit schema + lint (BR001–BR006) + series registry |
| `collab` | canonical serialization, semantic three-way merge, comment patches, approval gates |
| `publish` | 9 export profiles, metadata, thumbnail picker, A/B variants, dry-run upload adapters |
| `batch` | journaled resumable batch runner + independent manifest verifier |
| `localize` | unattended localization: translate/TTS/realign/reflow/loudness/QA across validated language packs |
| `farm` | GOP-aligned range cache, parallel workers, retries/quarantine, hash-identical stream-copy stitch |
| `eval` | brief-driven eval harness + run comparison |
| `bench` | micro benchmarks + baseline comparison |
| `agent` | zod-validated tool API, unified executor (`createFullExecutor` / `registerAllTools`), v3 pipeline tools, Part-Kit/2.5D studio tools, MCP server, CLI, HTTP API, planner loop with `LLMClient`, text-native perception (`describe_frame`/`describe_timeline`), QA critic with suggested patches, skill registry, replayable `run.jsonl` logs |

## Unified tool surface

Every front end — CLI, REST/HTTP API, MCP stdio server, planner loop and the
generated schema/capabilities docs — goes through one place:
`packages/agent/src/executor.ts` (`createFullExecutor` / `registerAllTools`).
It registers the base tools, planner tools, v2 tools, audio tools, the 12
v3 pipeline tools (`packages/agent/src/toolsPipeline.ts`) and the v4 studio
grade/character/look/craft/Part-Kit/2.5D tools, exposing 93 tools total.
`registerV2Tools(createExecutor(...))` remains at 56 tools for existing v2
callers.

## Data flow

```mermaid
flowchart LR
  Brief["Text brief / tool calls"] --> Planner["agent/planner.ts<br/>LLMClient + local planner"]
  Planner --> Exec["agent/executor.ts<br/>createFullExecutor (93 tools)"]
  Exec --> Tools["agent/tools.ts<br/>zod-validated tool API"]
  Exec --> Pipe["agent/toolsPipeline.ts<br/>v3 craft + pipeline tools"]
  Exec --> PartStudio["agent/toolsPartStudio.ts<br/>Part-Kit + 2.5D studio tools"]
  Tools --> Scene["Scene JSON (core/schemas)<br/>+ RFC6902 patches"]
  Pipe --> Scene
  PartStudio --> Scene
  Scene --> Eval["core FrameState evaluator<br/>renderFrame(scene, t) pure"]
  Motion["motion / motion-nl generators<br/>→ tracks"] --> Scene
  Lip["lipsync pipeline<br/>audio → phonemes → visemes → mouth tracks"] --> Scene
  Eval --> Canvas["render/canvas.ts (skia)"]
  Eval --> SVG["render/svg.ts"]
  Canvas --> FF["render/ffmpeg.ts<br/>stdin RGBA → H.264 + AAC mux"]
  SVG --> FF
  Tools --> QA["agent/qa.ts critic<br/>lint_scene with patches"]
  Pipeline["templates / brand / acting critic / collab"] --> QA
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

Optional 2.5D fields extend the same scene v3: nodes accept `depth` and camera
nodes accept `yaw`/`pitch` (both optional, no schema version bump). When all
are zero or absent, the evaluator returns legacy matrices unchanged; otherwise
`sceneEval.ts` applies pinhole multiplane projection once per leaf, sorts
planes back-to-front when `scene.style.depth25d` is enabled, and exposes
projected leaves to the existing v3 look/light/craft renderer.

See `docs/SCHEMA.md` (generated from the zod schemas), `docs/PARTKIT_AND_2_5D.md`
and `docs/DECISIONS.md`.
