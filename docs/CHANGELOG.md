# Changelog

## 5.0.0-dev — v5 (in progress)

- Phase 0 (agent entry point): added `AGENTS.md`, `llms.txt`,
  `docs/INDEX.md` (current vs historical docs) and
  `docs/QUICKSTART_AGENT.md` (tested recipe to MP4 + 3 variations). Added
  `animatic tools --json`, `buildToolCatalog` and generated `docs/tools.json`
  (94 tools, typed inputs, required flags) from the same executor; CI drift
  guard now covers `tools.json`. New `tests/quickstart-agent.test.ts` runs the
  recipe and variations through `createFullExecutor`, asserts zero lint errors
  and a valid MP4, and checks `tools.json` matches the live tool surface.

## 4.0.0-dev — v4 "Studio Grade" (in progress)

- Studio Web UI: added `apps/studio-web` (React 19 + Vite 7 + Tailwind v4,
  single-file build) with browser Studio canvas/timeline, tool console, Motion
  NL planner, repo docs and clone/export helpers. Wired as pnpm workspace app
  via root scripts `web:dev`, `web:build`, `web:preview`. Merged the attached
  Main Repo Build update: `MainRepoBuildView` (repo ZIP / patch / showcase
  MP4+PNG downloads unpacked in-browser with `fflate`, interactive Part-Kit &
  12 scene-angle lab, rendered gallery), `partKitShowcase.ts` metadata, 90-tool
  directory (added studio-grade, look, craft and Part-Kit entries), and
  browser preview support for part hand/head/foot/headYaw. Added
  `tools/build-studio-bundle.ts` + `pnpm web:bundle` to regenerate the
  embedded repo/gallery bundle deterministically; refreshed generated
  `repoBundleBase64.ts`.
- Part-Kit Character Studio & 2.5D depth integration: ported the attached
  extension onto the v4 base (scene stays v3, opt-in flags keep legacy
  output): part builder/schemas + 12 templates in `@animatic/character`,
  detailed part renderer `packages/render/src/partKitDraw.ts` (honors craft
  line weight/ink; legacy params dispatch unchanged), optional node `depth`
  and camera `yaw`/`pitch`, single-pass pinhole projection + depth sorting in
  `sceneEval.ts`, `@animatic/motion` scene angles/depth motion/head turns,
  `@animatic/templates` `buildScene25D` with 4 multiplane backdrops and
  screen-space titles/captions (caption plates only for center-aligned text).
  New tools `list_part_catalog`, `add_part_character`,
  `edit_character_parts`, `set_scene_angle`, `animate_depth_move`,
  `set_head_angle`, `create_part_scene` (90 tools). New bench cases
  `projectMatrix25D`, `scene25dEval`, `skiaDrawPartKit`; baseline refreshed.
  New tests `tests/partkit25d.test.ts` (16 tests, incl. Part-Kit craft hooks
  and strict template/id validation). Full suite: 35 files /
  299 tests, coverage 80.64/64.97/80.58/84.16; legacy golden hashes unchanged.
  Docs: `docs/PARTKIT_AND_2_5D.md`. Still procedural pinhole 2.5D (no WebGL);
  SVG export omits look/2.5D fields.
- Phase 4 (Acting v2): acting critic expanded 8 → 16 metrics (added blink
  naturalness, breath life, gaze life, AU coverage, gesture coverage,
  expression dynamics, head life, mouth activity; weights rebalanced, legacy
  metric names kept). New `@animatic/acting` micro-performance generator
  (`micro.ts`): seeded lognormal blinks, additive breath/head/arm-settle bone
  sway resolved through rig *roles* (renamed/autorig bones included; zero
  endpoints so it layers over actions), gaze drift or locked target, optional
  16-emotion hold with subtext tell, thought beats in dialogue pauses. New
  tool `add_micro_performance` (91 tools); `repair_acting` gains
  `microPerformance`/`microIntensity`/`seed` and now re-emits all 16 emotions
  via `emotionTracks3` (previously threw on proud/mischievous/serious/calm);
  `emotionTracks3` intensity now applies to AU-map inputs too. Lip-sync
  closure spike: MBP minimum duration widened 70→110 ms in coarticulation —
  synthetic-corpus closureAccuracy 0.53 → 0.78, flicker/vowel accuracy
  unchanged (still below the 0.95 spec target, honestly reported). Craft
  texture composite loop unrolled (byte-identical output, 1.1–1.7× faster).
  Bench: `microPerformanceGen` (4,974 ops/s), `actingScore16` (22.9 ops/s);
  baseline refreshed. Perf re-profile at 1080×1920: 185.5 ms/frame, post-FX
  stack 67.9 ms — the ≥3.5× realtime target still FAILs (0.18×). Hard eval:
  300 deterministic hard briefs frozen in `eval/briefs-v4-hard/` with SHA-256
  manifest (`tools/gen-hard-briefs.ts`); full eval render remains P11.
- Voice (Kokoro link): the locally installed Kokoro-82M (kokoro-onnx) is now
  the primary dialogue engine behind `add_dialogue` — new python bridge
  `packages/lipsync/src/kokoro_tts.py`, `KokoroTTSAdapter` over the existing
  `LocalCommandTTSAdapter` seam, install auto-discovery from
  `~/.faceless-shorts` (env-overridable `ANIMATIC_KOKORO_*`), auto engine
  selection with formant fallback (Bangla stays formant — no bn Kokoro voice),
  content-addressed wav caching in `.animatic-audio/`, structured
  `KOKORO_UNAVAILABLE`/`KOKORO_UNSUPPORTED_LANG`/`KOKORO_FAILED` errors, and
  full instructions in `AGENTS.md` ("Voice (Kokoro)"). New `tests/kokoro.test.ts`
  (9 tests incl. real synthesis when installed); suite 37 files / 320 tests.
- Phase 5 (closure + voice adapters): bilabial MBP minimum widened
  110 → 150 ms after probing 110/130/150/180 ms and centered widening on the
  EN+BN synthetic corpus (closure 0.78 → 0.912, vowel −1/252, flicker
  unchanged; 180 ms/centered variants rejected with measurements). Intentional
  golden updates: `explainer`/`story-short`/`tutorial` template hashes only
  (dialogue coarticulated at fill time; reason logged in
  `packages/templates/src/fill.ts`). New voice
  adapter registry (`packages/lipsync/src/voices.ts`): formant, kokoro,
  local-command, http, elevenlabs with env-based availability (secrets never
  returned); `add_dialogue` engine accepts registered adapters (92 tools with
  new `list_voices` discovery tool).
- Phase 6 (shot grammar + animatic gate): new `@animatic/cinematic` package —
  deterministic `planShots` (cuts at dialogue/beats, min-shot coalescing,
  speaker medium, long-take push-in to close-up, reaction close-ups,
  wide/two-shot/insert), camera tracks with one-frame cuts + shot markers,
  and `evaluateAnimaticGate` (SG001–SG006: coverage, durations, tiling,
  framing, bounds). New tool `plan_shots` (93 tools): dry-run gate report,
  `apply:true` appends tracks/markers only when the gate passes. Bench case
  `cinematicPlan`; baseline refreshed.
- Phase 9 (dailies orchestration): new `run_dailies` tool (94 tools) — batch
  QC over scene takes (lint + SGS verdicts select/review/fix/error), low-res
  preview MP4s + contact sheets, `dailies-report.json` and a self-contained
  `index.html` review page. One bad take never sinks the batch.
- Phase 11 (hard eval + Studio Reel): stratified hard-eval sample (30/300
  briefs, formant-pinned) passes 30/30 at mean 99.3 — `scoreScene` saturates
  even on hard briefs (documented; full run would re-measure the ceiling).
  Studio Reel rebuilt at baseline raster points with v4 features (Kokoro
  dialogue, micro-performance, plan_shots, light/lens, craft): mean SGS 63.4
  vs baseline 64.5, 0/12 certified both — honestly flat. `loadBriefs` skips
  frozen-suite manifests.
- Phase 7 (capacity: SVG parity core): SVG exporter now emits shape
  `fillGradient` (linear/radial, userSpaceOnUse, canvas-identical geometry),
  CSS `mix-blend-mode` for supported blend modes, and `feGaussianBlur` for
  node blur filters — deterministic per-render def ids, legacy shapes
  unchanged. Masks/lights/lens/craft fields remain documented SVG omissions.
- Phase 8 (capacity: perf guard): `craftTextureDelivery` bench case
  (1080×1920 paper composite = 87.8 ms/op), `pnpm bench` / `bench:compare`
  scripts with `--tolerance`, and a CI bench-regression step (35% tolerance).
  The ≥3.5× realtime target still FAILs (0.18×, unchanged from P4 profile).
- Phase 3 (craft polish): new `@animatic/craft` package with deterministic
  procedural textures (`paper`, `canvas`, `halftone`, `watercolor`, `grunge`,
  `scanlines`), line polish (`weight`, `taper`, `roughness`, `ink`) and
  scene-level overlap/follow-through spring resampling of plain scalar
  rotation tracks (`.rot` suffix, optional lag, bounded settle tail). New tools
  `set_texture`, `set_line_style`, `polish_overlap` (83 tools). `FrameState`
  carries a shallow copy of `scene.style`; renderer applies cached textures
  after grade/grain and before captions (skipped for transparent output, once
  after deferred grade in the motion-blur path) and line polish to shape and
  character strokes. Legacy scenes lack craft style keys so all legacy goldens
  remain byte-identical. New bench cases `skiaDrawCraft`,
  `craftTextureComposite`, `overlapPolish`; baseline refreshed. Suite: 34 files
  / 283 tests, coverage 80.56/64.88/80.39/84.13. SVG export still omits craft
  texture/line fields.
- Phase 2 (look/light): scene schema **v3** adds optional node `blendMode`,
  `filter` (blur/brightness/contrast/saturate/hueRotate/grayscale/sepia/
  dropShadow), `mask` (rect/ellipse/polygon), shape `fillGradient`
  (linear/radial), `light` nodes (`ambient`/`point`/`spot`) and camera `lens`
  (`vignette`, `dof`, `focusY`, `focusRange`, `bloom`, `bloomRadius`), with
  idempotent v1→v2→v3 migration and track support on light/lens channels.
  Renderer split into `packages/render/src/look.ts`; background gradient angle
  honored. New tools `add_light`, `set_camera_lens`, `style_node` (80 tools).
  Post-FX fast path uses native Skia blur + u32/LUT posterize/bloom; intentional
  golden updates: `D-postfx` (`tests/golden60.test.ts`) and `style-neon`
  (`examples/gallery/manifest.json`) because the bloom blur kernel moved from
  JS Gaussian to native Skia (see DECISIONS #30). New bench cases
  `skiaDrawLookV3`, `postfxStackV3`; profile stack ~191→~70 ms/frame.
- Phase 1 (characters): new `@animatic/character` package with Studio
  Character v2 (`buildStudioCharacter`, `customizeCharacter`,
  `buildStudioLook`, 8 curated looks, 8 outfits, 9 hair styles, 10
  accessories, five-finger hands, face shapes, palettes, builds). Renderer
  support split into `packages/render/src/characterLook.ts` (legacy goldens
  unchanged). New tools `list_character_looks`, `apply_character_look`; extended
  `add_character` with `look`/style fields (77 tools). Fixed spring cache
  out-of-order determinism bug in `packages/core/src/sceneEval.ts`; added
  `skiaDrawStudioChar` bench case.
- Phase 0: added deterministic Studio Grade Score (`score_studio_grade`,
  `packages/agent/src/sgs.ts`, re-export `packages/eval/src/sgs.ts`) with 9
  weighted subscores, QA/determinism checks, certification and actionable
  suggestions; 75 tools total. Added 12-clip Look Reel baseline
  (`eval/baseline-v3/`, `tools/gen-look-reel.ts`), renderer profile
  (`tools/profile-render.ts`), frozen v3 briefs (`eval/briefs-v3-frozen/`),
  and `docs/AUDIT_V3.md`.

## Post-v3 hardening — local-only, unified tools, validation, tooling

- **Unified tool surface**: `createFullExecutor` / `registerAllTools`
  (`packages/agent/src/executor.ts`) are the single source of truth for the CLI,
  REST API, MCP server, planner and generated schema docs. The 12 v3 pipeline
  tools (`doctor_rig`, `auto_rig_svg`, `score_acting`, `repair_acting`,
  `lint_brand`, `start_studio`, `localize_scene`, `batch_run`, `render_farm`,
  `publish_plan`, `review_gate`, `semantic_merge`) live in
  `packages/agent/src/toolsPipeline.ts`; total surface is 74 tools (v2-only
  registration remains 56 so existing v2 callers/tests keep working).
- **Validation hardening**: template slot validation rejects mismatched item
  kinds, cross-slot constraints, duplicate cast ids, bad character presets,
  missing dialogue speakers, and negative durations with structured
  `TemplateFillError` (`TEMPLATE_FILL_INVALID`); unknown Bangladeshi presets
  throw `CharacterPresetError`; `localize_scene` rejects unknown language packs
  with `LOCALIZE_FAILED` instead of silently using a fallback duration.
- **Lip-sync timing fix**: `add_dialogue` extends the scene duration to cover
  frame-quantized lip-sync key times (fixes AV-length mismatch at low fps).
- **Local-only cleanup**: container setup files and container documentation
  were removed — the entire engine, tests, CLI, API, MCP server and docs
  generation run locally with Node + ffmpeg.
- **Dependencies**: `zod` 3.25 → 4.6.7 (`z.record`/`z.toJSONSchema` updates;
  `tools/gen-schema.ts` now uses zod 4's built-in JSON Schema converter with
  input IO), `vitest` + `@vitest/coverage-v8` 3.2.7 → 4.1.12, added `oxlint`
  1.98.0. `pnpm audit` reports 0 advisories (full and `--prod`).
- **Coverage + lint + CI**: coverage scope expanded to all `packages/*/src`
  (measured lines 82.47%, statements 79%, branches 63.32%, functions 78.72%;
  thresholds set at 80/77/60/76). `pnpm lint` (oxlint) is warning-free; CI now
  runs frozen-lockfile install, typecheck, lint, `test:coverage`, audit and the
  generated-doc drift guard. Added `examples:v2` / `examples:v3` scripts.
- **Licensing + metadata**: added MIT `LICENSE`; root, all workspace packages
  and the Python client are aligned on version 3.0.0 and MIT.
- **Docs**: regenerated `docs/SCHEMA.md` / `docs/CAPABILITIES.md` (74 tools);
  updated README, AGENT_GUIDE, ARCHITECTURE, V3_REPORT, V30_PLAN, milestone
  tracker and .gitignore for `.animatic-*` runtime dirs. Suite: 243 tests / 30
  files.

## Bangladesh starter template

- Added `bangladesh-starter` as the default template: a layered Dhaka riverfront
  opener with Bengali title/dialogue/captions and a three-person animated cast.
- Added reusable Haripada Babu, Ayesha, Rafi, and Nusrat presets; the
  `add_character` tool can instantiate any of them directly.
- Added sari rendering with a woven accent border to the Canvas and SVG paths.

## v3.0 "Studio" + v3.5 pipeline

- **3.1 Autorig completion**: raster segmentation (foreground alpha/border,
  connected components, Moore contours, symmetry, RAG), rule labeling,
  biped/chibi/blob template fitting with artwork palette+proportions,
  flat-SVG ingest, RD001-RD013 doctor codes; 50/50 raster + 10/10 flat-SVG
  fixtures pass Rig Doctor, motion QA clean on fitted rigs.
- **3.4 Lip-sync v3**: 12 language packs (new Urdu/Portuguese/Indonesian/
  Turkish/Japanese/Mandarin G2P), corpus medians 22-46ms/pack (synth GT),
  AlignerAdapter + content-hashed artifact store with replay-without-adapter,
  ensemble disagreement flagging, per-character calibration, streaming
  latency p95 177ms. Closure accuracy 0.53 vs 95% spec — carried limitation.
- **3.2 Motion-NL**: 158-verb registry, manner adverbs, deterministic +
  zod-validated LLM parsers, timing-graph compiler (position/facing chaining,
  foot-slide auto-repair), retrieval ranker, explainPlan, `plan_motion` tool.
  100-prompt suite: parse 100%, clean compile 94%.
- **3.3 Acting**: core AU set 13->25, 16 emotions + VAD blends + subtext
  tells + thought beats, lognormal blink model (KS p=0.31), prop grips +
  speech-act gestures, 8-metric acting critic + repair (+19 pts on flawed set).
- **3.5 Studio**: transaction-log server (version vectors, 409 conflicts,
  SSE, panels API), offline page; 200-op round-trip identical JSON + hash;
  frame p95 8.1ms @540p.
- **3.6 Templates**: 12 templates with typed slots/auto-fit, 4 presets,
  golden hashes, `fill_template` tool; 60/60 randomized fills lint-clean.
- **3.7 Pipeline**: batch (journaled resume + verifier; scaled 24-row test),
  localize (bn->6 languages, reading-speed reflow, loudness match),
  brand linter BR001-BR006 + series registry, publish (profiles/metadata/
  thumbnail picker/dry-run uploads/A-B variants), collab (canonical
  serialization + semantic merge + comments + gates), farm (GOP-aligned
  range cache, retries/quarantine, stream-copy stitch frame-identical).
- Generator fixes: locomotion seam lift, pickUp IK-exact leg compensation,
  turnInPlace step lift, canvas transparentBg occlusion bug (alpha exports
  were silently opaque). Goldens/gallery regenerated for visual fixes.
- E2E v3 clips in examples/out_v3/ (1-2,4 full; 3 and 5 scaled, documented).
  Full suite: 234 tests passing at that commit (now 243 / 30 files). Details: docs/V3_REPORT.md,
  docs/KNOWN_LIMITATIONS_V3.md.

## Post-v2.5 — Voice intelligibility fix (yamdoot rebuild)

- **Formant synth rewritten** (`packages/lipsync/src/synth.ts`): Klatt-style
  parallel resonators with continuous glottal phase, log-domain formant
  trajectories interpolated between segment centers (transitions in the
  middle 40% of each span), per-class targets (nasal murmur spectrum,
  liquids/glides, place-dependent stop bursts, affricate frication,
  band-shaped sibilant noise), voiced/unvoiced amplitude interpolation, and
  RMS normalization. The previous harmonic-stack synth reset phase per
  phoneme, had no formant transitions, buried fricatives/stops, and gave
  nasals/liquids a generic default spectrum — speech was unintelligible.
  Durations/timings are unchanged, so lip-sync tracks are unaffected.
- **VAD/diarization hardened** (`dsp.ts`, `retime.ts`): peak-relative VAD
  threshold cap (dense loud speech no longer fragments segments to vowel
  cores), 250ms gap merging for stop closures, diarize splits long segments
  into ≤0.8s chunks before clustering, `sustainedVowels` merges consecutive
  identical vowels. Corpus median onset improved 63ms → **42ms**
  (closure 0.53, flicker ≤7.4/s).
- Fixed pre-existing break in `projects/yamdoot-vs-kerani/voice.ts`
  (`voicesDir` undefined after the Phase-8 split) and added `projects/**`
  to tsconfig `include` so the showcase build is type-checked.
- Yamdoot short rebuilt with the new voice (synth2 cache): same script,
  timing and visuals, intelligible local Bangla voices. ElevenLabs Bangla
  remains available when a key + voice IDs are configured.

## v2.5 — Hardening and polish

- Frozen eval baseline: 100 briefs, 100% first-pass, meanScore 99.2
  (`eval/results/report.json`); golden gallery of 40 clips (hash manifest
  regression-tested, mp4s in `examples/gallery/clips/`).
- Error UX: every tool error carries `{what, why, fix}` (+ `fixCall` where
  an exact next call exists) — measured 8/8 auto-fixable in tests.
- `animatic doctor` extended: CPU cores, Bengali-font detection, cache
  writability probe, plugin inventory.
- Perf: compiled-track cache in the evaluator hot path; limb-stroke
  batching in the skia renderer (golden hashes unchanged); bench clean
  re-run shows no regressions vs the Phase-8 baseline.
- Reliability: ffmpeg exit promise captured at spawn, stdout drained,
  sequential stdin errors propagate — a missing audio input now throws a
  structured error instead of silently exiting (found via cache clip).
- Loudness: single-track renders pre-normalize iteratively
  (measure → gain → softclip) to −14 LUFS; acceptance clip measures
  −14.03 LUFS (single-pass loudnorm undershot to −15.7 under true-peak
  constraints; its alimiter ratchets gain and is avoided).
- Docs: `V25_PLAN`, `V25_REPORT`, `MOTION_REFERENCE`, `LIPSYNC_REFERENCE`,
  `BANGLA`, `FAQ` (QA codes), `COOKBOOK` (40 recipes, tool names validated
  by test). Fuzz scaled run: 3000 cases clean. Tests: 173 passing.

## v2 (Phases 8–15)

- **Phase 8 — Audit/hardening/baseline**: `docs/AUDIT_V1.md`; split oversized
  files (canvas, tools, yamdoot build); spring-checkpoint float-equality bug
  fixed (step-count checkpoints); `packages/bench` micro/macro benchmarks +
  `bench/results/baseline.json` (+ `--compare` regression gate, 25%
  tolerance documented); fuzz + property suites (`tests/fuzz.test.ts`);
  photosensitivity `flashLint` (WCAG-style thresholds) + `run_flash_lint` tool.
- **Phase 9 — Movement v2**: deterministic rigid-body physics package
  (sequential impulses, joints/motors/sleeping, 1s checkpoints, contacts);
  verlet ragdoll with blend weights; CCD + priority IK; foot roll + terrain
  heightfield locomotion; trajectory solvers (jump/throw to target); hand rig
  (five-finger/mitten, pose library, prop grips); face action-units + 12
  emotion presets + valence/arousal blending + gaze follow; personalities
  (6 profiles) + extra motion styles + on-twos/threes stepped timing;
  motion graph + `.animotion.json` + BVH import + track edit ops;
  beat detection + six dance generators + beat-synced camera/text pulses;
  flocking crowds + formations + reaction waves; combat generators +
  hit-stop; camera v2 (thirds/OTS/dolly-zoom/crane/orbit/handheld/focus/
  auto-cut + 180° checker).
- **Phase 10 — Lip-sync v2**: full Bangla G2P (juktakkhor, anusvara/visarga,
  aspirates, nukta, dialect toggle; 92-word hand lexicon 100% + 1024 generated
  combos 100%); Hindi/Spanish/French/Arabic G2P providers + code-switching by
  Unicode block; IPA feature fallback; per-phoneme confidence; EnsembleAligner
  + ExternalProcessAligner (neural/Whisper CLI) + StreamingLipSync;
  prosody extraction + emotion-modulated mouths + singing (vibrato) tracks;
  non-human mouth rigs (animal/blob/robot/puppet) + mouth-art auto-mapping;
  dubbing retime (alignment + track level); pitch/MFCC diarization;
  QA v2 (onset percentiles, closure accuracy, vowel confusion) + coordinate-
  descent auto-tuner. Corpus measured: median onset 63ms, closure 0.70
  (spec 40ms/95% — see KNOWN_LIMITATIONS_V2).
- **Phase 11 — Audio engine** (`packages/audio`): stereo mixer (gain/pan/RBJ
  EQ/fades/automation/sidechain ducking), BS.1770 K-weighted loudness +
  true-peak + normalization to −14 LUFS, procedural SFX (12 kinds,
  surface-aware footsteps), ambience generators (room/wind/rain/crowd/city),
  generative music (chords/bass/melody/drums with known BPM), captions
  (SRT/VTT/ASS karaoke).
- **Phase 12 — Art/render v2**: bone-weighted skinning (LBS + auto weights) +
  FFD lattices in the evaluator; deterministic particles (11 presets,
  checkpointed); CPU post-FX stack (bloom/blur/posterize/halftone/CRT/
  outline/chromatic aberration/radial blur/DOF/.cube LUT); line boil;
  six style packs; importers (layered SVG, Spine, Lottie, PNG-sequence);
  exporters (GIF/WebM-VP9/APNG/PNG-seq/sprite-sheet/Lottie/animated SVG);
  kinetic typography + text-on-path; parallax procedural backgrounds +
  layout helpers; content-addressed frame cache + parallel segment cache.
  GPU backend: encode-only (documented).
- **Phase 13 — Agent intelligence**: hierarchical director
  (bible→script→beats→shots→build), role definitions + prompt files,
  text/audio/pacing/vision critics, transactional self-repair with composite
  score, checkpoints/branches/merge/diff, continuity checker + asset memory,
  budgets in the planner loop, run traces, live preview server, REPL,
  eval harness (`packages/eval` + 100 generated briefs), ~25 new tools
  (set_emotion, auto_direct, add_music/sfx/foley, duck/normalize, captions,
  particles, postfx, style packs, import/export, retime, diarize, beat sync,
  physics bodies, ragdoll, score/explain/serve/search...).
- **Phase 14 — Platform**: plugin SDK v2 (manifest validation, worker
  sandbox with network/exec denial + timeout, pack/install, CLI),
  REST/JSON-RPC API with job queue + optional bearer auth, Python thin
  client (`python/animatic`). WASM build not produced (documented).
- **Phase 15 — Quality gates**: coverage measured (84.9% lines overall;
  audio 95.3%, rig 93.2%, core 88.9%, lipsync 86.6%, motion 78.2% vs 90%
  gate — partial), golden frames extended to 60 (physics/particles/postfx/
  Bangla/stylepack) + SSIM utility, `docs/CAPABILITIES.md` generated and
  CI-guarded alongside SCHEMA.md, v2 acceptance clips in `examples/out_v2/`.
  Mutation testing not run (documented).

## v1 (Phases 1–7) — summary

Core/rig/movement/lip-sync/render/agent layers per `docs/FINAL_REPORT.md`;
all v1 scenes load through the v2 schema migrations (v1→v2 tested).
