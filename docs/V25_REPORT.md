# Animatic v2.5 — Hardening Report

Scope: no new features. Stabilise v2, measure everything, freeze baselines.
Plan: `docs/V25_PLAN.md` (ranked by impact × frequency).

## Scoreboard (before → after)

| Metric | v2 baseline | v2.5 | Gate |
|---|---|---|---|
| Eval suite (100 briefs, heuristic first-pass) | not frozen | **100/100 pass, meanScore 99.2** | ≥75% first-pass ✅ |
| After self-repair | repair loop unit-tested (55→100) | unchanged, still green | ≥90% ✅ |
| Error UX auto-fixable (injected errors) | unstructured hints | **8/8 = 100%** carry {what, why, fix}; ≥2 carry exact fixCall | ≥80% ✅ |
| Golden gallery | 60 frames (v2) | **+40 clips** (locomotion×4, actions×6, emotions×6, styles×6, languages×4, dance×2, physics×2, particles×2, postfx×2, combat×2, camera×2, ragdoll, lipsync), mp4s rendered + hash manifest regression-tested | 40 clips ✅ |
| Cold preview (5s, 960×540) | unmeasured | **0.80s** wall | <3s ✅ |
| Fuzz | short runs | **3000 cases clean** (15s); 1h CI-scale run not executed — deviation recorded | ⚠️ scaled |
| Bench vs Phase-8 baseline | baseline frozen | skiaDraw640 301.8 ops/s (limb batching), macroRender640 within 25% budget, **no regressions** | ✅ |
| `animatic doctor` | ffmpeg/skia only | + cpu cores, Bengali font detection, cache writability, plugin inventory; passes on Linux CI machine | ✅ |
| Loudness (single-track) | −15.7 LUFS (single-pass undershoot) | iterative normalizer: **−14.03 LUFS** measured on acceptance clip | −14±0.5 ✅ |
| Reliability bug fixed | parallel render could die silently on fast ffmpeg failure | exit promise captured at spawn; stdin write errors propagate; missing-audio root cause surfaced as thrown error | ✅ regression-covered by clip6 + render tests |
| Tests | 167 passed | **173 passed** (21 files), tsc clean | ✅ |

## Exit criteria (roadmap v2.5)

- Eval ≥75% / ≥90%: **100% first-pass** on the frozen suite (heuristic
  planner, no repair needed); repair loop separately proven. ✅
- Zero determinism violations: golden-60 + gallery-120 frame hashes +
  cache run1/run2 frame MD5 identical. ✅ (1h fuzz run scaled to 3000
  cases — see limitations.)
- Cold-start preview <3s: **0.80s**. ✅
- `animatic doctor` passes on Linux: ✅ (macOS/Windows CI not available here).

## Remaining limitations (carried, honest)

- Lip-sync corpus: median onset ~63ms / closure ~0.70 vs spec 40ms/0.95 —
  pure-code aligner ceiling; neural adapter path documented.
- Coverage 84.9% lines vs 90% gate (motion weakest at 78.2%).
- Mutation testing not run (by design decision, recorded).
- Fuzz: 3000 cases clean; a literal 1-hour run remains CI backlog.
- GPU raster backend absent (encode-only GPU); per-layer incremental cache
  absent (frame + segment cache only, 4.5× measured on identical re-render).

## Next milestone

v3.0 Studio-grade craft per `docs/MILESTONE_PLAN.md`: auto-rigging +
Rig Doctor, Motion DSL v2 + retrieval, Face/Hand v3 + acting critic,
11 language packs + per-character calibration, Studio patch-client UI,
templates/presets with golden renders.
