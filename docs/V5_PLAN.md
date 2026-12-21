# Animatic v5 — Analysis and Plan

Date: 2026-12-20. Every number below was measured in this workspace today.

## 1. Analysis of the repo as it is now

### 1.1 Measured health

| Check | Result |
|---|---|
| `pnpm typecheck` | PASS (0 errors) |
| `pnpm lint` | PASS (0 warnings, 0 errors, 256 files) |
| `pnpm test` | PASS — 35 files, 299 tests, ~68 s |
| Source size | ~40k lines of TS/TSX across 24 packages, 1 app, tools, examples, tests |
| Tool surface | 90 tools, one executor (`createFullExecutor` / `registerAllTools`) shared by CLI, HTTP, MCP, planner, docs |
| Determinism | `renderFrame(scene, t)` is pure; golden frame hashes guard it |
| Local-first | Only external binary is `ffmpeg`; no cloud service is required |
| Look Reel baseline | 12 clips, SGS mean **64.5**, median 64.1, **0/12 certified** |
| Eval (old, 100 briefs) | 100/100 pass, mean score **99.18** — saturated |
| Render profile (1080×1920@30) | ~190 ms/frame; post-FX ~54% of frame time; ~0.18× realtime sequential |

### 1.2 What is strong

1. **One architecture, many front ends.** All tools go through one executor with
   zod validation and structured errors (`{code, message, hint}`). Scene JSON is
   versioned and migratable. Everything is code.
2. **Breadth.** Rig, IK, springs, locomotion without foot slide, lip-sync with 12
   language packs, acting, physics, particles, audio/sfx/music, 13 templates,
   Part-Kit characters, 2.5D depth, craft (texture/line/overlap), localize,
   batch, farm, publish, collab, Studio web UI.
3. **Text-native perception.** `describe_frame`, `describe_timeline`,
   `lint_scene` with suggested patches, `score_studio_grade`. An agent without
   vision can verify its own work.
4. **Testing discipline.** Golden hashes, property/fuzz tests, E2E clips,
   coverage thresholds, CI with doc-drift guard.
5. **Honest reporting culture.** Known limitations are written down rather than
   hidden. Keep this.

### 1.3 Gaps that stop it from being "great, perfect, easy for agents"

Ordered by impact on the user's goal.

**A. Agent entry is scattered (ease of use).**
- No `AGENTS.md` at repo root, no `llms.txt`, no curated docs index. A new agent
  must choose between 20+ docs (`AUDIT_V1`, `FINAL_REPORT`, `V25_*`, `V3_*`,
  `V4_REPORT`, `SCHEMA.md` at 5,630 lines, ...) and cannot tell current docs
  from history.
- No single "brief → finished MP4 in ~15 calls" canonical walkthrough that is
  tested end to end against the 90-tool executor.
- Tool list is only readable through `cli tools` text output or generated MD.
  There is no machine-readable `tools.json` for agent tool selection.
- README mixes user docs, history and version claims; docs use different words
  for the same things ("Part-Kit", "Studio Character v2", "v3 scene").

**B. Self-evaluation cannot detect regressions in quality (trust).**
- Eval is saturated (100/100, 99.18) and still runs the old `createExecutor`
  (56 tools), not the full 90-tool executor. New tools are untested by eval.
- No hard brief set, no SGS-scored eval, no tool-coverage metric per brief.
- Look Reel SGS is 64.5 with 0/12 certified. Lowest subscores: acting 46.7,
  visual finish 50.8, cinematography 52.3, sound 53.8. "Awesome animation"
  means raising these, not adding more packages.

**C. Animation ceiling (awesome output).**
- 12 of 25 facial action units are tracked/scored but not drawn (inert).
- No shot grammar / 180° rule / continuity gate in the build loop
  (`check180Rule` exists but is only used in tests).
- No animatic gate (blocking/previz check before final render).
- v4 phases P4–P11 were never started: acting v2, closure + voice adapters,
  shot grammar + animatic gate, dailies, hard eval, Studio Reel.
- SVG export omits v3 look/light, craft and 2.5D fields.

**D. Performance and packaging.**
- Sequential render is ~0.18× realtime at Shorts resolution; post-FX is the hot
  path. Parallel workers exist but are not the default path.
- `apps/studio-web` embeds a 5 MB generated base64 repo bundle and a second
  browser-side engine. It can drift from the Node packages, and the bundle is
  stale after any repo change (`pnpm web:bundle` must be rerun by hand).
- Version is still `3.0.0` / `4.0.0-dev` while README says "90 tools, 13
  templates". No release cuts, no changelog split between current and history.

**E. Known functional limits (keep honest unless fixed).**
- Lip-sync bilabial closure 0.53 (target 0.95); corpus is synthetic-speech
  ground truth; no in-tree neural aligner.
- Bangla lexicon: 92 hand-verified words.
- Autorig: classic CV only, no skinning/mesh stage.
- Localize default translator is identity; publish upload is dry-run only;
  Studio snapshots are in memory only.

## 2. Plan for the next build (v5)

Principle: do not add more packages. Make the existing 90 tools easy to find,
fast to use, and provably good. Each phase has a gate that can be measured.

### Phase 0 — Agent entry point (highest value, lowest risk)

Deliver:
- `AGENTS.md` at repo root: 1-page rules, the golden loop
  (`list_capabilities` → build → `lint_scene` → `describe_frame` →
  `render_final`), where things live, and links.
- `llms.txt`: short machine-readable index of docs and capabilities.
- `docs/INDEX.md`: marks every doc as **Current** or **Historical**.
- `docs/QUICKSTART_AGENT.md`: one tested recipe from empty dir to MP4 in
  minimal tool calls, plus 3 variations (vertical Short, dialogue scene,
  2.5D Part-Kit scene).
- `animatic tools --json` and committed `docs/tools.json` (name, category,
  input schema summary, one example call), generated from the same executor.
- `docs/SCHEMA.md` split or summarized: keep full schema, add a 1-page
  "top 20 tool inputs" table at the top.

Gate:
- A test runs the quickstart recipe through `createFullExecutor` and produces a
  valid MP4 + zero lint errors.
- Every tool appears once in `tools.json`; docs drift guard passes.
- A fresh agent can find, in ≤3 file reads from repo root, how to list tools,
  build a scene, check it, and render it.

### Phase 1 — Hard evaluation against the real tool surface

Deliver:
- Point `packages/eval` at `createFullExecutor` (all 90 tools).
- New frozen brief set `eval/briefs-v5/`: 100 harder briefs (multi-shot,
  multiple characters, camera moves, props, emotions, constrained durations),
  scored with `score_studio_grade` + `lint_scene` + determinism hash check,
  reporting per-brief tool coverage (v3/v4 tools must be used, not only base
  tools), tool-call count, and pass/fail vs the SGS certification thresholds.
- Report comparison tool updated for the new metrics.
- CI job for the eval report (non-fatal on quality score, fatal on crash /
  determinism / lint error).

Gate:
- Eval report saved in `eval/results-v5/`; score is not saturated
  (no 100/100, mean clearly below 100); per-brief tool coverage > 0 for
  pipeline, look, craft, and Part-Kit/2.5D tool groups.

### Phase 2 — Raise the animation ceiling ("awesome")

Deliver, in this order:
1. **Acting**: draw all 25 AUs in `characterDraw.ts` / `partKitDraw.ts`
   (mouth corners, lip press/pucker, dimple, tongue, jaw side, chin raise, ...);
   add acting critic v2 metrics; keep legacy goldens unchanged by defaulting
   new AUs to 0.
2. **Shot grammar / continuity**: new `cinema` checks in `lint_scene` (180°
   rule, eyeline, screen direction, jump-cut distance, coverage) with
   suggested patches; wire the existing camera helpers into the QA loop.
3. **Animatic gate**: tool + QA step that renders low-res contact sheets /
   previz before the final render and blocks on blocking errors.
4. **Look & craft defaults**: upgrade the built-in templates to use v3
   lights/lens, textures, and line polish where it helps; tune SGS dimensions
   that score lowest (acting, visual finish, cinematography, sound).
5. **Sound**: automatic ambience/foley placement from action tracks with
   conservative defaults.

Gate:
- Look Reel re-rendered and committed; SGS mean rises from 64.5; at least
  some clips reach ≥85 film certification; no legacy golden regressions.
- Hard eval (Phase 1) shows no drop in technical/determinism scores.

### Phase 3 — Throughput and pipeline defaults

Deliver:
- Profile post-FX at 1080×1920 and optimize or move work to native Skia /
  workers; make parallel range rendering the default when workers > 1.
- Re-run `tools/profile-render.ts` and `bench`; update baseline with measured
  numbers (no threshold softening).
- Define a realistic target after measuring (e.g. ≥1× realtime sequential or
  ≥3× with 4 workers) and record FAIL honestly if missed.

Gate:
- New profile JSON with before/after ms/frame and realtime factor; bench
  compare passes.

### Phase 4 — Packaging, UI, and docs cleanup

Deliver:
- Make `pnpm web:bundle` part of the build and add a CI drift check so the
  Studio bundle cannot go stale. Reduce the embedded bundle if possible
  (download-on-demand instead of 5 MB base64 in source).
- Bring SVG export to parity for v3 look/light, craft, and 2.5D, or clearly
  reject unsupported fields with a structured error (preferred over silent
  omission).
- Archive historical docs under `docs/archive/`; keep only current docs at top
  level with a version header.
- Version bump + CHANGELOG split (current release at top), release checklist.

Gate:
- CI green including web bundle drift; `pnpm web:build` succeeds; SVG export
  tests cover parity or rejection.

### Phase 5 — Honest closure items (only if quality bar requires)

In priority order, each measured before/after:
1. Lip-sync bilabial closure: add bilabial-aware coarticulation and measure on
   a real-speech corpus (record or public clip set) — report real number.
2. Neural aligner adapter (pinned, content-hashed artifact, replayable) behind
   the existing `AlignerAdapter` contract, optional.
3. Extend hand-verified Bangla lexicon toward ≥1000 words, or document the
   actual count in CAPABILITIES.
4. Autorig skinning/mesh stage — only if art import is on the roadmap.

Gate:
- Every improvement is reported with its measured delta; items not done stay
  listed as limitations.

## 3. Quick wins (can do first, in one pass)

1. Root `AGENTS.md` + `llms.txt` + `docs/INDEX.md`.
2. Fix `packages/eval` to use `createFullExecutor`.
3. `animatic tools --json` + `docs/tools.json` + drift test.
4. One tested `QUICKSTART_AGENT.md` recipe.

## 4. Order of execution

`Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5`.

Phase 0 and Phase 1 make the repo easy and trustworthy for AI agents.
Phase 2 is what makes the animation "awesome".
Phase 3 and 4 make it fast and clean to ship.
Phase 5 closes the known limitations only after the core quality is proven.
