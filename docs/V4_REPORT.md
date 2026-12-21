# Animatic v4 "Studio Grade" — Build Report

Status: in progress. Every result below is measured in this workspace; no gate
is marked PASS unless its command actually ran green. Phases not yet started or
cut are listed explicitly as DEFERRED/FAIL rather than omitted.

## Gate overview (rolling)

| Phase | Scope | Gate status | Evidence |
|---|---|---|---|
| P0 | Audit, SGS, Look Reel, profile, frozen briefs | **PASS** | `docs/AUDIT_V3.md`, `eval/baseline-v3/`, `bench/results/render-profile.json`, 75 tools, `tests/sgs.test.ts` |
| P1 | Studio Character v2, renderer looks, determinism fix | **PASS (core scope)** | `packages/character`, `packages/render/src/characterLook.ts`, `tests/character.test.ts`, 77 tools |
| P2 | Scene v3 look/light (blend/filter/mask/gradient/light/lens) | **PASS (core scope)** | `packages/core/src/schemas.ts`, `packages/render/src/look.ts`, `tests/look.test.ts`, 80 tools; perf target below still FAIL |
| P3 | Craft package (texture/line/overlap polish) | **PASS (core scope)** | `packages/craft`, `packages/render/src/craft.ts`, `tests/craft.test.ts`, 83 tools; SVG/visual limitations below |
| PK | Part-Kit Character Studio + 2.5D depth engine (extension port) | **PASS (engine integration)** | `docs/PARTKIT_AND_2_5D.md`, `packages/character/src/part*.ts`, `packages/core/src/depth25d.ts`, `packages/render/src/partKitDraw.ts`, `packages/templates/src/scene25d.ts`, `tests/partkit25d.test.ts`, 90 tools; procedural 2.5D / SVG limits below |
| P4 | Acting v2 (16 metrics + micro-performance) | **PASS (core scope)** | `packages/acting/src/micro.ts`, `packages/acting/src/critic.ts`, `tests/acting.test.ts`, 91 tools; lip-sync/perf/eval diagnostics below |
| P5 | Closure + voice adapters | **PASS (core scope)** | `packages/lipsync/src/voices.ts`, `packages/lipsync/src/coarticulation.ts` (MBP 150 ms), `tests/kokoro.test.ts`, 92 tools; closure 0.78 → 0.912 synthetic-corpus, still below 0.95 on natural speech |
| P6 | Shot grammar + animatic gate | **PASS (core scope)** | `packages/cinematic`, `packages/agent/src/toolsCinematic.ts`, `tests/cinematic.test.ts`, 93 tools |
| P7 | (capacity phase) SVG export parity | **PASS (core scope)** | `packages/render/src/svg.ts`, `tests/svg-parity.test.ts`; gradients/blend/blur exported, mask/lights/lens still omitted (documented) |
| P8 | (capacity phase) Perf capacity guard | **PASS (core scope)** | `craftTextureDelivery` bench case (87.8 ms/op @1080×1920), `pnpm bench:compare` in CI (35% tolerance); realtime target still FAIL (see P4 profile) |
| P9 | Dailies / studio orchestration | **PASS (core scope)** | `packages/agent/src/dailies.ts`, `packages/agent/src/toolsDailies.ts`, `tests/dailies.test.ts`, 94 tools |
| P10 | (capacity phase) | DEFERRED | — |
| P11 | Hard eval + Studio Reel | **PASS (sample-scoped)** | `eval/briefs-v4-hard/results/sample-report.json`, `eval/studio-reel/`, `tools/run-hard-eval.ts`, `tools/gen-studio-reel.ts`; SGS saturation honestly reported |

### End-of-project invariants to re-check before final delivery

- Full `pnpm typecheck && pnpm lint && pnpm test:coverage` green with honest
  coverage actuals (thresholds not lowered).
- Goldens for legacy v2 scenes unchanged unless logged; any change has a
  changelog reason.
- `pnpm audit` clean, plugin sandbox tests green, `git grep -i docker` empty.
- Lipsync closure (0.53 baseline), Bangla lexical coverage (92 hand-verified),
  and synthetic-speech corpus limits remain honestly reported unless genuinely
  fixed.
- SGS baseline before (mean 64.5, 0/12 certified) vs after Studio Reel; SGS is
  a deterministic heuristic rubric with no fabricated human calibration data.

## Phase 0 — Audit & baseline

- Baseline v3.0 re-verified: typecheck/lint green, 243 tests, coverage
  79.02/63.32/78.72/82.5 (stmts/branches/funcs/lines), audit clean.
- `docs/AUDIT_V3.md` re-verified gaps G1–G18 against code (G3 inert AUs, G5
  closure 0.53 FAIL, G11 eval saturation, G12 eval not using full executor,
  G17 post-FX 73% frame cost), plus new gaps A1–A4.
- Deterministic SGS implemented in `packages/agent/src/sgs.ts`, re-exported
  from `packages/eval/src/sgs.ts`, exposed as tool `score_studio_grade`
  (75th tool). 9 weighted dimensions, n/a handling, 60/40 critic overlay,
  calibration helper, cohort summary, certification thresholds (≥85 film,
  ≥92 hero, all applicable sub-scores ≥70, zero QA errors, stable determinism).
- 12-clip Look Reel rendered and committed in `eval/baseline-v3/` with sheets,
  clips, sampled frame hashes, SGS. **Baseline mean SGS 64.5, median 64.1,
  0/12 certified.** Deterministic regeneration verified (manifest/sgs byte
  identical on rerun).
- Render profile `bench/results/render-profile.json` (1080×1920@30, 60 s,
  24 sampled frames + 30-frame encode): eval 49.2 ms, raster 10.1 ms, post-FX
  stack 192.4 ms (73.1%), encode 11.4 ms per frame. Extrapolated sequential
  60 s render 484 s (0.12× realtime) with stack; without post-FX stack 78.3
  ms/frame → 141 s (0.43×). This is a **FAIL vs the ≥3.5× throughput target**
  and identifies the JS bloom/posterize passes as the hot path.
- 100 v3 briefs frozen with SHA-256 manifest in `eval/briefs-v3-frozen/`.

## Phase 1 — Studio Character v2

Delivered:

- New package `@animatic/character`:
  - `schema.ts`: strict zod spec/patch schemas, palette color validation,
    enums for 8 outfits (`shirt, kurta, panjabi, sari, robe, jacket, hoodie,
    dress`), 9 hair styles (`side, tuft, ponytail, bald, hood, bun, curly,
    long, cap`), 10 accessories (`glasses, mustache, beard, earrings, bindi,
    necklace, scarf, turban, watch, apron`), hands (`mitten, five`), 5 builds,
    3 face shapes.
  - `builder.ts`: `buildStudioCharacter`, pure `customizeCharacter`, five-finger
    hand attach/detach (20 finger bones), `summarizeCharacterStyle`. Base
    characters can be humanoid/stickman/blob or the 4 Bangladeshi presets.
  - `looks.ts`: 8 curated looks (haripada-classic, ayesha-teacher,
    rafi-student, nusrat-artist, raja-villain, bua-elder, chhotu-child,
    nadia-street) with planner-readable descriptions and specs.
- Renderer: `packages/render/src/characterLook.ts` adds layered hair
  (bun/curly/long/cap), garment layers (jacket lapels, hoodie hood/pocket/
  strings, panjabi placket, dress sash), head shapes (oval/chamfered square),
  bindi, turban, earrings, necklace, scarf, apron, watch and glove tinting.
  `characterDraw.ts` remains under 400 lines (354). Legacy params take the
  original code path — all 60 legacy golden frame hashes pass unchanged.
- Tools (77 total): `list_character_looks`, `apply_character_look` and
  extended `add_character` (`look`, `outfit`, `hairStyle`, `accessories`,
  `hands`, `gloves`, `face`). Restyling preserves node ids, transforms and
  existing tracks (finger bones do not change role names).
- Determinism bug found and fixed: `springOverrides` in
  `packages/core/src/sceneEval.ts` initialized its checkpoint search with
  `checkpoints[0]` without checking `t <= requested`, so rendering an earlier
  time after a later time returned the later spring state (cache-vs-cold hash
  mismatch on any character with hair springs). Fixed with a proper
  `c.t <= t + 1e-9` filter; regression tests assert out-of-order/replayed
  hashes equal cold hashes.
- Bench: added `skiaDrawStudioChar` case (studio look at 640×360, 488.7 ops/s
  on the 12-core dev machine) and refreshed `bench/results/baseline.json`.
  Existing comparison tolerance remains 25%.

Honest limitations for P1: outfits are still procedural shapes (no cloth
simulation/skinning weights per garment); fingers are a static fanned rest pose
(hand pose names work through the existing rig helpers, not a new flesh-mesh
hand); studio looks are stylistic primitives, not hand-drawn art. SGS
character richness is rubric-based, not a human appeal rating.

## Phase 2 — Look / Light (scene v3 + post-FX fast path)

Delivered:

- **Scene schema v3** (`packages/core/src/schemas.ts`): optional node
  `blendMode` (16 modes incl. `add`), `filter` (`blur`, `brightness`,
  `contrast`, `saturate`, `hueRotate`, `grayscale`, `sepia`, `dropShadow`),
  `mask` (`rect` with `rx`, `ellipse`, `polygon` in node-local coords), shape
  `fillGradient` (`linear`/`radial`, stops, optional from/to/center/radius),
  `light` node (`ambient`/`point`/`spot`, color/intensity/radius/spread/
  direction/softness/mode) and camera `lens` (`vignette`, `dof`, `focusY`,
  `focusRange`, `bloom`, `bloomRadius`). Idempotent non-mutating v1→v2→v3
  migration; new scenes write version 3. Legacy nodes omit new fields and stay
  byte-identical.
- **Evaluator** (`packages/core/src/sceneEval.ts`): `FrameState` gains
  `lights[]` and `lens`; light/lens channels (`<light>.intensity/radius/
  spread/direction/color`, `<camera>.lens.*`) clamp to schema ranges; node look
  props propagate to `FrameNode`; `background.gradientAngle` carried with
  legacy default 90°.
- **Renderer** (`packages/render/src/look.ts`, wired from `canvas.ts`):
  per-node blend/filter/mask inside node save/restore; world-mapped linear/
  radial shape gradients; screen-space camera-aware lights (`screen`/`overlay`/
  `soft-light`/`multiply`); lens DOF (vertical blur mask around focus band),
  bloom (boosted native blur screen-composited) and vignette, applied after
  scene nodes and before overlays/grade/captions. Default 90° background path
  unchanged.
- **Tools (80 total):** `add_light`, `set_camera_lens`, `style_node` in
  `packages/agent/src/toolsLook.ts` with zod validation, undo snapshots and
  structured failures (`DUPLICATE_ID`, `CAMERA_NOT_FOUND`, `NOT_FOUND`,
  `NOT_STYLABLE`, `NOT_SHAPE`, `VALIDATION`). Generated
  `docs/SCHEMA.md`/`docs/CAPABILITIES.md` refreshed.
- **Post-FX optimization** (`packages/render/src/postfx.ts`): bloom blur moved
  to native Skia `ctx.filter=blur(...)`; posterize uses a 256-entry LUT + u32
  pixel loop; bloom threshold/combine use u32 paths on little-endian (scalar
  fallback preserved). Intentional golden updates logged: `D-postfx`
  (`tests/golden60.test.ts`) and `style-neon`
  (`examples/gallery/manifest.json`) because bloom blur kernel moved from JS
  Gaussian to native Skia. Reason recorded in `CHANGELOG.md` and DECISIONS #30.
  No other golden changed.
- **Bench:** new `skiaDrawLookV3` (v3 gradient+blend+filter+mask+light+lens at
  320×180: 606.8 ops/s / 1.648 ms on this 12-core machine) and
  `postfxStackV3` (480×270 bloom+posterize: 140.8 ops/s / 7.104 ms);
  `bench/results/baseline.json` refreshed; compare passes at 25% tolerance.
- **Profile** (`bench/results/render-profile.json`, 1080×1920@30, 60 s, 24
  sampled frames + 30-frame encode): post-FX stack **190.7 → 69.1 ms/frame
  (−64%)**, total **269.0 → 190.4 ms/frame (−29%)**, extrapolated sequential
  60 s **484.3 → 342.6 s**, realtime **0.12× → 0.18×**. Post-FX still 53.9% of
  frame time. Honest **FAIL vs the ≥3.5× throughput target**; no threshold was
  tuned or softened.
- **Tests/verification:** `tests/look.test.ts` adds 13 tests covering v3
  migration/idempotence/validation, lens/light channel eval, blend/filter/
  mask/gradient/background-angle rendering, lights, lens effects, post-FX
  determinism, and tool happy/failure/undo paths. Full gate:
  - `pnpm typecheck` ✓, `pnpm lint` ✓, `pnpm audit` ✓ (0 vulnerabilities;
    Vite in the added web app bumped 7.3.7→7.3.8 for
    GHSA-p4f5-76q4-ffq7), `git grep -i docker` empty ✓.
  - `pnpm test:coverage`: **33 files / 270 tests passed**; coverage
    **80.09% statements / 64.55% branches / 80.06% functions / 83.63% lines**
    (thresholds unchanged).
  - `pnpm gen:schema` idempotent; `docs/SCHEMA.md` shows scene version 3.

Honest limitations for P2: lights are 2D screen-space gradient composites, not
physically simulated or normal-mapped; DOF is a vertical focus-band blur rather
than depth-buffer defocus; lens effects run before overlays/screen-space
captions (captions stay crisp); SVG export does not implement v3 look/light
fields; post-FX throughput still misses the ≥3.5× target (0.18× realtime
sequential) and remains dominated by blur buffer transfer/combine.

## Phase 3 — Craft polish (texture / line / overlap)

Delivered:

- **New package `@animatic/craft`**:
  - `schemas.ts`: strict zod `TextureSchema` (6 kinds, opacity/strength/scale/
    seed/blend/color/angle/density), `LineStyleSchema` (weight/taper/roughness/
    ink/seed), `OverlapOptionsSchema` (omega/damping/lag/suffix/fps) and safe
    parse helpers used at renderer boundaries.
  - `textures.ts` + `noise.ts`: deterministic integer-hash noise and procedural
    RGBA overlays for `paper`, `canvas`, `halftone`, `watercolor`, `grunge` and
    `scanlines` (seed affects all six; no wall clock or mutable global PRNG),
    plus deterministic CPU `applyTextureToRaw` across `normal`, `multiply`,
    `screen`, `overlay` and `soft-light`.
  - `lines.ts`: taper profile, deterministic vertex-anchored edge roughness and
    ribbon outline generation for variable-width open strokes.
  - `overlap.ts`: pure `applyOverlapPolish` second-order damped-spring
    resampler (4 fixed substeps/frame, optional lag) over plain scalar tracks
    whose target ends with the requested suffix (default `.rot`), with a
    bounded settle tail to the authored final key. Clipped, looped, offset and
    time-scaled tracks are skipped; the input scene is never mutated and
    provenance is stored in `style.overlap`.
- **Evaluator/renderer integration** (`packages/core/src/sceneEval.ts`,
  `packages/render/src/craft.ts`, `canvas.ts`, `characterDraw.ts`,
  `characterLook.ts`, `drawHelpers.ts`, `ffmpeg.ts`, `rangeCli.ts`):
  - `FrameState` carries a shallow copy of `scene.style` (optional field; no
    scene schema version bump — scenes stay v3).
  - `renderFrameToCanvas` resolves `style.lines` and `style.texture`. Line
    `weight` scales shape/character stroke widths, `ink` overrides line-colored
    outlines, `roughness` roughens shape strokes and `taper` ribbons open shape
    strokes. Textures are cached (bounded to 8 size/spec variants), composited
    after grade/grain and before screen-space captions, skipped for
    `transparentBg`, and applied once after deferred grade on the motion-blur
    stream/range paths.
  - Legacy scenes/looks without `style.lines`/`style.texture` take the original
    draw path; **all legacy golden tests remain byte-identical** and no golden
    hash update was needed.
- **Tools (83 total):** `set_texture`, `set_line_style` and `polish_overlap` in
  `packages/agent/src/toolsCraft.ts`, registered on the single-source executor
  with zod validation, undo snapshots and structured failures (`VALIDATION`,
  `NO_ROTATION_TRACKS`, `NO_POLISHABLE_TRACKS`). SGS `styleFeatureCount`
  recognizes texture/lines/overlap style metadata. `docs/SCHEMA.md` and
  `docs/CAPABILITIES.md` regenerated.
- **Bench:** added `craftTextureComposite` (480×270 cached paper overlay:
  150.0 ops/s / 6.666 ms), `skiaDrawCraft` (320×180 paper + line polish:
  195.1 ops/s / 5.125 ms) and `overlapPolish` (3 rotation tracks, 2 s @ 24 fps:
  7697.0 ops/s / 0.130 ms) on this 12-core machine; `bench/results/baseline.json`
  refreshed with the 25% regression tolerance unchanged.
- **Tests/verification:** new `tests/craft.test.ts` (13 tests) covers schema
  defaults/validation, all six deterministic texture generators and blend
  modes, roughness/taper/ribbon determinism, overlap purity/lag/settle/skip
  behavior, renderer texture equality to CPU compositing, transparent-output
  skipping, line weight/ink/taper/rough rendering, the deferred-grade
  motion-blur path, and tool happy/failure/undo paths.
  - `pnpm typecheck` ✓, `pnpm lint` ✓, `pnpm test:coverage`: **34 files / 283
    tests passed**; coverage **80.56% statements / 64.88% branches / 80.39%
    functions / 84.13% lines** (thresholds unchanged 77/60/76/80).
  - `pnpm audit` ✓ (0 vulnerabilities), `git grep -i docker` empty ✓.
  - `pnpm gen:schema` idempotent; schema docs list 83 tools.

Honest limitations for P3: texture overlays are screen-space CPU RGBA
composites (≈6.7 ms per 480×270 frame with a warm cached overlay; not
re-profiled at 1080×1920, so the P2 ≥3.5× throughput **FAIL** stands);
roughness/taper apply to shape strokes only (character strokes get weight and
ink); ink overrides line-colored outlines, not accent strokes; overlap polish
handles only plain scalar tracks (default `.rot` suffix), skips
clipped/looped/offset/time-scaled tracks, and replaces authored easing with
dense per-frame spring keys plus a settle tail that can extend the last key up
to 1.5 s past the authored end; SVG export omits craft texture/line fields;
textures and line polish are procedural, not hand-painted artwork.

## Part-Kit Character Studio & 2.5D depth engine (v4 extension integration)

Ported the attached Part-Kit/2.5D extension (which was built on an older
scene-v2 fork) manually onto the current v4 codebase without overwriting P2
look/light or P3 craft changes:

- **Part-Kit Character Studio (`@animatic/character`)**: part schemas
  (`partSchema.ts`: 7 head shapes, 6 nose styles, ears/hair, 6 mouth styles
  with vis9/vis15, 8 hand poses + five-finger/mitten variants, cuffs/sleeves,
  6 foot styles, trouser fits/stances, outfits, palette), `buildPartCharacter`
  / `customizePartCharacter` with idempotent rest-pose baking and FK finger
  bones, and 12 `CHARACTER_TEMPLATES` (Haripada/Ayesha/Rafi/Nusrat and 8 more
  roles). Unknown templates are rejected even when a partial spec is supplied.
- **Part-Kit renderer (`@animatic/render`)**: `partKitDraw.ts` draws heads
  with 2.5D yaw/pitch feature projection, mouths clipped to interior with
  teeth/tongue, parametric hands per pose, trousers/feet aligned to ground,
  and dispatches only when `params.partKit === true`; legacy character params
  keep the original path. The renderer honors P3 craft `weight`/`ink` hooks.
- **2.5D depth engine (`@animatic/core`)**: pure pinhole helpers
  `projectMatrix25D`, `projectPoint25D`, `depthPerspectiveScale`,
  `DEFAULT_FOCAL_LENGTH`; optional node `depth` and camera `yaw`/`pitch`
  without a schema version bump. `sceneEval.ts` projects each rendered leaf
  once from raw parent matrices (fixing double projection in the fork),
  propagates depth through groups, sorts planes back-to-front when
  `style.depth25d` is set, carries `headYaw`/`headPitch`, and preserves P2
  lights/lens/blend/filter/mask. Depth=0 with yaw=pitch=0 returns legacy
  matrices unchanged.
- **Motion & templates (`@animatic/motion`, `@animatic/templates`)**:
  12 `SCENE_ANGLE_PRESETS` + `applySceneAngle` + `animateSceneAngleTracks`,
  `headTurnTracks`, `moveDepthTracks`, and `buildScene25D` with 4
  depth-layered backdrops (`dhaka-riverfront`, `stage-night`, `studio-office`,
  `market-alley`), cast/casting overrides, lip-synced dialogue, multi-shot
  angle transitions, captions, and screen-space titles/subtitles (plates only
  on center-aligned captions).
- **Tools (90 total):** 7 new tools in `packages/agent/src/toolsPartStudio.ts`
  registered on the single executor — `list_part_catalog`,
  `add_part_character`, `edit_character_parts`, `set_scene_angle`,
  `animate_depth_move`, `set_head_angle`, `create_part_scene` — with zod
  validation, undo snapshots and structured failures
  (`TEMPLATE_NOT_FOUND`, `INVALID_PART_SPEC`, `INVALID_PART_PATCH`,
  `ANGLE_NOT_FOUND`, `CHARACTER_NOT_FOUND`, `SCENE25D_BUILD_FAILED`).
  `docs/SCHEMA.md` / `docs/CAPABILITIES.md` regenerated.
- **Bench:** added `projectMatrix25D` (8 depth layers/projection:
  2,930,220 ops/s), `scene25dEval` (depth-sorted eval + yaw/pitch:
  18,971 ops/s), `skiaDrawPartKit` (640×360 Part-Kit character: 571.2 ops/s /
  1.751 ms) on this 12-core machine; `bench/results/baseline.json` refreshed
  (25% regression tolerance unchanged).
- **Tests/verification:** new `tests/partkit25d.test.ts` (16 tests) covers
  schema/enum validation, 12 templates with explicit parts, hand rest-pose/
  idempotence, legs/feet, vis15 mouth pixels, headYaw/headPitch pixels,
  Part-Kit renderer craft weight/ink + identity baseline, 2.5D projection
  identity/scaling, depth sorting, all 12 angle presets, depth walk, all 4
  backdrops, determinism/random-access sampling, strict unknown-template/
  duplicate-id/unknown-speaker rejection, and all 7 tools end-to-end including
  structured failures.
  - `pnpm typecheck` ✓, `pnpm lint` ✓, `pnpm test:coverage`: **35 files / 299
    tests passed**; coverage **80.64% statements / 64.97% branches / 80.58%
    functions / 84.16% lines** (thresholds unchanged 77/60/76/80).
  - `pnpm audit` ✓ (0 vulnerabilities); no Docker files in packages/apps/tools.
  - `pnpm gen:schema` idempotent; schema docs list 90 tools.
  - Legacy goldens unchanged (no golden edits); visual previews checked titles,
    depth scaling/parallax and angle transition.

Honest limitations for Part-Kit/2.5D: it is a procedural pinhole multiplane
system (no WebGL, real 3D meshes, perspective-correct per-pixel texturing or
occlusion between intersecting 3D geometry); characters remain vector
primitives, not painted art; SVG export still lacks v3 look/light and 2.5D
fields; Part-Kit depth moves pair depth perspective with procedural limb
tracks rather than full 3D gait IK; the captured showcase frames are checked
locally only (not an SGS re-certification).

## Phase 4 — Acting v2 (16 metrics + micro-performance)

Delivered:

- **Critic v2 (`packages/acting/src/critic.ts`)**: 16 metrics — the original 8
  (silhouette, emotionClarity, staging, eyeline, spacing, arcs, overlap,
  repetition) plus blinkNaturalness (lognormal interval median/CV), breathLife
  (torso sway std vs ~0.02 rad ideal), gazeLife (gaze path length; exempt when
  a locked dialogue gaze scores eyeline ≥75), auCoverage (expressively
  animated AU channels), gestureCoverage (role-bone rotation-track share),
  expressionDynamics (AU-vector delta band), headLife (head amplitude +
  jitter reversals), mouthLife (jaw activity inside dialogue windows). Scores
  are log-scale closeness to natural bands with issue codes AC009–AC016;
  weights rebalanced to sum 1.0, legacy metric names preserved.
- **Micro-performance generator (`packages/acting/src/micro.ts`)**: seeded,
  deterministic; lognormal blinks (shifted into the window), additive
  breath/head/hips/arm/hand-settle bone sway resolved through rig *roles*
  (`resolveMicroBones` — renamed/autorig bones work, standard names only for
  role-less calls), zero-valued additive endpoints so the layer composes over
  authored actions without held offsets, gaze drift or explicit normalized
  targets, optional `EMOTIONS16` hold with subtext tell, thought beats during
  dialogue pauses (`dialoguePauses`, with the "upcoming holds initial" leak
  guarded by a leading zero key).
- **AU/repair consolidation**: `repairActing` re-emits emotion via
  `emotionTracks3` (all 16 emotions; the motion-layer helper threw on
  proud/mischievous/serious/calm), gains an optional micro-performance layer,
  and shares `gazeNormAt` with the tool layer. `emotionTracks3` now applies
  `intensity` to AU-map inputs as well as named emotions (previously ignored
  for maps).
- **Tools (91 total):** `add_micro_performance` in
  `packages/agent/src/toolsPipeline.ts` (zod validation, undo snapshot,
  `EMOTION_NOT_FOUND`/`NOT_FOUND` structured failures, gaze policy:
  target locks, existing authored gaze kept, else drift). `score_acting`
  description updated to 16 metrics; `repair_acting` gains
  `microPerformance`/`microIntensity`/`seed`. `docs/SCHEMA.md`,
  `docs/CAPABILITIES.md`, `docs/tools.json` regenerated; Studio web directory
  updated to 91 tools.
- **Bench:** `microPerformanceGen` (6 s @30 fps generation: 4,974 ops/s /
  0.201 ms) and `actingScore16` (16-metric scoring of a 6 s scene: 22.9 ops/s /
  43.6 ms — the critic re-renders sampled frames, so it is a diagnostic, not a
  per-frame path); `bench/results/baseline.json` refreshed.
- **Tests/verification:**
  - `pnpm typecheck` ✓, `pnpm lint` ✓ (only warnings are in the untracked
    local `projects/night-ocean-borrowed-sky/` render project, not committed),
    `pnpm test:coverage`: **36 files / 311 tests passed**; coverage
    **80.93% statements / 65.58% branches / 80.93% functions / 84.39% lines**
    (thresholds unchanged 77/60/76/80).
  - `pnpm gen:schema` regenerates SCHEMA/CAPABILITIES/tools.json at 91 tools
    (109 sections); `pnpm web:bundle` deterministic across double runs and
    excludes project/eval render outputs; legacy goldens unchanged (golden and
    gallery suites green with no hash updates).
- **Lip-sync closure spike (measured, partially fixed)**: baseline synthetic
  corpus (12 EN + 12 BN lines, `formantSynthesize` seed 5 + TranscriptAligner)
  closureAccuracy was 0.525 (42/80) at the 72 ms anticipation default; probing
  anticipation 40–80 ms showed MBP segments shifted too early missed truth
  midpoints (40 ms → 0.762, flicker unchanged). Keeping 72 ms anticipation,
  widening the guaranteed MBP minimum duration 70 → 110 ms
  (`packages/lipsync/src/coarticulation.ts`) lifts closure to **0.775
  (62/80)** with vowel accuracy unchanged (0.444 both) and flicker unchanged
  (max 7.4/s). Still below the 0.95 spec target — reported as PARTIAL, not
  fixed. A unit test locks the ≥110 ms guarantee; goldens unchanged (gallery
  scenes bake tracks directly).
- **Craft texture fast path**: `applyTextureToRaw` loop unrolled with blend
  mode hoisted (identical arithmetic) — byte-identical output verified across
  all 5 blend modes at 480×270 and 1080×1920, 1.14–1.67× faster;
  `craftTextureComposite` bench 150.0 → 191.4 ops/s (6.67 → 5.23 ms).
- **Perf re-profile** (`bench/results/render-profile.json`, 1080×1920@30,
  60 s): total **185.5 ms/frame** (eval 54.6, raster 17.1, postfxGrade 33.0,
  postfxStack 67.9, encode 12.8); extrapolated sequential 60 s ≈ 334 s =
  **0.18× realtime — the ≥3.5× target still FAILs** (unchanged within noise vs
  P2's 190.4 ms). Craft paper composite at delivery res measured separately:
  ~103 ms/frame warm before the fast path (~84–96 ms after, by mode) — i.e.
  textures roughly add 50% to a delivery-res frame; moving texture/post-FX
  work off the CPU pixel loop remains P9 prerequisite work.
- **Hard eval prep**: 300 deterministic hard briefs (10 categories × 30:
  dialogue-duel, depth-walk-2.5d, vertical-hook, bangla-dialogue,
  crowd-staging, product-spot, chase-locomotion, explainer-reveal,
  comedy-subtext, night-look) generated by `tools/gen-hard-briefs.ts` and
  frozen in `eval/briefs-v4-hard/` with a verified SHA-256 manifest. Briefs
  are template-generated variants (like the v3 suite) aimed at harder axes;
  the full eval render remains P11 work, not claimed here.

Honest limitations for P4: the 8 new life metrics are deterministic heuristics
against natural-band ideals (lognormal blink median 3.2 s, breath std
~0.02 rad, etc.), not human-calibrated ratings; `actingScore16` costs
~44 ms/scene so it is unsuitable per-frame; micro-performance gaze drift is
seeded wander, not semantic eyeline acting (locked/authored gaze always wins);
closure 0.78 (synthetic corpus) is still below the 0.95 target and says
nothing about real-speech alignment.

## Voice — Kokoro link (post-P4)

The user's locally installed **Kokoro-82M (kokoro-onnx 0.6.1)** is now the
primary dialogue voice engine:

- **Bridge**: `packages/lipsync/src/kokoro_tts.py` (text file → 24 kHz PCM16
  WAV, silence-trimmed) invoked through the existing `LocalCommandTTSAdapter`
  seam by `KokoroTTSAdapter` (`packages/lipsync/src/kokoro.ts`). Manual proof:
  one English line synthesized in ~1.8 s wall including model load.
- **Install auto-discovery**: `~/.faceless-shorts/venv/bin/python` +
  `~/.faceless-shorts/kokoro/kokoro-v1.0.onnx` + `voices-v1.0.bin`, all
  overridable via `ANIMATIC_KOKORO_PYTHON/_MODEL/_VOICES/_BRIDGE`;
  `ANIMATIC_KOKORO_VOICE` sets the default voice.
- **`add_dialogue` engine selection**: `engine:"auto"` (default) uses Kokoro
  when installed for a supported language, else formant synth; explicit
  `engine:"kokoro"` fails structured (`KOKORO_UNAVAILABLE` /
  `KOKORO_UNSUPPORTED_LANG` / `KOKORO_FAILED`) instead of silently degrading.
  Results report `engine`/`voice`/`lang`/`fallbackReason`. Lines are
  content-cached in `.animatic-audio/kokoro-<hash>.wav`.
- **Language honesty**: Kokoro v1.0 voices cover en-us/en-gb/hi/es/fr/it/ja/
  pt/zh (54 voices) but **no Bengali** — Bangla dialogue automatically stays
  on the formant synth + G2P packs.
- **Measured smoke** (executor E2E): English line → `engine:"kokoro"`,
  voice `af_heart`, cached wav, lip-sync tracks emitted; Bangla line →
  `engine:"formant"` with recorded reason; forced Kokoro on Bangla →
  `KOKORO_UNSUPPORTED_LANG`. `run_lipsync_qa` on the Kokoro line flags a
  100 ms mouth-offset (>90 ms gate): natural-speech alignment via
  TranscriptAligner is less exact than on formant audio — expected, tracked
  honestly rather than tuned away.
- **Gate for this link**: `pnpm typecheck`/`pnpm lint` clean;
  `pnpm test:coverage` **37 files / 320 tests passed**, coverage
  **81.08% statements / 65.75% branches / 81.11% functions / 84.57% lines**
  (thresholds unchanged); schema regenerated (91 tools, `add_dialogue`
  description/schema updated).

## Phase 5 — Closure + voice adapters

Delivered:

- **Closure tuning (measured)**: MBP minimum duration probed at 110/130/150/180 ms
  (forward widening) and centered widening at 110 ms, on the 24-line EN+BN
  synthetic corpus (`formantSynthesize` seed 5 + TranscriptAligner):
  closureAccuracy 110 ms → 0.775 (vowel 0.444, closed-on-speech 12.4%);
  130 ms → 0.887 (0.440); **150 ms → 0.912 (0.440, 14.9%) — adopted**;
  180 ms → 0.988 (0.433, 17.7%) — rejected as metric-chasing (mouth held shut);
  centered widening → 0.738 — rejected (worse). Flicker unchanged at 7.4/s max.
  Closure is still below the 0.95 spec target at the balanced setting, and
  the synthetic corpus says nothing about real-speech alignment — PARTIAL.
- **Voice adapter registry (`packages/lipsync/src/voices.ts`)**: `formant`
  (built-in, 12 G2P packs incl. bn), `kokoro` (54 voices, local install
  detection), `local-command` (`ANIMATIC_TTS_COMMAND` template),
  `http` (`ANIMATIC_TTS_URL`), `elevenlabs` (key-presence only; supports bn
  via eleven_v3 but is paid/cloud and never auto-selected).
  `listVoiceAdapters()` reports availability/langs/voices without ever
  returning secret values; `getVoiceAdapter()` returns null when unavailable
  and throws on unknown names.
- **`add_dialogue` generalization**: `engine` accepts the registered adapter
  names; explicit local-command/http/elevenlabs synthesize through the same
  caching + lip-sync path, failing as `VOICE_ADAPTER_UNAVAILABLE` /
  `VOICE_ADAPTER_FAILED`. Auto remains Kokoro-if-available else formant.
- **Tool (92 total):** `list_voices` in `toolsPipeline.ts` (planner-readable,
  optional engine filter, zod-validated). Schema docs regenerated; Studio web
  directory updated to 92 tools.
- **Tests:** registry availability matrix (incl. secret non-leakage),
  `getVoiceAdapter` null/throw contract, `list_voices` happy/filter/validation,
  `local-command` end-to-end via a fake command (unavailable error, then works
  with `ANIMATIC_TTS_COMMAND`), MBP ≥150 ms unit lock. Intentional golden
  updates: `explainer`, `story-short` and `tutorial` template hashes (their
  dialogue is coarticulated at fill time, so the MBP150 boundary shift changes
  the mid-frame viseme; the other 10 templates are byte-identical) — logged in
  `fill.ts` and CHANGELOG. Gate: `pnpm typecheck`/`pnpm lint` clean;
  `pnpm test:coverage` **37 files / 324 tests passed**, coverage
  **81.08% statements / 65.79% branches / 81.13% functions / 84.56% lines**
  (thresholds unchanged); schema regenerated at 92 tools.

Honest limitations for P5: closure gains are measured only on synthetic
formant audio (real-speech aligner error dominates in practice); ElevenLabs
and HTTP adapters are untested against live services (no keys/network in CI —
unit-tested via availability/factory logic only); the 0.95 closure target
remains unmet at perceptually balanced settings.

## Phase 6 — Shot grammar + animatic gate

Delivered:

- **New package `@animatic/cinematic`** (`packages/cinematic/src/shots.ts`):
  deterministic `planShots(spec)` — cuts at dialogue boundaries/beats,
  sub-`minShotSec` segments coalesced into neighbours (insert beats exempt),
  speaker `medium`, long-take (≥3.2 s) push-in to `close-up` at 55%, short
  answer-after-other-speaker as `close-up` reaction, line-free `wide` /
  `two-shot`, explicit `insert` beats. Camera framing from subject heights
  (per-kind frame-height fractions, clamped zoom/centre) emitted as
  `camera.x/y/zoom` tracks with one-frame hard cuts at boundaries, plus
  `shot-N-<kind>` markers.
- **Animatic gate `evaluateAnimaticGate`**: SG001 dialogue coverage
  (interval-based — a line may span a medium→close-up push-in), SG002 minimum
  shot durations, SG003 tiling, SG004 wrong-focal framing warnings, SG005
  camera bounds, SG006 over-long holds. `pass` = no errors.
- **Tool (93 total):** `plan_shots` (`toolsCinematic.ts`, registered in
  `registerAllTools`) derives subjects/lines from the current scene, dry-runs
  by default, and with `apply:true` appends camera tracks + markers only when
  the gate passes (undoable snapshot; `NO_SUBJECTS` structured failure on
  character-less scenes).
- **Bench:** `cinematicPlan` (12 s two-character scene: 69,941 ops/s /
  0.014 ms); baseline refreshed.
- **Tests:** tiling invariant, speaker framing, long-take split, reaction
  close-up, one-frame cut keys, determinism, gate pass on planned shots,
  SG001 failure on tampered framing, SG003 on gappy timelines, tool
  dry-run/apply/`NO_SUBJECTS`. Two grammar bugs were caught by the gate during
  development and fixed (leading short segment coalescing; single-shot
  coverage semantics). Gate: `pnpm typecheck`/`pnpm lint` clean;
  `pnpm test:coverage` **38 files / 330 tests passed**, coverage
  **81.12% statements / 65.83% branches / 81.06% functions / 84.63% lines**
  (thresholds unchanged); schema regenerated at 93 tools.

Honest limitations for P6: the grammar is a deterministic heuristic over
ground-point subject specs (no per-frame subject tracking, no 180°-line
crossing simulation with animated subjects, no lens/focal modelling beyond
zoom); `over-shoulder` exists as a kind/camera rule but the planner does not
auto-select it (insert/wide beats can force framing via beats in the library
API); gate checks are structural, not aesthetic — a passing plan can still be
a dull edit.

## Phase 9 — Dailies / studio orchestration

Delivered:

- **`runDailies` library** (`packages/agent/src/dailies.ts`): batch QC over
  scene files and/or the current project scene. Per take: lint (errors/
  warnings), Studio Grade Score + certification flags, low-res preview MP4
  (`renderVideo`, veryfast) and a 3-frame contact sheet when previews are on.
  Verdicts: `select` (clean + SGS ≥85/certified), `review` (clean + ≥
  `minScore`), `fix` (lint errors, below minimum, or render failure),
  `error` (unloadable take — reported, batch continues). Outputs
  `dailies-report.json` and a self-contained `index.html` review page
  (verdict pills, scores, inline video/sheet previews) in `outDir`.
- **Tool (94 total):** `run_dailies` (`toolsDailies.ts`) with
  scenes/outDir/width/height/fps/minScore/renderPreviews inputs; empty scene
  list falls back to the current project scene; `scenes: []` is a validation
  error. Read-only w.r.t. the project scene (no snapshot needed).
- **Tests:** 3-take batch (good take gets MP4+sheet+select/review verdict,
  truncated-duration take gets `fix` via av-length-mismatch, missing file
  gets `error` without sinking the batch), current-scene no-render mode,
  report/index artifacts verified on disk, empty-list validation.

Honest limitations for P9: takes render sequentially in-process (no farm
parallelism across takes yet — `render_farm` remains the single-scene
parallel path); verdict thresholds (85/minScore) are heuristics over the
deterministic SGS, not human dailies judgment; preview renders use the
scene's own relative audio paths resolved against the workDir. Gate:
  `pnpm typecheck`/`pnpm lint` clean; `pnpm test:coverage` **39 files / 333
  tests passed**, coverage **81.35% statements / 66.01% branches / 81.28%
  functions / 84.86% lines** (thresholds unchanged; one full-suite attempt
  failed on a `/tmp`-full farm EPIPE — environmental, passed after cleanup).
  Schema regenerated at 94 tools.

## Phase 11 — Hard eval + Studio Reel

Delivered (sample-scoped, honestly bounded):

- **Hard eval sample**: `tools/run-hard-eval.ts` ran a stratified sample of the
  frozen 300 briefs (first 3 per category, 30 total; formant voice pinned for
  determinism) through the heuristic planner + `scoreScene`:
  **30/30 passed, mean score 99.3** (every category ≥99.0; recurring
  `limb-lock` notes ×57 do not move the score). Finding: the `scoreScene`
  heuristic saturates even on hard briefs, so a full 300-brief run (~30 min)
  would only re-measure the same ceiling — the discriminating metric would
  need SGS/render-based scoring, left as future work. Report:
  `eval/briefs-v4-hard/results/sample-report.json`. `loadBriefs` now skips
  frozen-suite `manifest.json` files (+ unit test).
- **Studio Reel** (`tools/gen-studio-reel.ts` → `eval/studio-reel/`): 12 clips
  rebuilt at the baseline's exact raster points (480×270@24) with v4 features
  — Kokoro auto dialogue (EN), 16-emotion Bangla lines, micro-performance,
  `plan_shots` camera planning, scene-v3 light/lens, craft texture, overlap
  polish. MP4s + contact sheets + per-clip frame hashes + SGS, concatenated
  `reel.mp4` (236 KB; total 1.2 MB). **Mean SGS 63.4, median 64.7, 0/12
  certified** vs the v3 Look Reel baseline (mean 64.5, 0/12): the v4 feature
  set does **not** raise the deterministic SGS heuristic on these fixed
  concepts — reported as-is, no threshold touched. SGS remains an uncalibrated
  rubric; the reel's value is visual regression coverage, not score inflation.

## Phase 7 — Capacity: SVG export parity (core)

Scoped at execution time from the carried P2/P3 limitation ("SVG export lacks
v3 look/light and craft fields"), implemented for shapes in
`packages/render/src/svg.ts`:

- `fillGradient` → `<linearGradient>`/`<radialGradient>` with
  `gradientUnits="userSpaceOnUse"`, using the same geometry defaults and
  node-matrix mapping as the canvas renderer (`look.ts`): linear from bbox
  min→max (or explicit from/to), radial centre/radius (explicit radius scaled
  by node matrix scale).
- `blendMode` → CSS `mix-blend-mode` for the modes CSS supports
  (`add` has no CSS equivalent and is omitted — documented in code).
- Node `filter.blur` → `<filter><feGaussianBlur stdDeviation="blur/2">`
  (CSS blur radius ≈ 2σ) with an expanded filter region.
- Deterministic per-render def ids (same scene ⇒ byte-identical SVG);
  legacy flat shapes unchanged (no defs/extra attrs).
- Tests (`tests/svg-parity.test.ts`): linear/radial gradient emission with
  mapped geometry, blend+blur attrs, byte-identical re-render, legacy shape
  regression.

Still omitted from SVG export (honest remainder): node masks, lights, lens
effects, craft texture/line style, character-node blend/filter (shapes only
in this phase), and 2.5D-specific fields beyond what the evaluator already
bakes into `pointsWorld`/matrices.

## Phase 8 — Capacity: perf guard (core)

Scoped at execution time from the carried perf FAIL (P2 ≥3.5× realtime target
unmet; craft texture cost at delivery res unmeasured in bench):

- **Delivery-res bench case** `craftTextureDelivery`: 1080×1920 paper overlay
  composite (warm cache) measured at **87.8 ms/op** on this machine — i.e.
  craft texture alone adds ~47% to a 185 ms delivery-res frame. Tracked in
  `bench/results/baseline.json` (refreshed; local compare at 25% tolerance:
  no regressions).
- **CI regression guard**: `pnpm bench:compare`
  (`tools/run-bench.ts --compare --tolerance 0.35`, new `--tolerance` flag;
  35% in CI absorbs shared-runner variance, 25% locally by default) now runs
  in `.github/workflows/ci.yml` after the test/audit steps.
- `package.json` gains `bench` / `bench:compare` scripts.

Honest remainder: this phase adds measurement/guard capacity, not speed —
the P4 profile still stands (185.5 ms/frame, 0.18× realtime sequential vs
the 3.5× target: **FAIL**, unchanged). Moving post-FX/texture off the CPU
pixel loops remains the open perf work.

## Known issues carried into P10 (capacity phase)

- Post-FX stack still dominates base frame time (67.9 ms of 185.5 ms in the
  P4 re-profile; postfx incl. grade 100.9 ms = 54%); the ≥3.5× realtime
  target is not met (0.18× sequential). Craft textures add a CPU screen-space
  composite on top (~84–103 ms per 1080×1920 frame warm, blend-dependent,
  after the P4 fast path). Next perf work should keep optimizing or move work
  into the pipeline/farm and profile at delivery resolution.
- SVG export lacks v3 look/light filters, lights, lens and gradient fills, and
  omits craft texture/line fields.
- Craft scope limits: character line polish supports weight/ink only; overlap
  polish only rewrites plain scalar rotation tracks and may append a settle
  tail; texture overlays are screen-space composites (not per-node materials).
- Lipsync closure improved 0.53 → 0.78 on the synthetic corpus in P4 but
  remains below the 0.95 target; real-speech corpus, neural aligner adapter,
  and hand-verified Bangla lexicon coverage remain from v3 unless later
  phases address them.
