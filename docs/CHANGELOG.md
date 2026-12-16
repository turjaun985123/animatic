# Changelog

## v2 (Phases 8–15)

- **Phase 8 — Audit/hardening/baseline**: `docs/AUDIT_V1.md`; split oversized
  files (canvas, tools, yamdoot build); spring-checkpoint float-equality bug
  fixed (step-count checkpoints); `packages/bench` micro/macro benchmarks +
  `bench/results/baseline.json` (+ `--compare` regression gate, 25%
  tolerance documented); fuzz + property suites (`tests/fuzz.test.ts`);
  photosensitivity `flashLint` (WCAG-style thresholds) + `run_flash_lint` tool.
- **Phase 9 — Movement v2**: deterministic rigid-body physics package
  (sequential impulses, joints/motors/sleeping, 1s checkpoints, contacts);
  verlet ragdoll with blend weights; CCD + priority IK; foot roll + terrain
  heightfield locomotion; trajectory solvers (jump/throw to target); hand rig
  (five-finger/mitten, pose library, prop grips); face action-units + 12
  emotion presets + valence/arousal blending + gaze follow; personalities
  (6 profiles) + extra motion styles + on-twos/threes stepped timing;
  motion graph + `.animotion.json` + BVH import + track edit ops;
  beat detection + six dance generators + beat-synced camera/text pulses;
  flocking crowds + formations + reaction waves; combat generators +
  hit-stop; camera v2 (thirds/OTS/dolly-zoom/crane/orbit/handheld/focus/
  auto-cut + 180° checker).
- **Phase 10 — Lip-sync v2**: full Bangla G2P (juktakkhor, anusvara/visarga,
  aspirates, nukta, dialect toggle; 92-word hand lexicon 100% + 1024 generated
  combos 100%); Hindi/Spanish/French/Arabic G2P providers + code-switching by
  Unicode block; IPA feature fallback; per-phoneme confidence; EnsembleAligner
  + ExternalProcessAligner (neural/Whisper CLI) + StreamingLipSync;
  prosody extraction + emotion-modulated mouths + singing (vibrato) tracks;
  non-human mouth rigs (animal/blob/robot/puppet) + mouth-art auto-mapping;
  dubbing retime (alignment + track level); pitch/MFCC diarization;
  QA v2 (onset percentiles, closure accuracy, vowel confusion) + coordinate-
  descent auto-tuner. Corpus measured: median onset 63ms, closure 0.70
  (spec 40ms/95% — see KNOWN_LIMITATIONS_V2).
- **Phase 11 — Audio engine** (`packages/audio`): stereo mixer (gain/pan/RBJ
  EQ/fades/automation/sidechain ducking), BS.1770 K-weighted loudness +
  true-peak + normalization to −14 LUFS, procedural SFX (12 kinds,
  surface-aware footsteps), ambience generators (room/wind/rain/crowd/city),
  generative music (chords/bass/melody/drums with known BPM), captions
  (SRT/VTT/ASS karaoke).
- **Phase 12 — Art/render v2**: bone-weighted skinning (LBS + auto weights) +
  FFD lattices in the evaluator; deterministic particles (11 presets,
  checkpointed); CPU post-FX stack (bloom/blur/posterize/halftone/CRT/
  outline/chromatic aberration/radial blur/DOF/.cube LUT); line boil;
  six style packs; importers (layered SVG, Spine, Lottie, PNG-sequence);
  exporters (GIF/WebM-VP9/APNG/PNG-seq/sprite-sheet/Lottie/animated SVG);
  kinetic typography + text-on-path; parallax procedural backgrounds +
  layout helpers; content-addressed frame cache + parallel segment cache.
  GPU backend: encode-only (documented).
- **Phase 13 — Agent intelligence**: hierarchical director
  (bible→script→beats→shots→build), role definitions + prompt files,
  text/audio/pacing/vision critics, transactional self-repair with composite
  score, checkpoints/branches/merge/diff, continuity checker + asset memory,
  budgets in the planner loop, run traces, live preview server, REPL,
  eval harness (`packages/eval` + 100 generated briefs), ~25 new tools
  (set_emotion, auto_direct, add_music/sfx/foley, duck/normalize, captions,
  particles, postfx, style packs, import/export, retime, diarize, beat sync,
  physics bodies, ragdoll, score/explain/serve/search...).
- **Phase 14 — Platform**: plugin SDK v2 (manifest validation, worker
  sandbox with network/exec denial + timeout, pack/install, CLI),
  REST/JSON-RPC API with job queue + optional bearer auth, Python thin
  client (`python/animatic`), Dockerfile + docker-compose. WASM build not
  produced (documented).
- **Phase 15 — Quality gates**: coverage measured (84.9% lines overall;
  audio 95.3%, rig 93.2%, core 88.9%, lipsync 86.6%, motion 78.2% vs 90%
  gate — partial), golden frames extended to 60 (physics/particles/postfx/
  Bangla/stylepack) + SSIM utility, `docs/CAPABILITIES.md` generated and
  CI-guarded alongside SCHEMA.md, v2 acceptance clips in `examples/out_v2/`.
  Mutation testing not run (documented).

## v1 (Phases 1–7) — summary

Core/rig/movement/lip-sync/render/agent layers per `docs/FINAL_REPORT.md`;
all v1 scenes load through the v2 schema migrations (v1→v2 tested).
