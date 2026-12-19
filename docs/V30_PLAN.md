# Animatic v3.0 — Studio-grade craft plan

> **Status:** executed in v3.0. This file keeps the original pre-v3 plan and
> A1/A2 command log as historical baseline; final measured results live in
> [V3_REPORT.md](V3_REPORT.md) and [CHANGELOG.md](CHANGELOG.md).

Baseline (at plan time): v2.5 work is present in the current checkout, with local uncommitted
changes. Those changes are part of the working baseline and must be preserved.
The v2.5 report records 173 passing tests, a 100-brief heuristic eval pass, a
0.80s cold preview, and open lip-sync, coverage, long fuzz, and platform-CI
limitations. No v3 work is counted as complete until it has implementation,
tests, documentation, and measured output.

## Work order and acceptance checks

| Order | Work item | Acceptance checks | Status |
|---|---|---|---|
| A1 | `packages/autorig`: rig doctor, DNA format, named-layer SVG intake | Valid and invalid fixtures produce deterministic rigs and actionable issue codes; DNA schema round-trips and fingerprints stably; unsupported input is refused with a structured reason | Implemented (see V3_REPORT) |
| A2 | Auto-rig segmentation and character sheets | A documented pack of SVG fixtures measures success; sheet output covers neutral, emotions, and visemes; deterministic output hashes | Implemented (see V3_REPORT; neural adapters not shipped) |
| B | Motion DSL v2, retrieval, optional adapter | 50 prompt compile corpus; invalid adapter results rejected by existing QA | Implemented (see V3_REPORT) |
| C | Face/hand v3 and acting critic | focused fixtures for eyelids, fingers/grips, silhouette distinction, emotion, and staging | Implemented (see V3_REPORT) |
| D | Lip-sync adapters, language packs, calibration | language corpus scorecards, onset/closure gates, pinned adapter metadata | Implemented (closure limitation documented in KNOWN_LIMITATIONS_V3) |
| E | Studio JSON-Patch client | round-trip edit sequences preserve scene JSON and render hashes | Implemented (see V3_REPORT) |
| F | Templates and presets | golden render and randomized fill tests per template | Implemented — 13 templates incl. bangladesh-starter (see V3_REPORT) |

## Dependencies and risks

- A1 establishes rig validation and a stable character description before the
  more ambitious segmentation and sheet-generation work.
- SVG named-layer intake is deterministic and offline. Flat raster
  segmentation and neural segmentation require separate quality gates; the
  importer must refuse low-confidence art instead of emitting a misleading
  rig.
- Neural adapters remain optional and must record pinned model/version
  metadata. Raw adapter output must pass the core QA gates.
- Studio is a JSON-Patch client of scene state and cannot own a second model.

## Test plan

For each work item, add acceptance tests before implementation, run those
tests and typecheck, then run the full test suite at the item boundary. Record
actual command output and limitations here and in the milestone report. Do not
claim a roadmap exit criterion without running its full measurement.

## Historical A1/A2 command log

- `pnpm exec vitest run tests/autorig.test.ts`: 4 tests passed.
- `pnpm typecheck`: passed (`tsc --noEmit`).
- `pnpm test`: 22 files, 177 tests passed in 9.63 seconds.
- Limitation at the A1 commit: the named-layer intake did not meet the
  50-character auto-segmentation target or generate character sheets; the
  sheet generator was added as A2 progress below.
- A2 progress: `characterSheetSvg` renders all 12 built-in emotions and all
  visemes for `vis9` or `vis15`; role-based default parent inference is
  covered by the acceptance test. `pnpm typecheck` and `pnpm test` pass, with
  22 files / 180 tests. No 50-character segmentation benchmark has been run.
