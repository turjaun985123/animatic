# Animatic — rules for AI agents

Animatic turns a text brief into a finished MP4 through schema-validated tool
calls. Everything is local code. The only external binary is `ffmpeg`.
The single tool surface is `createFullExecutor` (91 tools, shared by CLI, HTTP
API, MCP server and planner).

## The golden loop

1. `list_capabilities` — see all tools, actions and templates.
2. Build: `create_project` → `add_character` → `add_action` / `add_dialogue`.
3. Check: `lint_scene` — fix errors from `suggestedPatch` or the `hint`.
4. Perceive (no vision needed): `describe_frame {t}` and `describe_timeline`.
5. Grade: `score_studio_grade` — read the subscores and suggestions.
6. Finish: `render_final`. Never render final with lint errors.

## Start here (in this order)

1. `docs/QUICKSTART_AGENT.md` — tested recipe: empty dir → MP4, plus 3 variations.
2. `docs/INDEX.md` — which docs are current and which are history.
3. `docs/tools.json` — machine-readable catalog: every tool, its typed inputs and
   which inputs are required. `animatic tools --json` prints the same data.
4. `docs/AGENT_GUIDE.md` — tool cheatsheet and the full workflow.
5. `docs/CAPABILITIES.md` / `docs/SCHEMA.md` — generated reference (do not edit).

## Rules

- Prefer the smallest tool call that works. Do not write scene JSON by hand
  unless you must; `apply_patch` changes a scene atomically and is undoable.
- Call tools through `createFullExecutor` (or MCP/CLI/HTTP). Unknown tools and
  bad inputs return `{code, message, hint, what, why, fix}`.
- Check before you render: `lint_scene` errors block a good result. Use
  `describe_frame` to confirm positions, facing, mouth and gaze.
- Keep scenes deterministic: same scene + same seed ⇒ identical frames.
  Do not use random values outside the seeded API.
- Do not edit generated files: `docs/SCHEMA.md`, `docs/CAPABILITIES.md`,
  `docs/tools.json`. Run `pnpm gen:schema` after a tool change.
- After a tool change, run `pnpm typecheck`, `pnpm lint` and the relevant test.
- Report limits honestly. See `docs/KNOWN_LIMITATIONS_V3.md`.

## Where things live

```
packages/agent       tools, unified executor, CLI, MCP, planner, QA, SGS
packages/core        scene JSON + zod, tracks, evaluator, 2.5D projection
packages/render      skia-canvas + SVG, look/light, craft, Part-Kit draw, ffmpeg
packages/motion      locomotion, gestures, camera, Motion-NL compiler
packages/lipsync     DSP, G2P (12 packs), aligners, visemes, QA
packages/character   Studio Character v2 looks + Part-Kit templates
packages/templates   13 templates incl. bangladesh-starter
tests/               unit, golden, determinism, agent/E2E
docs/                current docs + INDEX.md (history marked)
tools/               gen-schema.ts, gen-look-reel.ts, profile-render.ts
```

## Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm gen:schema          # regenerate SCHEMA.md, CAPABILITIES.md, tools.json
npx tsx packages/agent/src/cli.ts tools --json
```
