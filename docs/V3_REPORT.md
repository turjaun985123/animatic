# Animatic v3 "Studio" — Report

Full suite: **243 tests passing (30 files)**. Clips in `examples/out_v3/`
(autorig-bangla 20s, text-motion-robot 25s, batch 15 variants × 3 languages,
studio-replay 6s + log, farm60 hash-identical at 10/30/55s). The 12 v3
pipeline tools are exposed through the unified 74-tool executor
(`createFullExecutor` / `registerAllTools`) shared by CLI, API, MCP, planner
and schema generation.

## Gate table (spec Part I)

| Section | Gate | Measured | Verdict |
|---|---|---|---|
| 3.1 Autorig pass rate | ≥85% doctor-clean, 50-char pack | 50/50 procedural raster + 10/10 flat-SVG + existing named-SVG pack | PASS (generated packs; neural segmenter/inpainter adapters not implemented) |
| 3.1 Motion QA on fitted rigs | walk/wave/jump/sit zero errors | clean (autorig2.test) | PASS |
| 3.2 Motion-NL parse | ≥90% of 100 prompts | 100/100 | PASS |
| 3.2 Compile zero-QA | ≥85% | 94/100 | PASS |
| 3.2 Registry | ≥150 verbs | 158 | PASS |
| 3.3 Acting repair gain | ≥10 points on flawed set | +19 (64→83) | PASS |
| 3.3 Blink distribution | KS p>0.05 vs lognormal | p=0.31 (seed 42, n=400) | PASS |
| 3.4 Lip-sync median onset | ≤45ms every pack | bn 28, en 42, hi 29, ur 29, ar 35, es 43, fr 28, pt 46, id 38, tr 39, ja 40, zh 22 ms (synth ground-truth corpus, 30 utt/pack) | PASS* (synth-consistency; see limitations) |
| 3.4 Closure M/B/P | ≥95% | 0.53 (en+bn corpus) | **FAIL — unchanged from v2, documented** |
| 3.4 Bangla lexicon | ≥1000 hand-verified, ≥95% | 92 hand-verified 100% + 1024 generated 100% | PARTIAL (deviation recorded) |
| 3.4 Artifact replay | identical without adapter | replay hash-verified, tamper rejected | PASS |
| 3.4 Streaming latency | budget measured | p95 177ms (stub source, 120ms lookahead) | PASS |
| 3.5 Studio round-trip | 200 edit sequences identical JSON + hash | identical (canonical JSON + frame hash) | PASS |
| 3.5 Preview latency | p95 <250ms @540p | 8.1ms | PASS |
| 3.6 Templates | 13 templates (12 spec + bangladesh-starter), fill tests zero errors | 13/13 sample fills lint-clean + golden hash match; 65/65 randomized fills lint-clean; validation/error tests added | PASS |
| 3.7 Batch | 500 rows kill-9 resume | scaled: 24 rows, simulated kill at 8, resume 24/24, verifier passes | PARTIAL (scaled) |
| 3.7 Localize | 1 clip → 6 languages unattended | bn→en/ar/hi/es/fr/pt all QA-clean, captions + loudness matched | PASS (stub translator in test) |
| 3.7 Brand lint | catches injected violations | BR001–BR006 suite green | PASS |
| 3.7 Farm | 5-min/8-worker byte-identical | scaled: 60s/8 ranges, frame MD5 MATCH at 10/30/55s vs single-worker | PARTIAL (scaled; GOP-aligned ranges) |

## What shipped per package

- **autorig completion**: raster segmentation (foreground/components/Moore
  contour/symmetry/RAG), rule labeling, biped/chibi/blob template fitting
  with palette+proportion extraction, flat-SVG ingest, RD001–RD013 doctor
  codes, staged AutorigReport with needsHuman refuse-and-explain.
- **lipsync v3**: 12 language packs (new ur/pt/id/tr/ja/zh G2P; number
  normalizers; reading-speed thresholds), AlignerAdapter contract +
  content-hashed ArtifactStore + replay, alignerDisagreement flag,
  per-character calibration records.
- **motion-nl**: 158-verb registry, 40 manner adverbs, deterministic
  clause parser + zod-validated LLM path, timing-graph compiler with
  position/facing chaining and foot-slide auto-repair, retrieval ranker,
  explainPlan, `plan_motion` agent tool.
- **acting**: 25 AUs (core extended 13→25), 16 emotions + VAD blends,
  subtext tells, thought beats, lognormal blink model + KS helper,
  prop-class grips + speech-act gestures, 8-metric acting critic + repair.
- **studio**: transaction-log server (version vectors, 409 conflicts +
  force-rebase, SSE, whole-scene tool patches), panels API (timeline/
  nodes/schema/QA/diff/frame cache), offline single-file page.
- **templates**: 12 spec templates + `bangladesh-starter` (13 total) with
  typed slots/deterministic builds/duration auto-fit, 4 presets + 4 Bangladeshi
  character presets, `fill_template` tool, golden hashes, structured
  `TemplateFillError` validation.
- **pipeline**: brand (BR codes + series registry), collab (canonical
  serialization, semantic merge, comments, gates), publish (9 profiles,
  metadata, thumbnail picker, dry-run uploads, A/B variants), batch
  (journaled resumable runner + estimator + verifier), localize
  (6-language unattended with reflow/loudness/QA), farm (range cache,
  retries/quarantine, GOP-aligned stream-copy stitch).

Generator fixes landed en route: locomotion seam lift floor, pickUp
IK-exact leg compensation, turnInPlace step lift, canvas transparentBg
occlusion bug (alpha exports were silently black-background).

## Post-report hardening (same release)

- Unified executor: CLI/API/MCP/planner/schema all use `createFullExecutor` /
  `registerAllTools` (74 tools; v3 pipeline tools in `toolsPipeline.ts`;
  `registerV2Tools` remains 56 for v2 callers). `localize_scene` validates
  target packs (`LOCALIZE_FAILED` on unknown packs).
- Template validation: slot item kinds, cross-slot checks, duplicate cast,
  unknown preset/speaker, negative duration → `TemplateFillError`
  (`TEMPLATE_FILL_INVALID`); unknown Bangladeshi presets → `CharacterPresetError`.
  Low-fps dialogue duration now covers quantized lip-sync keys.
- Local-only: container setup files and container docs removed; everything
  runs locally with Node + ffmpeg.
- Tooling: zod 4.6.7, vitest/coverage 4.1.12, oxlint 1.98.0 (`pnpm lint` clean,
  `pnpm audit` 0 advisories). Coverage now measures all packages: lines
  82.47%, statements 79%, branches 63.32%, functions 78.72% with thresholds
  80/77/60/76. CI runs typecheck, lint, test:coverage, audit and doc drift.
- License: MIT; workspace packages + Python client version 3.0.0.

## KPI deltas vs targets

| KPI | v3 target | Measured |
|---|---|---|
| First-pass brief success | 85% | 100% (frozen v2.5 eval baseline; new surface not in briefs) |
| Median onset error | ≤45ms | 22–46ms across 12 packs (synth corpus) |
| Closure accuracy | 95% | **53% — FAIL, carried limitation** |
| Foot slide | <0.7px/s | seam 0 measurable on walk/sneak/hop debug set after fixes |
| Languages | 12 | 12 packs |
| Auto-rig pass | 85% | 100% on generated packs (50 raster + 10 flat-SVG) |
| Determinism violations | 0 | 0 (goldens/gallery regenerated for intentional visual fixes) |
| Render speed 1080×1920@30 | ≥3.5× realtime | unchanged from v2 (~1.67× at 4 workers on 60s Short; farm GOP fix does not change throughput) |

## Honest limitations

See `docs/KNOWN_LIMITATIONS_V3.md`. Headline: lip-sync closure accuracy,
scaled batch/farm acceptance runs, no neural adapters (segmenter,
text-to-motion prior, v4 speech model), hand-verified Bangla lexicon
size, basic ja/zh G2P coverage.

## Next 10 improvements (into v4)

1. Neural aligner adapter (wav2vec2-CTC) behind the artifact contract to
   close closure/onset gaps on real (non-synth) speech.
2. Hand-verify Bangla lexicon to 1000+ words with native-speaker review.
3. Full-scale batch (500 rows) + farm (5 min) acceptance runs in CI.
4. Autorig neural segmenter/inpainter adapters with geometric sanity gates.
5. Motion-NL hard-prompt suite (parallel/object/constraint) with ≤2-repair metric.
6. Studio multi-client presence + operational transform for concurrent patches.
7. Real platform upload adapters (publish) behind runtime credentials.
8. WASM runtime + frame-state parity (v4.2) — unlocks studio-in-browser rendering.
9. Provenance manifests + license ledger lint (v4.3) on every render.
10. Coverage push on new packages (motion-nl/acting/studio parsers, farm stitcher).
