# Animatic Premium Roadmap — Milestone Plan

Source: `ANIMATIC_PREMIUM_ROADMAP` (user-supplied). Procedure per Part G:
read baseline → plan → implement per item with acceptance checks → full suite
→ commit. Invariants always: determinism, pure `renderFrame`, zero-AI core,
structured tool errors, text-first perception, no stored credentials.

## Baseline (v2, measured)
- Tests: 165 passing (18 files) at v2 close; coverage 84.9% lines overall.
- Lip-sync corpus (synth GT): median onset 63ms, closure 0.70, flicker ≤8/s
  (spec targets 40ms / 0.95 — open gap, see KNOWN_LIMITATIONS_V2).
- Render: 1080×1920@30 ≈1.67× realtime (4 workers, VAAPI encode);
  100-char crowd 1.00–1.15× realtime.
- Eval suite (100 briefs) exists; first-pass baseline measured in v2.5.

## v2.5 Hardening (this milestone)
| Item | Acceptance check | Stream |
|---|---|---|
| Eval baseline (100 briefs, heuristic/mock replay) | `eval/results/report.json` committed; first-pass ≥75%, ≥90% after repair | A |
| Golden gallery (40 clips) | `examples/gallery/` clips + manifest hashes, regression-tested | A |
| Perf pass: compiled-track cache, limb batching, FFT plan cache | bench before/after in `bench/results/`; no hash changes on goldens | A |
| Error UX `{what, why, fix}` on every tool error | schema + tests; ≥80% of injected errors carry an exact fix call | A |
| Doctor upgrade (fonts/cache/plugins) | `animatic doctor` full report on this machine | A |
| Docs: MOTION_REFERENCE, LIPSYNC_REFERENCE, BANGLA, FAQ/QA_CODES, COOKBOOK (40 recipes) | generated, CI-freshness guard | A |
| Fuzz long-run | `ANIMATIC_FUZZ_CASES=3000` clean (scaled; 1h CI noted as deviation) | A |

## v3.0 Studio craft (next)
Auto-rig (SVG/image→rig + Rig Doctor + character sheets + DNA) · Motion DSL
v2 + retrieval + gated neural adapter · Face v3/hand v3/acting critic ·
language packs (11) + per-character calibration · Studio UI as patch client ·
templates/presets with golden renders. Exit: auto-rig ≥85% doctor-clean,
text-to-motion ≥90% compile, lip-sync ≤45ms median on supported languages,
studio round-trip identity, eval ≥85%/95%.

## v3.5 Production pipeline
Batch (resumable, manifest) · Localize (translate→TTS→realign→retime→
captions→per-lang QA) · Brand kits + series continuity lint · Publish
(profiles/metadata/thumbnails/dry-run uploads/A-B variants) · Collab
(semantic merge, comments, approval gates) · Farm (REST range jobs +
shared segment cache + hash-verified stitch). Exit: 500-variant batch
resumes cleanly; 1→6 languages unattended; brand lint catches injected
violations; farm output hash-identical to single-worker.

## v4.0 Platform
Certification suite + signed reports + registry spec · Runtime player +
live streaming (<150ms budget, stub-tested) · Provenance manifests +
license ledger/gate + voice-consent gate + safety lint v2 · Enterprise
(role permissions, audit log, OIDC hook, air-gap mode, migrate tooling,
LTS notes) · Self-improving director (failure mining → tested proposals),
local preference learning, multimodal critic ensemble, long-form chapters ·
Stretch (flagged): branching player, procedural world kits.

## Parallelisation (Part 11 streams adapted)
A infra/audit → B body/physics → C face/personality/camera → D library/beat
all landed in v2; v2.5 stream A runs first, then v3.0 streams in order
A(auto-rig) → B(text-to-motion) → C(face/hands/critic) → D(lip-sync packs)
→ E(studio) → F(templates), followed by v3.5/v4.0 packages.

## Risks
Neural-adapter determinism (pin/cache artifacts), feature sprawl (package
boundaries + QA detectors per feature — every generator ships a lint/QA
path), studio state divergence (patch-client only), licensing (ledger +
consent gates), perf regressions (bench budget in CI).

## v3 → v5 (ANIMATIC_V3_TO_V5_SPEC, added post-v2.5)

Order per spec P1: 3.1 autorig → 3.4 lipsync v3 (parallel) → 3.2 motion-nl →
3.3 acting → 3.5 studio → 3.6 templates → 3.7 pipeline (v3.5) → v4 platform →
v5 autonomous studio. Invariants I1–I12 govern all work; learned outputs are
pinned artifacts (I4) with code fallbacks (I3).

Status tracker (updated per commit):
- [x] 3.1 autorig: raster segmentation (foreground/components/Moore contour/
  symmetry), part labeling, skeleton fitting (biped/chibi/blob templates),
  flat-SVG ingest, RD001–RD013 doctor codes; 50/50 procedural raster +
  10/10 flat-SVG fixtures pass Rig Doctor; motion QA walk/wave/jump/sit clean.
- [x] 3.4 lipsync v3: 12 language packs (bn/en/hi/ur/ar/es/fr/pt/id/tr/ja/zh; new ur/pt/id/tr/ja/zh G2P), corpus medians bn=28 en=42 hi=29 ur=29 ar=35 es=43 fr=28 pt=46 id=38 tr=39 ja=40 zh=22 ms (synth-consistency), AlignerAdapter + content-hashed ArtifactStore + replay-without-adapter, alignerDisagreement flag, calibrateCharacter (0.52→0.14 composite), StreamingLipSync p95 177ms.
- [x] 3.2 motion-nl: 158-verb registry (8 categories, all bindings resolve), rule parser + zod-validated LLM path, compiler (timing graph, position/facing chaining, foot-slide auto-repair), retrieval ranker, explain_plan, agent tool plan_motion. 100-prompt suite: parse 100%, compile+lint clean 94%.
- [x] 3.3 acting: core AU set extended 13→25, Face v3 (16 emotions incl calm/proud/mischievous/serious, VAD blends, subtext tells, thought beats), lognormal blink model + KS test (p=0.31), hand grips per prop class + speech-act gestures, acting critic (silhouette/emotion/staging/eyeline/spacing/arcs/overlap/repetition) + repairActing (+19 pts on flawed scene). Also fixed canvas transparentBg occlusion bug found via silhouette masks.
- [x] 3.5 studio: transaction-log server (version vectors, 409 conflicts + force-rebase, SSE events, whole-scene tool patches), panels API (timeline/nodes/schema/QA/diff/frame cache), offline single-file page. Round-trip: 200 random UI/agent ops -> identical scene JSON + render hash; frame p95 8.1ms @540p.
- [x] 3.6 templates: 13 templates (12 spec: explainer/product-demo/story-short/news-bite/quiz/tutorial/comedy-skit/lyric-video/testimonial/countdown-list/before-after/announcement, plus bangladesh-starter Dhaka riverfront default) with typed slots, DialogueSeq synth+lip tracks, burned captions, duration auto-fit; 4 presets (stylePack+camera grammar+pacing+music+caption style); sample golden hashes stored for all 13; randomized fills 65/65 lint-clean; structured slot validation; agent tool fill_template.
- [x] 3.7 pipeline (v3.5): batch (journal+manifest resume, estimator, independent verifier; scaled test 24 rows kill+resume), localize (bn->en/ar/hi/es/fr/pt unattended, reading-speed reflow, loudness match, cultural advisories), brand BR001-BR006 + series registry, publish (9 profiles, metadata, thumbnail picker, dry-run adapter, A/B variants), collab (canonical stringify, semantic merge conflicts, comments, approval gates), farm (range cache, retries/quarantine, stream-copy stitch frame-identical to single-worker; scaled 8s/4-range test).
- [ ] v4 platform: .apkg signing/certify, WASM runtime parity, provenance/license/consent/safety lint v2, enterprise roles/audit/air-gap, intelligence (failure mining, preferences, critic ensemble, long-form), ASF standard + conformance.
- [ ] v5 autonomous: showrunner season, mocap cleanup, learned-component artifact contract replays, skillsmith promotion ladder, world25, interactive narrative + playthrough fuzzer, voice direction ADR, craft autopilot idempotent polish, governance/SBOM.
