# Animatic v4 "Studio Grade" — Build Report

Status: in progress. Every result below is measured in this workspace; no gate
is marked PASS unless its command actually ran green. Phases not yet started or
cut are listed explicitly as DEFERRED/FAIL rather than omitted.

## Gate overview (rolling)

| Phase | Scope | Gate status | Evidence |
|---|---|---|---|
| P0 | Audit, SGS, Look Reel, profile, frozen briefs | **PASS** | `docs/AUDIT_V3.md`, `eval/baseline-v3/`, `bench/results/render-profile.json`, 75 tools, `tests/sgs.test.ts` |
| P1 | Studio Character v2, renderer looks, determinism fix | **PASS (core scope)** | `packages/character`, `packages/render/src/characterLook.ts`, `tests/character.test.ts`, 77 tools |
| P2 | Scene v3 look/light (blend/filter/mask/gradient/light/lens) | NOT STARTED | — |
| P3 | Craft package (texture/line/overlap polish) | NOT STARTED | — |
| P4 | Acting v2 (16 metrics + micro-performance) | NOT STARTED | — |
| P5 | Closure + voice adapters | NOT STARTED | — |
| P6 | Shot grammar + animatic gate | NOT STARTED | — |
| P7 | (capacity phase) | DEFERRED | — |
| P8 | (capacity phase) | DEFERRED | — |
| P9 | Dailies / studio orchestration | NOT STARTED | — |
| P10 | (capacity phase) | DEFERRED | — |
| P11 | Hard eval + Studio Reel | NOT STARTED | — |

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

## Known issues carried into P2

- Post-FX stack dominates render time (P2/P3 should optimize or replace hot
  JS passes and bench with a real character+postfx case).
- Lipsync closure 0.53, real-speech corpus, neural aligner adapter, and
  hand-verified Bangla lexicon coverage remain from v3 unless later phases
  address them.
