# Animatic v3.0 Audit (v4 Phase 0 baseline)

Commit audited: `dd106b1` (v3.0 hardening). Method: code inspection of
`packages/*/src`, re-run of `pnpm typecheck`, `pnpm lint`, `pnpm test:coverage`,
plus generated baselines committed under `eval/baseline-v3/` and
`bench/results/render-profile.json`.

## 1. Baseline gates (re-measured before any v4 change)

| Gate | Command | Measured |
|---|---|---|
| Typecheck | `pnpm typecheck` | PASS (0 errors) |
| Lint | `pnpm lint` | PASS (0 warnings/errors) |
| Tests | `pnpm test:coverage` | PASS — 243 tests / 30 files (baseline before v4 additions) |
| Coverage | v8 summary | statements 79.02%, branches 63.32%, functions 78.72%, lines 82.5% (thresholds 77/60/76/80) |
| Schema docs | `pnpm gen:schema` | idempotent, 74 tools / scene v2 before v4 |
| Audit | `pnpm audit --audit-level high` | 0 advisories (v3.0 final) |
| Determinism | golden/gallery tests | 0 violations; core has no `Math.random` or `Date.now` (eval harness timing only) |

## 2. v4 Look Reel baseline (`eval/baseline-v3/`)

12 fixed clips built through the real tool executor and rendered at 480×270
24 fps (software libx264, no loudnorm) by `tools/gen-look-reel.ts`:
stickman walk, Bangla dialogue, 3-character crowd, run+jump, sad close-up,
comedic take, dance, dramatic push-in, night scene, rain, two-character
handshake, prop pick-up/throw. Artifacts: `clips/*.mp4`, `sheets/*.png`,
per-clip sampled frame SHA-256 hashes, SGS report and suggestions in
`manifest.json` / `sgs.json`.

**Baseline SGS: mean 64.5, median 64.1, certified 0/12.** Per-dimension means
come from `sgs.json`; dimensions without applicable content (e.g. lip-sync
on silent clips, sound on clips without audio) are recorded as `null` /
`n/a` and excluded from the weighted mean. No clip reaches 85; every clip
fails film certification, which is the honest starting point.

## 3. Gap table (re-verified against code, correcting v3 claims)

| ID | Area | Verified finding (evidence) | v4 target | Status at v3 |
|---|---|---|---|---|
| G1 | Look / light | Scene schema is v2 (`CURRENT_SCENE_VERSION = 2`); renderer fills are flat colours only; background supports a vertical two-stop gradient; no scene lights, masks, per-node filters, blend modes, shape gradients, or camera lens/DOF primitives (`packages/core/src/schemas.ts`, `packages/render/src/canvas.ts:27-120`). Post-FX stack (bloom/posterize/etc) exists but is expensive (see G17). | Scene v3 look nodes + renderer support | Missing |
| G2 | Character range | Only 3 procedural kinds (stickman/blob/humanoid) plus 4 Bangladeshi presets; one 16-bone skeleton + optional 3-bone hair spring; face uses single mouth-set/eye-style (`packages/rig/src/characters.ts:6-120`, `packages/assets/src/characters.ts`). | Studio character builder v2 (styling/proportions/layers) | Partial (basic) |
| G3 | Inert AUs | 25 AUs defined, but renderer `characterDraw.ts` reads only 9 AU channels (`browInner/browLower/browOuter/cheekRaise/eyeWide/lidOpen/noseWrinkle/pupil/squint`); the rest (mouth corners, lip press/pucker, dimple, tongue, jawSide, chinRaise, etc.) affect tracks/critics but not pixels. Confirmed by `docs/KNOWN_LIMITATIONS_V3.md`. | Draw all facial AUs / expressive face | **Gap (confirmed)** |
| G4 | Acting | 8-metric acting critic (`packages/acting/src/critic.ts`), 16 emotions, subtext, thought beats, blink lognormal model, grips/speech acts. No 16-metric extended performance critic; no micro-expression/idle-life generator beyond gait/emotion/gaze/blink tracks. | 16-metric critic + performance generator | Partial |
| G5 | Lip-sync closure | Bilabial closure accuracy 0.53 vs 0.95 target (v3 report, FAIL; unchanged). | Raise closure or report honest measured value | **FAIL carried** |
| G6 | Lip-sync corpus | Corpus medians (22–46 ms) measured against in-repo formant synth ground truth; no real-speech validation shipped (`KNOWN_LIMITATIONS_V3.md`). | Real-speech corpus adapter/honnet labelling | Partial (synthetic only) |
| G7 | Aligner adapters | `AlignerAdapter` contract + content-hashed `ArtifactStore` + replay exist; no neural aligner adapter in-tree (`packages/lipsync/src/aligners.ts`, `artifacts.ts`). TTS adapters do exist (`LocalCommand`, `Http`, `ElevenLabs`) in `packages/lipsync/src/tts.ts`. | Cached/replayable adapter path documented/tested | Partial |
| G8 | Bangla lexicon | 92 hand-verified words (100%) + 1024 generated combinations (100%) vs ≥1000 hand-verified target (v3 report). | Keep honest, extend if capacity | Partial |
| G9 | Motion-NL | Rule parser covers controlled grammar; 158 verbs; hard-prompt metric (≥70% after ≤2 repairs) not separately gated — 94/100 clean mixed suite (`KNOWN_LIMITATIONS_V3.md`). | Maintain; add hard cases in P11 if capacity | Partial |
| G10 | Shot grammar / continuity | Camera helpers incl. `ruleOfThirdsFrame`, `overTheShoulderFrame`, `check180Rule` exist in `packages/motion/src/camera2.ts`, but `check180Rule` is used only in tests; no shot-grammar QA tool, no 12-rule gate, no animatic gate (only `lint_scene` / `score_acting`). | `packages/cinema` + tools + tests | Missing |
| G11 | Eval saturation | `eval/results/report.json`: 100/100 pass, mean 99.18, only issue code `limb-lock`; 82/100 score 100. Heuristic planner, one iteration, thresholds trivial (`packages/eval/src/index.ts`). | Hard eval suite (300 briefs) + SGS-based scoring | **Saturated** |
| G12 | Eval tool surface | `runEval` builds `createExecutor(work)` (base executor), not the unified `createFullExecutor`; v3/v4 tools are not exercised by eval (`packages/eval/src/index.ts:4,38`). | Point hard eval at full executor | **Gap (new)** |
| G13 | Studio Grade Score | No SGS implementation, weights, certification or actionable grade report in v3. | `packages/eval/src/sgs.ts` + `score_studio_grade` tool | Missing |
| G14 | Visual baseline reel | No fixed look reel or visual regression hashes/sheets for representative clips; goldens cover only 6 synthetic scenes (`tests/golden60.test.ts`). | 12-clip Look Reel baseline (done in P0) | Missing |
| G15 | Autorig | Classic CV segmentation + template fitting only; no neural segmenter/inpainter; skinning/mesh stage not implemented (`KNOWN_LIMITATIONS_V3.md`, `packages/autorig`). | Untouched unless capacity | Partial |
| G16 | Scaled acceptance | Batch tested at 24 rows (spec 500) with simulated kill/resume; farm tested at 60 s / 8 ranges (spec 5 min). | Untouched unless capacity | Partial |
| G17 | Render throughput | Phase 0 profile (`bench/results/render-profile.json`, 1080×1920@30, 24 sampled frames): eval 49 ms, raster 10 ms, post-FX stack 190 ms, encode 11 ms per frame. Sequential realtime factor 0.12× with stack, 0.43× without stack; post-FX stack is **73% of frame time** (bloom/posterize JS passes). v3 report's 4-worker 1.67× is below the 3.5× target. | Optimize post-FX hot path; measure again | **FAIL vs ≥3.5×** |
| G18 | Studio / localize / publish | Studio collab is last-writer-wins with in-memory snapshots (512 cap), not persisted; localize default translator is identity unless adapter supplied; publish upload is a dry-run adapter interface only (`KNOWN_LIMITATIONS_V3.md`). | Dailies orchestration (P9); keep honest | Partial |

### Newly observed gaps (not in v3 report)

- **A1** `packages/eval` is 85 lines and has no calibration set/anchors; `scoreScene` is the only metric, no critic panel or human anchors (`eval/` has briefs/results only).
- **A2** `packages/bench` macro bench renders only a 640×360 text scene with no characters/postfx/encode (`packages/bench/src/index.ts:80-105`) — does not catch the post-FX hotspot above.
- **A3** Coverage claims drift: `docs/DECISIONS.md` #17 cites a 90% line gate, while `vitest.config.ts` thresholds are 77/60/76/80 and measured lines are 82.5% (baseline); v4 should keep thresholds honest and report actuals.
- **A4** Scenario/acceptance clips exist in `examples/out_v3/` but no deterministic per-clip manifest with hashes + quality scores existed before P0.

## 4. Phase 0 deliverables (this commit)

1. `packages/agent/src/sgs.ts` — deterministic SGS (9 weighted dimensions,
   QA + determinism checks, certification, actionable suggestions, critic
   overlay blending 60/40, linear calibration helper, cohort summary).
2. `score_studio_grade` tool (75th tool) with zod validation, happy/failure
   tests in `tests/sgs.test.ts`; `packages/eval/src/sgs.ts` re-export.
3. `eval/baseline-v3/` — 12 rendered clips, 12 contact sheets, sampled frame
   hashes, SGS baseline (mean 64.5, certified 0/12) generated by
   `tools/gen-look-reel.ts`.
4. `bench/results/render-profile.json` — per-stage 60 s Short profile
   (`tools/profile-render.ts`), identifying post-FX as the dominant cost.
5. `eval/briefs-v3-frozen/` — 100 v3 briefs frozen with SHA-256 manifest;
   regression-only from here (new Hard Eval belongs in `eval/briefs-v4/`).

## 5. Phase 0 gate

| Criterion | Result |
|---|---|
| Audit doc merged, gaps verified/corrected | PASS (`docs/AUDIT_V3.md`) |
| Baseline Look Reel + SGS baseline committed | PASS (12/12 clips, mean 64.5, 0 certified) |
| Renderer profile baseline recorded | PASS (post-FX hotspot 73% documented) |
| v3 briefs frozen | PASS (100 briefs + manifest) |
| Typecheck / lint / tests | PASS (see V4_REPORT gate table) |

Known limitation of P0 baseline: SGS is a deterministic heuristic rubric; no
human calibration anchors exist yet (calibration helper is present, anchors
pending), and real-speech lip-sync remains unvalidated (carried G5/G6).
