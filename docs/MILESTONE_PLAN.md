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
