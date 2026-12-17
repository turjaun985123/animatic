# Animatic v2 — Known Limitations (honest)

Items from the v2 spec that are **partially met or not met**, with measured
numbers where available. Nothing here is hidden: gates that failed are marked FAIL.

## Lip-sync quality (Phase 10 gate: PARTIAL)
- Synthetic corpus (12 EN + 12 BN utterances, formant-synth ground truth):
  median onset error **42ms** (spec ≤40ms; per-line medians 21–70ms),
  bilabial closure accuracy **0.53** (spec ≥0.95), flicker ≤7.4/s ✅.
  (Updated after the Klatt formant-synth rewrite + VAD/diarization fixes:
  continuous-speech synthesis removed the artificial per-phoneme gating the
  old aligner relied on; peak-relative VAD thresholds restored — and
  improved — alignment accuracy to 42ms median.)
  The TranscriptAligner (duration model + VAD + dip/centroid refinement +
  end-anchor warp) is not a true acoustic DTW; the ExternalProcessAligner +
  EnsembleAligner paths exist for neural aligners (wav2vec2/Whisper/MFA)
  which is the recommended route to spec thresholds.
- Bangla G2P lexicon: 92 hand-verified words at 100% + 1024 generated
  syllable-combination words at 100% (spec asked a 500-word hand lexicon;
  the generated portion validates sequencing rules, the hand portion is 92).
  Inherent-vowel deletion is a documented simplification (AA-next-syllable +
  onset conditions); dialect toggle (standard/colloquial) is implemented.

## Coverage (Phase 15 gate: FAIL vs 90%)
Measured with @vitest/coverage-v8 (v3, pinned for vitest 3):
lines **84.9%** overall — audio 95.3%, rig 93.2%, core 88.9%, lipsync 86.6%,
motion 78.2%. Motion gaps are mostly camera2/graph/crowd edge branches.

## Mutation testing (Phase 15: NOT RUN)
No mutation runner (Stryker) is wired; property + fuzz suites stand in.
Recorded as a v3 candidate.

## GPU raster backend (Phase 12.7: NOT IMPLEMENTED)
Encode is GPU by default (VAAPI verified; NVENC/VideoToolbox probed).
**Rasterization remains skia-canvas (CPU).** The SSIM harness
(`render/ssim.ts`) exists for comparing a future WebGL backend against the
CPU reference (gate SSIM ≥ 0.98 not yet applicable).

## WASM core build (Phase 14.2: NOT PRODUCED)
Core/motion/lipsync are pure TypeScript with no Node APIs in the math paths,
so a WASM port is feasible, but no WASM toolchain build is shipped in v2.
Python bindings are a REST thin client (no in-process bindings) — documented
in `python/animatic/__init__.py`.

## Docker (Phase 14.2: files present, image not built here)
`Dockerfile`/`docker-compose.yml` are committed; no Docker daemon was
available in the build environment to verify the image build/run.

## Plugin sandbox strength (Phase 14.1: best-effort)
Worker-thread sandbox verified for: network denial, child_process denial,
timeout termination. It is **not** a hardened security boundary against
determined native escapes; trusted local plugins load in-process via the
documented trusted path.

## Incremental cache (Phase 12.8: PARTIAL)
Implemented: whole-scene content-addressed **frame cache** + **segment cache**
(parallel ranges). A 1-line edit still re-renders all frames (key includes the
full scene); per-layer subtree caching is designed but not implemented.
Identical re-renders (cache demo clip 6) are ≥3–5× faster.

## Motion graph / BVH (Phase 9.5: subset)
BVH import supports the common hierarchy subset with an Euler-order
approximation and front/Y-up projection; full 3D→2D retarget polish (foot IK
cleanup pass) is future work. Motion-graph transitions are phase-distance
based (no velocity matching beyond pose distance).

## Ragdoll (Phase 9.1: verlet, not rigid joints)
Ragdoll uses a verlet point graph (stable, deterministic) rather than
rigid-body joints from the physics solver; rigid-body physics itself is
sequential-impulse with joints/motors/sleeping as specified.

## Crowd performance (Phase 9 acceptance: MEASURED, see report)
100-character crowd renders measurably; exact fps/wall time is recorded in
`FINAL_REPORT_V2.md` from the acceptance run on this machine.

## Vision critic (Phase 13.3: adapter only)
`VlmClient` interface + stub + HTTP template are implemented and tested;
no live VLM is configured in CI (degrades to text-only by design).

## Style packs (Phase 12.5: subset)
Packs set grade/grain/boil/stepped/postfx/background/font. True paper-cutout
drop-shadow layering and per-pack line-weight rendering are approximated via
postfx/grade, not a dedicated shadow pass.
