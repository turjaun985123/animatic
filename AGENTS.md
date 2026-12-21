# Animatic — rules for AI agents

Animatic turns a text brief into a finished MP4 through schema-validated tool
calls. Everything is local code. External dependencies are `ffmpeg` and the
Kokoro voice engine (local python venv, see "Voice (Kokoro)" below).
The single tool surface is `createFullExecutor` (94 tools, shared by CLI, HTTP
API, MCP server and planner).

## The golden loop

1. `list_capabilities` — see all tools, actions and templates.
2. Build: `create_project` → `add_character` → `add_action` / `add_dialogue`.
3. Check: `lint_scene` — fix errors from `suggestedPatch` or the `hint`.
4. Perceive (no vision needed): `describe_frame {t}` and `describe_timeline`.
5. Grade: `score_studio_grade` — read the subscores and suggestions.
   For shot coverage, `plan_shots` plans cuts from the dialogue and runs the
   animatic gate (apply only when it passes).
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

## Voice (Kokoro)

Dialogue voice is **Kokoro-82M via kokoro-onnx**, running locally — no
network, no API key. `add_dialogue {text}` selects the engine itself:

- **Kokoro** when the local install is found and the language is supported
  (`en-us, en-gb, hi, es, fr, it, ja, pt, zh`); otherwise the **formant
  synth** fallback. The result always reports `engine`, `voice`, `lang` and
  `fallbackReason` — check them before blaming lip-sync quality.
- **Bangla always uses the formant synth.** Kokoro v1.0 has no Bengali voice,
  so do not force `engine:"kokoro"` on Bangla text (structured
  `KOKORO_UNSUPPORTED_LANG` error). Bangla voice quality comes from the G2P
  packs + `run_lipsync_qa`, not Kokoro.
- Force an engine with `engine:"kokoro"|"formant"` on `add_dialogue`, or the
  `ANIMATIC_VOICE=kokoro|formant` env var. Other registered adapters
  (`local-command` via `ANIMATIC_TTS_COMMAND`, `http` via `ANIMATIC_TTS_URL`,
  `elevenlabs` via `ELEVENLABS_API_KEY` + voice id) are selectable the same
  way but never by auto; run `list_voices` to see availability (secrets are
  never printed). Choose the voice with `voice`
  (54 voices: `af_*`/`am_*` en-us, `bf_*`/`bm_*` en-gb, `hf_*`/`hm_*` hi,
  `ef_*`/`em_*` es, `ff_siwis` fr, `if_*`/`im_*` it, `jf_*`/`jm_*` ja,
  `pf_*`/`pm_*` pt, `zf_*`/`zm_*` zh), `lang`, and `speed` (0.5–2).
  Defaults: `af_heart` (en-us), `bf_emma` (en-gb), `hf_alpha` (hi);
  env `ANIMATIC_KOKORO_VOICE` overrides the default voice.
- Install on this machine: python `~/.faceless-shorts/venv/bin/python`
  (kokoro-onnx 0.6.1), model `~/.faceless-shorts/kokoro/kokoro-v1.0.onnx`,
  voices `~/.faceless-shorts/kokoro/voices-v1.0.bin`, bridge
  `packages/lipsync/src/kokoro_tts.py`. Override any piece with
  `ANIMATIC_KOKORO_PYTHON` / `ANIMATIC_KOKORO_MODEL` /
  `ANIMATIC_KOKORO_VOICES` / `ANIMATIC_KOKORO_BRIDGE`. Forced Kokoro without
  the install fails as `KOKORO_UNAVAILABLE` with the fix in `hint`; auto
  mode silently falls back (but reports `fallbackReason`).
- Synthesized lines are content-cached in
  `<workDir>/.animatic-audio/kokoro-<hash>.wav` (key = voice|lang|speed|text):
  the same line + voice reuses the wav, so re-renders are reproducible.
  Timbre depends on the exact model file — pin it when sharing scenes.
- After adding dialogue, verify with `run_lipsync_qa`. Natural Kokoro speech
  aligns less exactly than formant synth, so occasional mouth-offset warnings
  are expected; closed-on-speech and open-on-silence are the ones to fix.

## Where things live

```
packages/agent       tools, unified executor, CLI, MCP, planner, QA, SGS
packages/core        scene JSON + zod, tracks, evaluator, 2.5D projection
packages/render      skia-canvas + SVG, look/light, craft, Part-Kit draw, ffmpeg
packages/motion      locomotion, gestures, camera, Motion-NL compiler
packages/lipsync     DSP, G2P (12 packs), aligners, visemes, QA, Kokoro TTS link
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
