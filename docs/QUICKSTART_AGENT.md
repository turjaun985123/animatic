# Quickstart for agents — brief to MP4

This recipe is tested by `tests/quickstart-agent.test.ts`. It runs every call
through `createFullExecutor`, checks `lint_scene` has 0 errors, and renders a
valid MP4. For small test renders, pass explicit `width`, `height` and `fps`
to `render_final`; omit them for the real render.

## Golden loop

`list_capabilities` → build → `lint_scene` → `describe_frame` →
`score_studio_grade` → `render_final`.

## Recipe A — Vertical Short (default)

Goal: two characters, two lip-synced lines, v3 look and craft polish.

| # | Tool | Input |
|---|---|---|
| 1 | `list_capabilities` | `{}` |
| 2 | `create_project` | `{name:"hello-short", width:1080, height:1920, fps:30, aspect:"9:16", background:"#0f172a", backgroundTo:"#1e3a8a"}` |
| 3 | `add_character` | `{id:"mia", look:"ayesha-teacher", x:300, y:1500, height:520}` |
| 4 | `add_character` | `{id:"leo", look:"rafi-student", x:760, y:1500, height:520}` |
| 5 | `add_dialogue` | `{character:"mia", text:"Hello everyone, welcome to the show!", emotion:"happy"}` |
| 6 | `add_dialogue` | `{character:"leo", text:"Great to be here with you all.", emotion:"happy"}` |
| 7 | `set_emotion` | `{character:"mia", emotion:"happy"}` |
| 8 | `set_camera_lens` | `{camera:"camera", vignette:0.2}` |
| 9 | `set_texture` | `{kind:"paper", opacity:0.1}` |
| 10 | `set_line_style` | `{weight:1.2}` |
| 11 | `lint_scene` | `{}` — fix any errors before step 13 |
| 12 | `describe_frame` | `{t:1}` — check position, mouth, gaze in text |
| 13 | `score_studio_grade` | `{lint:true}` — read subscores and suggestions |
| 14 | `save_scene` | `{path:"scene.json"}` |
| 15 | `render_final` | `{output:"out.mp4"}` |

`add_dialogue` starts at the end of the timeline by default and returns
`{start, end, audio}`. `render_final` uses the vertical `shorts` preset by
default (1080×1920@30).

Notes from the tested run:
- `add_character` with `look` takes a studio look ID. Valid IDs:
  `haripada-classic`, `ayesha-teacher`, `rafi-student`, `nusrat-artist`,
  `raja-villain`, `bua-elder`, `chhotu-child`, `nadia-street`. Use `preset`
  for `haripada-babu`, `ayesha`, `rafi`, `nusrat`, or `kind` for
  `stickman`/`blob`/`humanoid`. A wrong ID returns the valid list in `hint`.
- Step 11 in the tested run: 0 errors, 0 warnings, 2 infos (`limb-lock`,
  which is fine for a standing pose).

## Variation 1 — Dialogue scene from a template

Use a template when the brief fits a known format. `fill_template` validates
slots and returns `TEMPLATE_FILL_INVALID` with the missing slot names.

1. `create_project {name:"dialogue-scene", width:1280, height:720, fps:30, aspect:"16:9"}`
2. `fill_template {template:"explainer", data:{title:"How Rivers Shape Valleys", lines:["Rivers carve valleys over thousands of years.", "That is why valleys widen near their mouths."]}, apply:true}`
3. `lint_scene {}` — expect 0 errors
4. `render_final {output:"out.mp4"}`

Templates: `explainer`, `product-demo`, `story-short`, `news-bite`, `quiz`,
`tutorial`, `comedy-skit`, `lyric-video`, `testimonial`, `countdown-list`,
`before-after`, `announcement`, `bangladesh-starter`.

## Variation 2 — 2.5D Part-Kit scene

1. `create_project {name:"part-scene", width:1280, height:720, fps:30}`
2. `create_part_scene {replace:true}` — 4-plane Dhaka riverfront backdrop,
   Part-Kit cast, dialogue and lip-sync. Default options lint clean
   (0 errors).
3. `set_scene_angle {angle:"three-quarter-left", yaw:18, pitch:-4}` — valid
   angles are listed in the error `hint` if you pass a wrong one.
4. `lint_scene {}` — expect 0 errors
5. `render_final {output:"out.mp4"}`

Do not cut the scene duration after `create_part_scene`: a shortened
duration can trim a walk mid-step and cause `foot-slide` errors. Pass a full
`duration` only together with matching choreography.

## Variation 3 — Add craft to an existing scene

For any scene built with base tools, raise visual finish before the final
render:

```
set_camera_lens {camera:"camera", vignette:0.25, bloom:0.2, dof:0.15}
add_light {id:"key", kind:"spot", x:540, y:200, color:"#ffe9c7", intensity:0.5, radius:700, mode:"soft-light"}
set_texture {kind:"paper", opacity:0.12, blend:"multiply"}
set_line_style {weight:1.3, taper:0.2, roughness:0.15}
polish_overlap {lag:0.08}
lint_scene {}
score_studio_grade {lint:true}
```

All inputs are optional except those marked required in
[tools.json](tools.json).

## Tests for this doc

`tests/quickstart-agent.test.ts` runs Recipe A and Variations 1 and 2 through
`createFullExecutor`, checks `docs/tools.json` has every executor tool exactly
once, and asserts a valid MP4 (MP4 header `ftyp`, size > 1 KB).
