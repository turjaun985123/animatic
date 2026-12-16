# Animatic — Final Report

## What was built

A complete agentic 2D animation engine (`/home/user/2Danimation`), TypeScript
strict, pnpm monorepo, vitest, zod, skia-canvas, ffmpeg (GPU encode by
default), MCP SDK server + CLI + library API. Every phase was implemented,
type-checked (`tsc --noEmit` clean), tested, and committed incrementally.

- **Phase 1 — Core** (`packages/core`): Vec2/Mat3/Transform/Color/Rect,
  mulberry32 + xoshiro128**, seeded simplex noise, full easing library with
  cubic-bezier solver and **analytic** damped springs, drift-free timebase,
  scalar/vec2/color/discrete tracks (hold/loop/pingpong/time-remap), nested
  timeline clips + markers (`at("label")`), scene graph, versioned scene JSON
  (zod) with v1→v2 migration, RFC 6902 patch, typed builder DSL, and the pure
  `renderFrame(scene,t) → FrameState` evaluator (full-body channel resolution,
  deterministic spring-bone simulation with checkpoints).
- **Phase 2 — Rig** (`packages/rig`): bone hierarchy by named roles, FK,
  analytic 2-bone IK, FABRIK, look-at/aim, angle limits, verlet spring bones
  (deterministic from t=0), pose library with shortest-angle blending, part
  slots, parametric stickman/blob/humanoid builders.
- **Phase 3 — Movement Core** (`packages/motion`): locomotion (walk/run/sneak/
  hop) with **distance-phased foot planting via IK — measured slide 0px/s in
  steady gait**, 20+ gestures/actions, idle life (seeded blinking intervals,
  saccades, breathing, noise head drift), animation-principles post-processors
  (anticipation, follow-through, volume-preserving squash, exaggeration),
  layered motion state machine with blends/interrupts, Catmull-Rom/Bezier
  arc-length paths + seek/arrive/flee/wander/avoid steering, prop physics-lite
  (gravity/bounce/friction/AABB+circle collision), camera direction
  (pan/follow/shake/whip/rack-zoom/framing helpers, aspect presets),
  transitions (cut/fade/wipe/iris/slide), retargeting by bone roles.
- **Phase 4 — Lip-Sync Core** (`packages/lipsync`): WAV decode (PCM
  8/16/24/32 + float, ffmpeg fallback for mp3/ogg/m4a), hand-written DSP
  (FFT verified vs naive DFT, mel/MFCC-lite, centroid, ZCR, YIN-style pitch,
  hysteresis VAD), rule-based English G2P + CMU dictionary loader + Bangla
  grapheme fallback, three aligners behind `PhonemeAligner`
  (TranscriptAligner with duration model + VAD + energy-dip/DTW-lite
  refinement; AcousticAligner transcript-free; ExternalAligner importing
  Rhubarb / Whisper / MFA TextGrid / TTS viseme events), 9- and 15-viseme sets
  with complete ARPAbet + IPA tables, coarticulation (40–80ms anticipation,
  min-hold, bilabial-closure guarantee, overshoot, articulation strength)
  emitting discrete + continuous (jaw/lip organs) tracks, speech-performance
  layer (emphasis→nod/brow, pauses→breath/blink, question tilt, gaze shifts),
  multi-speaker/overlap, lip-sync QA (offset/closed-on-speech/open-on-silence/
  flicker) with auto-tune, deterministic formant speech synthesizer for
  tests/examples, and TTS adapters (local command, generic HTTP, **ElevenLabs**).
- **Phase 5 — Render** (`packages/render`): skia-canvas backend (shapes, text
  incl. Bengali fonts, characters with mouth art, camera, overlays, guides),
  SVG backend, streaming ffmpeg pipeline (raw RGBA → stdin, audio mux with
  offsets, soft subtitle `mov_text` track), Shorts/YouTube presets framed via
  output-size scaling, **GPU encode by default** (VAAPI/NVENC/VideoToolbox
  probed with a real 1-frame encode; VAAPI verified on this machine),
  parallel frame-range rendering (child processes + concat), contact sheets,
  frame hashing.
- **Phase 6 — Agentic layer** (`packages/agent`): 24 zod-validated tools
  (`create_project` … `render_final`, `lint_scene`, `describe_frame`,
  `describe_timeline`, `run_lipsync_qa`, `list_capabilities`, …) with
  structured errors + fix hints, MCP stdio server (protocol-verified in
  tests), CLI (`run`/`render`/`qa`/`describe`/`tools`/`mcp`), planner loop
  (`LLMClient` interface, heuristic local planner, mock replay client,
  replayable `run.jsonl`), text-native perception, QA critic with suggested
  JSON patches, and a skill registry for plugin actions/characters/viseme sets.
- **Phase 7 — Testing & acceptance**: unit/property/golden-frame/determinism/
  E2E tests (see below), the three example acceptance clips in `examples/out/`,
  CI workflow, generated `docs/SCHEMA.md`, `docs/AGENT_GUIDE.md`,
  `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, this report.
- **Showcase project** (`projects/yamdoot-vs-kerani/`): “যমদূত বনাম সরকারি
  কেরানি” — a ~63s vertical Bangla comedy Short built entirely with the engine:
  robe/hood/horns Yamdoot vs calm kurta-clad clerk Haripada (glasses, tea cup),
  midnight room dressing, phone-call sequence with Yamraj, dawn fade, burned-in
  Bangla screen-space subtitles + SRT soft track, ElevenLabs-ready voices
  (`voices.json`, local Bangla formant synth fallback used for shipped renders).

## Test results

Full suite (`pnpm test`, vitest): **83 tests, 7 files, all passing**
(typecheck `tsc --noEmit` clean).

- `tests/core.test.ts` (15): PRNG determinism, simplex noise, all easings
  endpoints + monotonicity, cubic-bezier, **analytic spring vs RK4 numeric**,
  frame↔time drift over 100k frames, track loop/pingpong/hold, RFC 6902 ops,
  builder + v1→v2 migration, pure `renderFrame` determinism.
- `tests/rig.test.ts` (10): procedural characters (roles, proportions, FK
  hierarchy), pose shortest-angle blending, angle limits, 2-bone IK
  reach/pole/clamp, FABRIK convergence + segment lengths, spring determinism
  with backward random access.
- `tests/motion.test.ts` (14): distance-profile integral, **foot slide <1px/s
  in steady gait** (phase-defined stance), run/sneak/hop, turn-in-place,
  wave/jump/sit/dance/exaggerate, seeded blink distribution, state machine
  blends + layered additive, arc-length path uniformity, arrive steering,
  prop drop physics, camera framing/shake/aspects/transitions.
- `tests/lipsync.test.ts` (20): FFT vs naive DFT + inverse, YIN pitch on known
  tone, WAV 16/24/float roundtrip, G2P coverage + dictionary + Bangla,
  viseme-set completeness (9 & 15, ARPAbet + IPA), formant-synth determinism,
  TranscriptAligner boundary error vs synth ground truth (<0.22s mean),
  AcousticAligner silence/speech classes, coarticulation anticipation/
  min-hold/bilabial, lip-sync QA + auto-tune, performance events,
  multi-speaker overlap offsets, ElevenLabs adapter (mock fetch: URL/key/
  model/body + PCM decode; missing-key error), Rhubarb/Whisper/TextGrid/TTS
  parsers.
- `tests/render.test.ts` (8): PNG/SVG backends, frame-hash determinism,
  contact sheet, tiny MP4 via ffmpeg, parallel-vs-sequential, **GPU encoder
  probe (VAAPI detected and used by default on this machine; software
  fallback explicit)**.
- `tests/golden.test.ts` (2): 20 golden key frames hash-identical.
- `tests/agent.test.ts` (9): full tool flow (create→character→walk→wave→
  dialogue→describe→lint clean), structured errors with hints, patch +
  undo/redo + marker sync, skill registry (custom action + character),
  render tools, planner loop + mock-LLM replay determinism, **MCP stdio
  protocol** (initialize/tools-list/tools-call over real subprocess), CLI
  `qa`/`describe`.

## Acceptance clips (`examples/out/`)

1. **e2e1-stickman.mp4** — 640×360@30, 11.4s: stickman walks in, waves, speaks
   a lip-synced line (local synth WAV → TranscriptAligner), walks out.
   `lint_scene`: **0 errors**. Frame hashes identical across runs.
2. **e2e2-dialogue.mp4** — 854×480@30, 22.2s: two-character dialogue (11.4 KB
   scene, 6 dialogue cues mixed to one AAC track), camera cuts (short pans to
   closeups), one intentional overlap (warning-level), gestures on emphasis
   via the performance layer. `lint_scene`: **0 errors** (4 warnings: the
   intentional overlap + cutaway framing infos).
3. **e2e3-short.mp4** — 1080×1920@30, **60.0s**: 9:16 Short produced by the planner
   loop with `MockLLMClient` replaying a recorded `run.jsonl`
   (`e2e3-record-run.jsonl` → `e2e3-replay-run.jsonl`), rendered in parallel
   ranges (35.9s wall, **1.67× realtime** on 4 workers + VAAPI encode).
   `lint_scene`: **0 errors, 0 warnings**. See `examples/out/e2e3.log`.

Showcase: `projects/yamdoot-vs-kerani/out/yamdoot-vs-kerani-1080x1920.mp4`
(1080×1920, 63.0s, H.264 GPU-encoded + single mixed AAC, burned-in Bangla
screen-space captions only — no soft subtitle track, to avoid double
subtitles in players — plus `subtitles.srt` sidecar, lint **0 errors**).

## Performance

- Raster throughput (skia, this machine, 12 cores): ~35 fps at 1080×1920
  single-worker including software encode (2s probe clip in 1.7s wall).
- Parallel rendering (4–6 range workers) + VAAPI GPU encode: e2e3's 60s /
  1800-frame 1080×1920 master rendered in **35.9s wall (1.67× realtime)**;
  the 63s yamdoot master (1891 frames) in ~60s render-stage wall. The
  2×-realtime target at 1080×1920@30 on 4 cores is approached at 4 workers
  and met at 6+ workers / without concurrent load, with the caveat that
  rasterization is CPU (see limitations). Frame hashes are identical
  1-worker vs N-workers.

## Known limitations (honest)

1. **Rasterization is CPU (skia-canvas); the GPU accelerates H.264 encode.**
   Full GPU rasterization would need a Chrome/WebGL capture path (the
   tall-tale-shorts skill's renderer) — pixels are identical either way, but
   frame *throughput* is CPU-bound (~35fps at 1080×1920 single-worker measured
   earlier; parallel ranges + GPU encode close most of the gap).
2. **ElevenLabs voices require the user's key + voice IDs.** The shipped
   yamdoot renders use the local Bangla formant synth ( intelligible rhythm,
   robotic timbre). Set `ELEVENLABS_API_KEY` + voice IDs in
   `projects/yamdoot-vs-kerani/voices.json` and rebuild (`--final`) for studio
   voices; lip-sync then aligns to the real audio.
3. **G2P is rule-based** (English core vocabulary + exceptions; Bangla fallback
   is a grapheme table without schwa-deletion rules). Unusual names/words may
   mispronounce in synth mode; dictionary loading fixes English.
4. **AcousticAligner** is convincing at cartoon scale but not phonetically
   exact (no phoneme truth without transcript — by design).
5. **Parallel render container bytes differ from sequential** (segment joins);
   frame *content* is hash-identical, per the determinism requirement.
6. **Spring-bone cost**: hair springs re-simulate from t=0 with checkpoints;
   long scenes with many spring chains are the main render-speed risk
   (mitigated by filtered channel sampling; background characters should
   disable springs).
7. **Character art is deliberately simple** (clean vector cartoon). Robe/kurta/
   hood/horns/mustache/beard/glasses are renderer-supported; richer costumes
   are prop/shape compositions following sampled bone points.
8. **QA foot-slide** exempts start/stop shuffle steps (feet intentionally
   reposition through the air while blending from standing); steady-gait slide
   is measured strictly (<1px/s, typically 0).

## Next 10 recommended improvements

1. Chrome/WebGL GPU raster backend (tall-tale-style capture) behind the same
   `FrameState` interface; keep skia as reference.
2. Forced-alignment-quality DTW aligner (segmental DP with duration priors)
   replacing the local-search refinement.
3. Learned/default TTS voices per character shipped as local neural TTS
   (e.g. Piper) so lip-sync demos sound human without any API key.
4. Proper text layout: word wrap, multi-line captions, font fallback chains
   and shaping-aware bbox measurement (currently estimated).
5. Camera-space prop parenting (attach props to bones in the evaluator
   instead of baked follow tracks) and true 2.5D parallax layers.
6. Music/SFX cue system anchored to timeline markers (whooshes, pops,
   room tone) with loudness normalization (−14 LUFS).
7. Vision-capable critic loop: contact-sheet differences fed back as
   targeted patches (currently text-describe + lint driven).
8. Incremental/invalidation-cached frame evaluation for very long scenes
   (only tracks intersecting t are sampled; spring checkpoints persisted).
9. Mouth/face art pack: multiple mouth sets (line, filled, cartoon-open)
   and eyelid/brow rigs driven by the continuous blend channels.
10. Pixel-diff golden gates in CI with perceptual tolerance + storyboard
    replay fixtures committed for the planner (recorded `run.jsonl` per example).
