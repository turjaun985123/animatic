# Decisions

Ambiguities resolved in the simplest extensible way (per mission instructions).

1. **Package manager / runtime.** pnpm workspaces; TypeScript executed with
   `tsx` in dev/tests and type-checked with `tsc --noEmit`. Package entry
   points are `src/index.ts`; cross-package imports use `@animatic/*` aliases
   resolved by tsconfig paths (tsx + vitest). This keeps a single source of
   truth and avoids a fragile emit step.
2. **Raster backend.** skia-canvas (CPU, headless, prebuilt binaries verified)
   is the primary Canvas backend. An SVG backend produces identical
   `FrameState` as SVG for debugging/crisp export. If skia-canvas is missing,
   `renderFrameSvg` still works and PNG export reports a structured error.
3. **MCP server.** Uses `@modelcontextprotocol/sdk` (`McpServer` + stdio
   transport) when available; tool schemas are the same zod schemas as the
   in-process tool API. A manual JSON-RPC fallback is not shipped — the SDK is
   a declared dependency.
4. **Animation data model.** Motion generators emit *tracks* on named channels
   (`<character>.<boneRole|root|mouth|jaw|blink|gaze|brow>`). Bones are
   addressed by role (`head`, `upperArm_L`, …), never by index, which gives
   retargeting for free. Sampled generators bake keys at the scene fps with
   linear interpolation; foot planting is exact by construction.
5. **Spring bones.** Deterministic verlet simulated from `t=0` at a fixed
   substep (1/240 s), with the result at time `t` read from a checkpoint cache
   rebuilt deterministically. No hidden state survives a `renderFrame` call:
   the simulation is a pure function of `(rig, poseAt, t, seed)`.
6. **Lip-sync without transcript.** `AcousticAligner` maps energy → jaw
   openness, spectral centroid → wide/round class, ZCR + high-band energy →
   fricative/teeth, post-silence bursts → bilabial closure.
7. **Synthetic speech for tests/examples.** A deterministic formant
   synthesizer (`lipsync/synth.ts`) renders speech-like WAVs from phoneme
   sequences, so tests and E2E need no downloads and no TTS service.
8. **Parallel rendering.** Frame ranges are rendered by child processes
   (`node --import tsx range-render`) writing raw frames to per-range pipes
   that each drive ffmpeg; segments are concatenated. Frame *content* is
   identical to sequential rendering (hash-verified); container bytes may
   differ at segment joins, which is documented rather than hidden.
9. **Identity of `at(label)`.** Timeline markers are named times; generators
   and tool calls accept `at: "label"` or a numeric second. Resolution happens
   once, at build time, against the current scene.
10. **Text rendering.** skia-canvas uses its bundled font stack; the engine
    never assumes a display font server. Subtitle/caption nodes are plain
    text nodes positioned by the planner/agent.
11. **Track channel resolution (sequential actions).** When several tracks
    target one channel, resolution is: within-window (later track wins,
    additive adds) → last ended track holds its final value → earliest
    upcoming track holds its initial value. This lets baked actions chain
    (walk → wave → walk) without hold-before-start overrides popping the
    character to a future position. Motion generators bake *full-body*
    tracks (every bone + root channel at every sample) so an action fully
    owns its window and never inherits a predecessor's held pose.
12. **GPU rendering is the default.** `renderVideo` probes hardware encoders
    (VAAPI → NVENC → VideoToolbox) with an actual 1-frame test encode and
    uses the first that works; software libx264 is the explicit fallback
    (`gpu:false` / `ANIMATIC_GPU=0`). Honest scope: the GPU accelerates the
    H.264 encode; frame rasterization remains skia-canvas (CPU). Pixels are
    identical either way (frame-hash determinism).
13. **Screen-space captions.** Text nodes with `screenSpace:true` are drawn
    in output-pixel space after the camera transform (with a dark bar behind
    measured text), so burned-in subtitles stay readable during camera
    closeups. Projects also emit an SRT sidecar. The render pipeline can mux
    it as a soft `mov_text` track (`subtitleTrack` option), but shipped
    projects keep burned-in captions ONLY: enabling both makes players show
    the same text twice (double subtitles).
14. **Locomotion seams.** Walk/run cycles blend into/out of standing in
    *world* space over the first/last step: a planted foot stays world-fixed
    until it lifts, travels through the air, and lands on its cycle position.
    Steady-state stance slide is 0px/s by construction (phase from distance). QA
    measures slide only during vertically-still planted intervals.
15. **Realism post-fx is opt-in per scene/render, deterministic by frame.**
    `scene.style.grade` (cinema/noir/vivid/soft), `grain` (seeded tile drawn
    with per-frame offset), and render options `motionBlur` (3-tap shutter
    blend) and `loudnorm` (default on, −14 LUFS) layer over the exact same
    raster; frame hashes remain reproducible for a given (scene, t, fx) tuple.
16. **Multi-track dialogue mixes down to one AAC stream** in the render
    pipeline (adelay + amix + loudnorm + limiter). Mapping each line to its
    own MP4 audio track (the naive mux) breaks playback in players that only
    honor the first track — verified by ffprobe stream counts in tests.
17. **Coverage tooling is dev-only** (`@vitest/coverage-v8@3`, pinned to the
    vitest 3 line): measured line coverage 84.9% overall (audio 95.3, rig
    93.2, core 88.9, lipsync 86.6, motion 78.2) vs the 90% gate — recorded as
    PARTIAL, not hidden. No runtime dependency added.
18. **Parallel segment cache + frame cache**: the parallel render stores each
    finished range segment content-addressed under `cacheDir/segments`;
    identical re-renders copy segments instead of re-rasterizing (measured
    4.5x wall speedup on the 12s 1080x1920 cache demo, frame-identical).
    Per-layer subtree caching remains future work.
19. **Single-track loudness targets converge by measurement**: ffmpeg's
    single-pass loudnorm undershoots (-15.7) when true-peak headroom blocks
    linear gain, and its alimiter adds makeup gain per pass. Single-track
    renders therefore pre-normalize via iterative measure->gain->softclip
    renders to -14 LUFS (measured -14.03 on the dance acceptance clip).
    Multi-track mixes keep the single-pass graph loudnorm.
20. **ffmpeg exit handling**: exit promises are captured at spawn time and
    stdout is drained, so a fast-failing ffmpeg (e.g. missing audio input)
    surfaces as a thrown error with stderr instead of a silent hang/exit.
21. **Local TTS intelligibility over gated-buzz convenience**: the formant
    synth was rewritten as a Klatt-style parallel-resonator synth with
    continuous phase and interpolated formant/amplitude trajectories. The
    old synth's per-phoneme gating had accidentally flattered the aligner
    (artificial boundary notches); the corpus was re-measured honestly
    against continuous speech (median onset 63ms -> 42ms after VAD fixes,
    closure 0.70 -> 0.53). VAD thresholds are now peak-relative-capped so
    dense loud speech cannot fragment segments to vowel cores.

## v4 "Studio Grade" decisions

23. **SGS is a deterministic rubric, not a human oracle.** The Studio Grade
    Score (SGS, `packages/agent/src/sgs.ts`, tool `score_studio_grade`,
    re-exported from `packages/eval`) computes nine weighted subscores
    (character 15, acting 15, motion craft 15, visual finish 15, lip-sync/voice
    10, cinematography/editing 10, story/pacing 10, sound 5, technical 5) from
    measurable scene/track/renderFrame evidence. Dimensions with no applicable
    content return `null` (`n/a`) and are excluded from the weighted mean.
    Certification requires overall ≥85, every applicable subscore ≥70, zero QA
    errors and stable determinism. Hero shot ≥92. Values are deterministic
    heuristics; human calibration anchors are a separate, currently empty
    dataset and must not be fabricated. External critic scores blend 60/40
    only when explicitly supplied.
24. **Phase 0 baseline artifacts are frozen, not cosmetic.** `eval/baseline-v3/`
    holds 12 rendered Look Reel clips, contact sheets, sampled frame hashes and
    SGS (mean 64.5, 0/12 certified). Future visual changes must show the delta
    and intentional golden updates are logged. `eval/briefs-v3-frozen/` keeps
    the 100 v3 briefs as a regression-only set with a SHA-256 manifest; new
    hard evaluation is a separate suite (v4).
25. **Renderer profiling measures stage costs honestly.** `tools/profile-render.ts`
    samples 24 frames of a representative 60 s 1080×1920 Short and a 30-frame
    encode; results are extrapolated and labelled as such. Phase 0 found the
    JS post-FX stack (bloom/posterize) at ~190 ms/frame (73% of frame time):
    sequential 0.12× realtime with stack, 0.43× without. Optimizing post-FX and
    measuring real throughput is a v4 performance task, not a tuned threshold.

26. **Studio Character v2 lives in `@animatic/character`, not inside the rig.**
    The rig stays the deterministic bone/animation substrate; the new package
    owns validated specs (zod), styling (outfit, hair, accessories, hands,
    face, palette, build proportions), 8 curated looks, and pure
    `customizeCharacter` restyling. `add_character` accepts looks/styles, and
    two new tools (`list_character_looks`, `apply_character_look`) preserve
    node transforms and tracks. Five-finger hands reuse `attachHands`; legacy
    characters with no new params render byte-identically (goldens unchanged).
27. **Spring cache evaluation order bug fixed (determinism).** While testing
    studio looks we found `springOverrides` seeded its checkpoint search with
    `entry.checkpoints[0]` even when that checkpoint was later than the
    requested time, so re-rendering an earlier time after a later time changed
    the frame (violating cache-vs-cold determinism). The search now only
    considers checkpoints with `t <= requested + 1e-9`. Regression tests cover
    out-of-order/replayed times in `tests/character.test.ts`.


28. **Scene v3 is additive look/light, with legacy output frozen.** Scene schema
    version 3 adds optional per-node `blendMode`, `filter` (blur/brightness/
    contrast/saturate/hueRotate/grayscale/sepia/dropShadow), `mask` (local
    rect/ellipse/polygon), shape `fillGradient` (linear/radial stops), a
    `light` node (`ambient|point|spot` with color/intensity/radius/spread/
    direction/softness/mode) and camera `lens` (`vignette`, `dof`, `focusY`,
    `focusRange`, `bloom`, `bloomRadius`). v1→v2→v3 migration is idempotent and
    non-mutating; new projects write version 3. Legacy nodes omit the new
    fields so legacy scene JSON, FrameState defaults (`lights: []`, neutral
    lens) and all legacy render paths stay byte-identical. `background.
    gradientAngle` defaults to 90° (legacy vertical gradient).
29. **Look/light render order and tools.** Per-node blend/filter/mask apply
    inside the node save/restore; gradient fills map local stops through the
    node matrix into world space; lights draw camera-aware in screen space via
    radial/composite gradients; lens DOF/bloom/vignette run after scene nodes
    and before overlays/grade/captions. Light fields and `<camera>.lens.*` are
    ordinary track channels. Agent surface adds `add_light`, `set_camera_lens`
    and `style_node` (80 tools total).
30. **Post-FX hot path moved to native Skia blur + typed-array fast paths.**
    `applyPostFx` now uses native `ctx.filter = blur(...)` for bloom blur,
    LUT/u32 posterize, and u32 bloom threshold/combine. This intentionally
    changes the bloom blur kernel slightly vs the old JS Gaussian; the affected
    goldens (`D-postfx` in `tests/golden60.test.ts` and `style-neon` in
    `examples/gallery/manifest.json`) were updated with this reason logged in
    `CHANGELOG.md`. Render profile improved from 0.12× to ~0.18× realtime
    (stack ~191→~70 ms/frame) but remains **FAIL** vs the ≥3.5× throughput
    target; this is reported honestly, not hidden by loosening thresholds.
31. **Craft polish is a separate pure package, additive on scene style.**
    `@animatic/craft` owns three deterministic primitives: procedural texture
    overlays (`paper`, `canvas`, `halftone`, `watercolor`, `grunge`, `scanlines`
    generated from integer hash noise, never wall-clock/PRNG global state),
    line polish (weight multiplier, open-path taper, deterministic edge
    roughness, ink color override) and scene-level overlap polish (damped
    spring resampling of scalar rotation tracks with optional lag). No scene
    schema version bump: the existing open `scene.style` record stores
    validated `texture` and `lines` specs; `FrameState` carries a shallow copy
    of `scene.style` so every render entry point resolves the same craft style
    without core importing craft. Renderer applies craft lines to shape strokes
    and character outline/limb strokes (`line.weight` scales widths,
    `line.ink` overrides line-colored outlines, `roughness` applies to shape
    strokes and `taper` to open shape strokes), and composites cached texture
    overlays after grade/grain and before screen-space captions (skipped for
    transparent-alpha output and applied once after deferred grade on the
    motion-blur stream path).
    Legacy scenes lack these style keys, so all legacy goldens stay
    byte-identical. Overlap polish stores its parameters in `style.overlap`
    for provenance and never mutates the input scene; it only rewrites plain
    scalar tracks ending in `.rot` (or the requested suffix) with 2+ keys,
    integrating a second-order spring and appending a bounded settle tail to
    the authored final key value.
    Three tools are added: `set_texture`, `set_line_style`, `polish_overlap`
    (83 tools total). SVG export still omits craft texture/line fields, logged
    as a limitation.
32. **Part-Kit Character Studio & 2.5D depth are opt-in extensions of the
    existing scene model, ported onto v4 rather than replacing it.**
    The attached part-kit/2.5D work came from an older scene-v2 fork, so it
    was integrated module by module: `buildPartCharacter` /
    `customizePartCharacter` / 12 `CHARACTER_TEMPLATES` in `@animatic/character`,
    an opt-in part renderer (`params.partKit === true`) in
    `packages/render/src/partKitDraw.ts` (legacy character params still take
    the original `characterDraw.ts` path, and Part-Kit strokes honor P3 craft
    `weight`/`ink`), optional node `depth` and camera `yaw`/`pitch` in the scene
    v3 schemas (no version bump; absent/zero keeps legacy matrices identical),
    pinhole projection + back-to-front depth sorting in `sceneEval.ts`
    (projection applied once per rendered leaf from raw parent matrices, fixing
    the fork's double projection), and `@animatic/motion` helpers for 12 scene
    angle presets, depth movement and head turns plus `@animatic/templates`
    `buildScene25D` (4 depth backdrops, dialogue lip-sync, screen-space titles
    and captions). Unknown cast templates/speakers and duplicate cast ids are
    rejected strictly. P2 look/light/lens and P3 craft behavior are preserved
    on projected nodes. Seven new agent tools (`list_part_catalog`,
    `add_part_character`, `edit_character_parts`, `set_scene_angle`,
    `animate_depth_move`, `set_head_angle`, `create_part_scene`) bring the
    unified executor to 90 tools. This is still a procedural pinhole/depth
    engine (no WebGL, no 3D meshes); screen-space caption plates now apply
    only to center-aligned text so left-aligned titles stay unplated. SVG
    export still omits v3/2.5D look fields.
