# Cookbook — 40 recipes

Each recipe is a short, real tool sequence. Start every project the same
way: `doctor` once, then `create_project`, build, `lint_scene`, render.
Recipe contact sheets live in `examples/gallery/clips/`.

## Recipe 1 — Vertical story short
`create_project` (1080x1920) → `add_character` ×2 → `add_dialogue` alternating → `add_captions` → `render_final`.

## Recipe 2 — Two-character argument
`add_character` ×2 → `set_emotion` per line → `add_dialogue` → `lint_scene` (expect zero errors) → `score_scene`.

## Recipe 3 — Walk across the stage
`add_character` → `add_action` walk with a distance → `set_camera` wide → `render_preview`.

## Recipe 4 — Dance to generated music
`add_music` → `sync_to_beat` (dance action lands on the grid) → `add_particles` sparkles → `render_preview`.

## Recipe 5 — Banana-slip gag
`add_action` walk → `enable_ragdoll` at the slip point → `add_sfx` thud → `auto_foley` → `render_preview`.

## Recipe 6 — Product demo from a brief
`build_from_brief` → `set_style_pack` clean look → `add_captions` → `render_final`.

## Recipe 7 — News bite
`create_project` 16:9 → `add_character` presenter → `add_dialogue` → `set_camera` medium shot → `add_captions`.

## Recipe 8 — Quiz card
`add_prop` card → `add_marker` question times → `add_dialogue` → `contact_sheet` to review frames.

## Recipe 9 — Lyric video
`add_music` → `add_captions` karaoke style → `apply_postfx` gentle bloom → `render_final`.

## Recipe 10 — Comedy skit with impact
`add_action` punch-style action → `add_sfx` impact → `add_transition` cut shake → `render_preview`.

## Recipe 11 — Crowd celebration
Many `add_character` calls → `formation` via `add_action` wave per fan is slow; use `sync_to_beat` group bounce → `add_music` crowd bed → `render_preview`.

## Recipe 12 — Dub a line longer
`retime_dialogue` with the new voice file → `run_lipsync_qa` → `lint_scene` → `render_preview`.

## Recipe 13 — Style swap comparison
`save_scene` base → `set_style_pack` variant A → `contact_sheet` → `load_scene` base → `set_style_pack` variant B → compare sheets.

## Recipe 14 — Neon night scene
`set_background` dark → `set_style_pack` neon → `apply_postfx` bloom → `render_preview`.

## Recipe 15 — Chalkboard explainer
`set_style_pack` chalkboard → `add_character` teacher → `add_dialogue` lessons → `add_captions`.

## Recipe 16 — Rubber-hose retro cartoon
`set_style_pack` rubberhose → `set_style` stepped timing → `add_action` dance → `render_preview`.

## Recipe 17 — Papercut storybook
`set_style_pack` papercut → layered `set_background` tones → `add_particles` dust motes → `render_final`.

## Recipe 18 — Physics crate drop
`add_physics_body` crate → `add_action` character watches → `auto_foley` from contacts → `render_preview`.

## Recipe 19 — Ragdoll tumble
`add_character` → `enable_ragdoll` with impulse at the fall → `set_camera` follow → `render_preview`.

## Recipe 20 — Emotion close-up
`add_character` → `set_camera` tight on face → `set_emotion` angry → `describe_frame` to verify readability.

## Recipe 21 — Sad goodbye
`set_personality` gentle profile → `set_emotion` sad → `add_dialogue` short line → `render_preview`.

## Recipe 22 — Nervous energy
`set_personality` fidgety profile → `set_emotion` fear → `add_action` idle fidget → `run_motion_qa`.

## Recipe 23 — Lip-sync QA pass
`run_lipsync_qa` → `explain_issue` on the worst code → `auto_direct` repair → re-run `run_lipsync_qa`.

## Recipe 24 — Motion QA pass
`run_motion_qa` → `lint_scene` → fix `foot-slide` by regenerating the walk → `score_scene`.

## Recipe 25 — Photosensitivity check
`run_flash_lint` → remove strobing postfx via `apply_postfx` changes → re-lint → `render_final`.

## Recipe 26 — Loudness pass
`normalize_loudness` to −14 LUFS → `duck_music` under dialogue → measure again with `render_preview` verification.

## Recipe 27 — Music under dialogue
`add_music` bed → `add_dialogue` lines → `duck_music` sidechain → `render_final`.

## Recipe 28 — SFX on the action beat
`add_action` jump → `add_sfx` whoosh at takeoff → `add_sfx` thud at landing → `auto_foley` fill.

## Recipe 29 — Branch a variant
`checkpoint` → `branch_scene` alt ending → edit branch → `diff_scenes` → `merge_scene` the keeper.

## Recipe 30 — Series continuity
`register_asset` recurring character → `search_assets` before adding props → `continuity_check` before `render_final`.

## Recipe 31 — Import an asset pack
`import_asset` layered art → `add_character` from imported parts → `save_scene` → `lint_scene`.

## Recipe 32 — Export a GIF loop
Build short scene → `export_as` GIF → verify duration and loop seam with `describe_timeline`.

## Recipe 33 — Export transparent web video
`export_as` WebM with alpha for overlays → check edges on `contact_sheet`.

## Recipe 34 — Batch variants from one brief
`build_from_brief` → `branch_scene` per variant → `set_style_pack` per branch → `render_final` each.

## Recipe 35 — Preview while editing
`serve_preview` → scrub timeline in the browser → `describe_timeline` in text → patch via `apply_patch`.

## Recipe 36 — Undo a bad patch
`apply_patch` → `lint_scene` shows new errors → `undo` → `lint_scene` clean → `redo` only if intended.

## Recipe 37 — Marker-synced action
`add_marker` beat points → `sync_to_marker` action starts → `add_action` at markers → `render_preview`.

## Recipe 38 — Camera push-in on the punchline
`set_camera` wide → `add_transition` push feel via camera move → `add_dialogue` punchline → `add_captions`.

## Recipe 39 — Render failed: doctor first
`doctor` → `describe_scene` state check → fix the reported cause → `render_frame` single frame → `render_final`.

## Recipe 40 — Full pipeline, brief to publishable
`doctor` → `build_from_brief` → `auto_direct` → `score_scene` ≥90 → `add_captions` → `normalize_loudness` → `render_final` → verify with `lint_scene`.

## Recipe — Studio Grade Score (v4)

Score any scene deterministically and act on the suggestions:

```
score_studio_grade {}                         // current project scene
score_studio_grade {path: "out/scene.json"}   // saved scene
score_studio_grade {scene: {...}, critic: {source: "rubric-panel", scores: {visualFinish: 88}}}
```

The result carries `overall`, nine `subscores` (with `metrics`, `notes`,
`source: code|critic|blend|n/a`), `certification {filmEligible, heroReady,
reasons}`, `qa`, `determinism`, `frameRanges` and `suggestions` (valid tool
calls such as `apply_postfx`, `add_action`, `add_dialogue`). Certification
requires overall ≥85, every applicable subscore ≥70, zero lint errors and a
stable determinism check; hero-ready requires ≥92.

## Recipe — Studio Character looks (v4 P1)

Cast from the curated studio catalog, then restyle in place:

```
list_character_looks {}
add_character {id: "hero", look: "rafi-student", x: 200, y: 300}
apply_character_look {character: "hero", look: "nadia-street"}
apply_character_look {character: "hero", accessories: ["turban", "necklace"], palette: {accent: "#f97316"}}
```

Looks cover outfits (`shirt, kurta, panjabi, sari, robe, jacket, hoodie,
dress`), hair (`side, tuft, ponytail, bald, hood, bun, curly, long, cap`),
accessories (`glasses, mustache, beard, earrings, bindi, necklace, scarf,
turban, watch, apron`), `hands: "five"` (20 finger bones) and face shapes
(`round, oval, square`). Direct API: `buildStudioLook(id, overrides)` or
`buildStudioCharacter(spec)` from `@animatic/character`.


## Recipe — Scene v3 look & light (v4 P2)

```
add_prop {id: "box", kind: "box", x: 320, y: 260, scale: 2, color: "#64748b"}
style_node {id: "box", blendMode: "screen", filter: {brightness: 1.1, dropShadow: {x: 4, y: 6, blur: 8, color: "#000000"}}, mask: {kind: "rect", x: -40, y: -40, w: 80, h: 80, rx: 14}, fillGradient: {kind: "linear", stops: [{at: 0, color: "#f97316"}, {at: 1, color: "#38bdf8"}]}}
add_light {id: "key", kind: "spot", x: 280, y: 120, color: "#fff2cc", intensity: 0.8, radius: 360, spread: 1.1, softness: 0.6}
set_camera_lens {vignette: 0.25, dof: 3, focusY: 0.5, focusRange: 0.25, bloom: 0.3, bloomRadius: 8}
apply_patch {ops: [{op: "replace", path: "/settings/background/gradientAngle", value: 45}]}
render_preview
```

Light/lens values can be animated with tracks (`key.light.intensity`,
`camera.lens.vignette`, etc.). `style_node {id, clear: true}` resets node look
properties; pass `filter: null`, `mask: null` or `fillGradient: null` to clear
one field.

## Recipe — Craft polish: texture, line style, overlap (v4 P3)

```
add_character {id: "hero", look: "rafi-student", x: 200, y: 300}
add_action {character: "hero", action: "wave", at: 0.2}
set_texture {kind: "paper", opacity: 0.35, strength: 0.55, seed: 7, blend: "multiply"}
set_line_style {weight: 1.35, taper: 0.45, roughness: 1.4, ink: "#1f2937", seed: 3}
polish_overlap {omega: 14, damping: 0.45, lag: 0.04}
render_preview
```

Textures (`paper, canvas, halftone, watercolor, grunge, scanlines`) composite
over the graded frame under screen-space captions and are skipped for
transparent output; `set_texture {clear: true}` and `set_line_style {clear: true}`
reset. Line polish scales stroke widths and overrides line-colored outlines;
roughness applies to shape strokes and taper to open shape strokes. Overlap
polish rewrites plain scalar tracks whose target ends with `.rot` (choose another
`suffix` if needed), adds a damped settle tail back to the authored final pose,
and skips clipped/looped/offset/time-scaled tracks; `undo` reverts it. Direct
API: `@animatic/craft` (`generateTexture`, `applyTextureToRaw`,
`roughenPolyline`, `ribbonOutline`, `applyOverlapPolish`).

## Recipe — Part-Kit Character Studio & 2.5D multiplane scene (v4 extension)

```
list_part_catalog {}
create_part_scene {
  backdrop: "dhaka-riverfront", angle: "eye-level", aspect: "16:9", seed: 17,
  title: "ঢাকার সকাল · 2.5D", subtitle: "Part-Kit Character Studio",
  cast: [
    {id: "h", template: "haripada-babu-pro", x: 360, depth: 120, headYaw: -0.2},
    {id: "a", template: "ayesha-sari-pro", x: 640, depth: 0},
    {id: "r", template: "rafi-street-student", x: 920, depth: -110, headYaw: 0.25}
  ],
  lines: [{who: "h", text: "সুপ্রভাত, ঢাকা!"}]
}
render_preview
```

Build or restyle individual characters and move them through depth or camera
angles:

```
add_part_character {id: "hero", template: "nusrat-artist-coral", x: 420, y: 560, depth: 60, hand: {poseR: "peace"}, leg: {footStyle: "sneaker"}}
edit_character_parts {character: "hero", head: {shape: "heart", hairStyle: "ponytail"}, mouth: {set: "vis15", style: "soft"}}
set_scene_angle {angle: "three-quarter-left", turnHeads: true}
animate_depth_move {character: "hero", toX: 700, toDepth: -80, duration: 3.2}
set_head_angle {character: "hero", yaw: 0.6, pitch: 0.1, at: 3.4, duration: 0.5}
render_preview
```

Scene angles (`eye-level`, `three-quarter-left/right`, `side-profile`,
`low-angle`, `high-angle`, `birds-eye`, `worms-eye`, `dutch-tilt`,
`over-the-shoulder`, `diagonal-raking`, `intimate-closeup`) set camera
yaw/pitch/zoom/rot and enable `depth25d` back-to-front plane sorting; depth
values are world px (`>0` farther/smaller, `<0` closer/larger). Backdrops:
`dhaka-riverfront`, `stage-night`, `studio-office`, `market-alley`. Cast
templates come from `CHARACTER_TEMPLATES` (12 part-built characters with
explicit head/mouth/hand/leg specs); unknown templates/speakers are rejected.
Direct API: `@animatic/character` (`buildPartCharacter`, `customizePartCharacter`,
`CHARACTER_TEMPLATES`), `@animatic/core` (`projectMatrix25D`,
`depthPerspectiveScale`), `@animatic/motion` (`SCENE_ANGLE_PRESETS`,
`applySceneAngle`, `moveDepthTracks`, `headTurnTracks`), `@animatic/templates`
(`buildScene25D`). See `docs/PARTKIT_AND_2_5D.md`.
