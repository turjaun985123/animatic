# FAQ & QA Issue Codes

Run `lint_scene` (or `score_scene`) after building; every issue carries a
code, severity (error/warning/info), node, time range and a hint. The
self-repair loop (`auto_direct` + repair) fixes most errors automatically.

## QA codes

| Code | Severity | Meaning | Fix |
|---|---|---|---|
| `offscreen-character` | error | Character outside the frame during its action | Move the character/action start inside the frame, or widen the camera zoom |
| `character-overlap` | warning | Two characters occupy the same space | Space starts apart or stagger action times |
| `motion-jitter` | error | Velocity discontinuity (pop) on a character | Blend overlapping tracks; avoid two actions writing root channels at the same time without a transition |
| `motion-too-fast` | warning | Implausibly fast movement | Reduce speed/intensity or lengthen duration |
| `limb-lock` | info | Limb fully straight for a stretch | Usually fine when standing; bend the joint if it reads as a lock |
| `foot-slide` | error | Planted foot slides during locomotion | Distance-phased cycles prevent this by construction; check terrain/track edits after generation |
| `dialogue-overlap` | error/warning | Two lines audible at once | Space `at` times by the previous line's end (sequential `add_dialogue` does this) |
| `av-length-mismatch` | error | Scene duration shorter than tracks/dialogue, or audio ends after scene end | Extend `/duration` (the issue includes a suggested patch) |
| `mouth-qa` | error | Lip-sync metrics out of bounds (flicker/onset/closure) | Run `run_lipsync_qa`, then `auto_direct` repair or stronger aligner settings |
| `text-too-small` | warning | Font size below readable 12 | Increase `fontSize` |
| `text-safe-area` | warning | Text breaches the 5% safe area mid-clip | Move inside the guides (`set_camera` framing helps) |
| `photosensitive-flash` | error | Flash rate/intensity above WCAG-style thresholds | Reduce strobe/flash effects; check `run_flash_lint` |
| `photosensitive-red-flash` | error | Saturated red flashing | Remove rapid red alternation |
| `continuity-costume` | warning | Costume/outfit changes mid-scene without a cut | Keep params constant per scene or add a cut/transition |
| `continuity-eyeline` | warning | Gaze direction breaks across a cut | Match eyelines; use `gazeTracks` toward the interlocutor |
| `continuity-screen-direction` | warning | Movement direction flips across a cut (180° break) | Keep travel direction consistent or motivate with a camera move |

## Common questions

**Why is there no audio / wrong audio in my MP4?**
Dialogue referenced by relative path resolves against the render `baseDir`.
If you move a scene file, keep its `.animatic-audio` folder beside it or
pass `baseDir`. Parallel renders fall back to sequential with a warning when
a segment step fails — check the warnings array.

**Why double subtitles?**
Burned-in screen captions plus a soft `mov_text` track play together in most
players. Ship one: burned-in (default for projects) or soft track
(`subtitleTrack` render option), not both.

**Why is loudness not exactly −14 LUFS?**
Multi-track mixes use single-pass loudnorm in the mix graph (≈±2 LU).
Single-track renders are pre-normalized iteratively to −14 ±0.5 (measured).
Use `normalize_loudness` after render to verify, and check with ffmpeg's
loudnorm print.

**A render looks wrong after an edit — what changed?**
`diff_scenes` shows node/track-level changes between two scene JSONs;
`describe_frame` explains what is on screen at a time in text. Re-run
`lint_scene` — most visual defects map to the codes above.

**Which voice will Bangla dialogue use?**
Local formant synth by default; ElevenLabs Bangla when `ELEVENLABS_API_KEY`
and voice IDs are configured. No network is used without a key. See
`docs/BANGLA.md`.

**Is rendering deterministic across machines/workers?**
Yes by design: `renderFrame(scene, t)` is pure, sims checkpoint from t=0,
and frame caches are content-addressed. Golden-frame tests (60 frames +
40-clip gallery) fail on any drift.

**How do I check the environment?**
Run `doctor`: node, ffmpeg, GPU encoder probe, skia raster, CPU cores,
Bengali font presence, cache writability and installed plugins, with fix
hints.
