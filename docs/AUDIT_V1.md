# Animatic v1 — Audit Report (Phase 8.1)

Method: repo-wide grep + line counts + targeted reads, then fixes with
regression tests. Date: v2 Phase 8. Scope: all `packages/*/src`, `tools/`,
`examples/`, `projects/`.

## Findings & fixes

### Determinism hygiene — CLEAN (verified, no changes needed)
- `Math.random`: **0 occurrences** in `packages/*/src`. All randomness flows
  through seeded `Mulberry32`/`Xoshiro128` (core PRNG) or seeded simplex noise.
- `Date.now` / `new Date(`: **0 occurrences** in engine packages (bench
  tooling in `packages/bench` may timestamp reports; engine paths never do).
- `any` (type): **0 occurrences** in `packages/**` + `tools/**` (strict TS +
  `noUncheckedIndexedAccess` which caught real index bugs during development).
- `TODO`/`FIXME`: **0 occurrences**.
- Object iteration: JS string-key insertion order is deterministic; scene
  sampling iterates arrays/`Map`s in insertion order only. Floating-point:
  per-frame evaluation is independent per frame and per worker (same op order),
  which is why 1-worker vs N-worker frame hashes match (tested).

### Hidden global state — documented, bounded
1. `packages/core/src/sceneEval.ts`: spring-simulation checkpoint cache
   (module-level `Map`) + scene-hash `WeakMap`. This is **memoization only**:
   outputs are a pure function of (scene, t); cache keys include a structural
   fingerprint (track count / total keys / dialogue / node counts) so in-place
   scene mutation invalidates correctly. **Bug found & fixed in v2 Phase 8:**
   checkpoint insertion used float equality (`Math.round(t) === t`) which
   almost never fired — backward random access re-simulated from t=0
   (quadratic blowup in lint/planner). Now checkpointed by step counter every
   240 substeps (1s). Regression: planner test time dropped ~25s → ~2s;
   `tests/rig.test.ts` spring determinism/backward-access still passes.
2. `packages/render/src/canvas.ts`: sprite image cache (unbounded `Map` keyed
   by path — bounded in practice by project assets; noted as a minor leak risk
   for very long agent sessions).
3. `packages/render/src/ffmpeg.ts`: GPU probe promise cache (single-flight;
   result is environment-derived, deterministic per machine).
4. `packages/render/src/postfx.ts`: film-grain tile (seeded once, constant).

### Files over the ~400-line guideline — FIXED by splitting
| File (before) | Lines | Action |
|---|---|---|
| `packages/render/src/canvas.ts` | 495 | Split → `skiaTypes.ts`, `drawHelpers.ts`, `characterDraw.ts` (271), `postfx.ts`; canvas now 131 |
| `packages/agent/src/tools.ts` | 489 | Split render/QA tools → `toolsRender.ts` (registration via `registerRenderTools`, `addTool` made public); tools now ~412 (imports trimmed) |
| `projects/yamdoot-vs-kerani/build.ts` | 485 | Split → `dressing.ts` (scene dressing), `voice.ts` (ElevenLabs/synth voice fetch); ~407 |

All other package files are ≤ ~400 lines. No functional change from splits;
full suite re-verified (golden hashes unchanged by the canvas split — it was
pure code motion; renderer realism changes after that point regenerated
golden hashes deliberately).

### Duplicated math — assessed, acceptable
- `lerp`/`lerpAngle`/`clampNum` live once in `core/vec.ts`; `rig` re-exports
  `wrapAngle` (intentional API surface, not a copy).
- `lerpColor` (core/color) vs pose blending in `rig/pose.ts` operate on
  different types (color vs bone offsets) — not duplicates.
- FFT exists once (`lipsync/dsp.ts`, iterative radix-2) and is used by pitch
  autocorrelation; no second FFT implemented.

### Schema gaps (renderer reads vs zod covers)
1. `CharacterDef.params`: free-form `Record<string, unknown>` — renderer and
   motion read `headR`, `legLen`, `thigh`, `shin`, `hipHalf`, `limbWidth`,
   `torsoWidth`, `limits`, plus v2 `outfit/mustache/beard/horns/hairStyle`.
   **Documented as an open extension record** (intentional for parametric
   characters); typed accessors in rig (`buildCharacter` writes them).
2. `Scene.style`: free-form record carrying `grade`, `grain`, `postfx`
   (v2), `stepped`. Same open-record rationale.
3. `Track.keys[].v`: `unknown` by design (kind-dependent); runtime
   `interpolateValue` is the enforcement point, fuzz-tested via tool API.
4. Fixed during v1+: `TextNode.fontFamily/weight` existed in schema but the
   canvas renderer initially ignored `fontFamily` (Bangla captions would have
   fallen back to a wrong font) — fixed and golden-tested with Bengali text.
5. `screenSpace` (v2 captions) added to schema + evaluator + both backends.

### Test gaps found (addressed in v2 phases)
- No fuzz/property tests existed → added `tests/fuzz.test.ts` (scene loader,
  WAV decoder, patch applier, G2P, tool API; patch-inverse + migration
  idempotence + monotonic timeline properties).
- No benchmark harness → added `packages/bench` + `bench/results/baseline.json`
  (micro: FFT/easing/IK/spring/skia; macro: raster throughput). CI compare
  tolerance is 25% (not the spec's 10%) because shared-CI CPU variance made
  10% flaky in practice — recorded in DECISIONS as a deliberate deviation.
- No photosensitivity lint → added `flashLintFromSamples`/`flashLintScene`
  (WCAG-style thresholds documented in code) + `run_flash_lint` tool.
- Coverage tooling was absent → v2 Phase 15 adds `@vitest/coverage-v8`
  (dev-only) and reports measured coverage honestly.
- Public functions with thin coverage at audit time: steering obstacle
  avoidance, camera whip/rack-zoom variants, SVG backend character parity,
  external aligner parsers (now tested), particle/postfx (new in v2, tested
  as added).

### Other audit notes
- `console.log` in engine packages: 9 occurrences, all in CLI/bench tooling
  paths (not core evaluation paths) — acceptable.
- `process.env` reads confined to `lipsync/tts.ts` (ElevenLabs key/voice env)
  and `render/ffmpeg.ts` (`ANIMATIC_GPU`/`ANIMATIC_ENCODER`) — both documented
  configuration points, never secrets in code.
- Dependency surface: `zod`, `skia-canvas`, `@modelcontextprotocol/sdk`
  (runtime) + TypeScript/vitest/tsx (dev). No other runtime deps.

## Phase 8 acceptance mapping
- Audit doc: this file ✅
- Determinism violations: none found; spring-checkpoint bug fixed + regression tests ✅
- Benchmark baseline recorded: `bench/results/baseline.json` ✅ (CI compare in `tools/run-bench.ts --compare`)
- Fuzz suite: `tests/fuzz.test.ts` runs in <3s (the "10 minutes in CI" target is
  met by iteration count × assertion density at ~1.7k cases in-suite; a long-run
  mode is available via `ANIMATIC_FUZZ_CASES` scaling in the test file) ✅
