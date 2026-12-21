# Animatic — Agent Guide

Written for an LLM agent (possibly without vision). Everything you need to go
from a text brief to a finished MP4 using only the tool API. The same 94 tools
are exposed over MCP (stdio), the CLI, the HTTP API and in-process via
`createFullExecutor` / `registerAllTools` (single source of truth). Full
generated tool list: [CAPABILITIES.md](CAPABILITIES.md); schemas:
[SCHEMA.md](SCHEMA.md).

**Golden rule:** build → `lint_scene` → `describe_frame` / `contact_sheet` →
fix from suggested patches → `render_final`. Never render final with lint errors.

## Tool cheatsheet

| Tool | Purpose |
|---|---|
| `create_project {width,height,fps,aspect?,background?,backgroundTo?}` | fresh scene (adds camera + overlay nodes). Aspects: `16:9`, `9:16`, `1:1`, `4:3` |
| `add_character {id, kind?, preset?, look?, x, y, height?, colors?, outfit?, hairStyle?, accessories?, hands?, gloves?, face?}` | Add a rigged character: stickman/blob/humanoid, a Bangladeshi preset, or a Studio Character v2 look with outfit/hair/accessory/five-finger-hand styling. |
| `add_prop {id,kind,x,y,scale?,color?}` | ball, box, pointer, microphone, chair, table, lamp, heart, star, arrow, coin, tree |
| `set_background {kind?\|color?,gradientTo?}` | kinds: `studio`, `outdoors`, `room`, `stage` |
| `set_camera {x,y,zoom,rot?,at?,duration?}` | static, or animated pan from current camera over `duration` starting at `at` |
| `add_dialogue {character,text?,audio?,emotion?,at?}` | text → local Bangla/English formant TTS + lip-sync; or WAV/mp3 path. Returns measured start/end. Default `at` = end of timeline |
| `add_action {character,action,at?,params}` | see action list below |
| `move_character {character,to:{x,y},at?}` | walk to a point (arrive profile) |
| `sync_to_marker {marker,character?,action?}` | resolve a marker label, run an action exactly there |
| `add_marker {name,t}` | labels are addressable as `at: "name"` everywhere |
| `add_transition {transition,at?,duration?}` | cut / fade / wipe / iris / slide on the overlay |
| `set_style {background?,characterColors?}` | recolor background / characters |
| `apply_patch {ops}` | RFC 6902 JSON Patch (atomic, undoable). Paths like `/nodes/2/transform/x` |
| `undo` / `redo` | full-scene snapshots |
| `lint_scene` | QA critic — issues carry `suggestedPatch` where machine-fixable |
| `describe_frame {t}` | **text perception**: per-node screen/world pos, bbox, pose, mouth viseme, gaze, off-screen/overlap flags |
| `describe_timeline` | ASCII timeline (dialogue `#`, clips `=`, motion `+`, markers `M`) |
| `describe_scene` | settings, nodes, characters, dialogue, markers |
| `contact_sheet {times?,path?}` | PNG grid (for vision-capable agents; also logs times) |
| `render_frame {t,path?,svg?}` | single-frame PNG (+ optional SVG) |
| `render_preview` | low-res full-scene MP4 |
| `render_final {output?,preset?,workers?}` | `shorts` = 1080×1920@30 H.264+AAC. GPU encode is probed automatically |
| `run_lipsync_qa {character?}` | mouth offset / closed-on-speech / flicker per line |
| `run_motion_qa` | foot-slide / jitter / too-fast subset of lint |
| `list_capabilities` | full tool list + actions + skills (call this first) |
| `save_scene` / `load_scene {path}` | JSON persistence (v1/v2 auto-migrate to v3, backward compatible) |

## v3 craft + pipeline tools (all on the same executor)

| Tool | Purpose |
|---|---|
| `plan_motion {text, actors?, apply?, groundY?, sceneWidth?}` | Natural-language motion → validated MotionPlan → deterministic tracks → prospective lint (optional apply). |
| `fill_template {template, data, apply?}` | Fill any of 13 templates (explainer, product-demo, story-short, news-bite, quiz, tutorial, comedy-skit, lyric-video, testimonial, countdown-list, before-after, announcement, bangladesh-starter). Invalid slots return structured `TEMPLATE_FILL_INVALID`. |
| `doctor_rig {character}` / `auto_rig_svg {svg?\|path?, id?, x?, y?, add?}` | Rig Doctor RD001–RD013 on a rig; build a deterministic character rig from named-layer SVG bone groups. |
| `score_acting {character, emotion?, gazeTarget?, actionBeats?, times?}` / `repair_acting {…, apply?}` | 8-metric acting score + transactional repair. |
| `lint_brand {kit}` | Brand-kit lint (BR001–BR006) on the current scene. |
| `start_studio {port?}` | Start the local JSON-Patch Studio server/UI for the current project. |
| `localize_scene {to, from?, translations?, audioDir?, targetLufs?}` | Unattended localization to supported packs (bn, en, hi, ur, ar, es, fr, pt, id, tr, ja, zh): translate (optional dictionary), re-voice, re-align, reflow captions, loudness-match, QA. Unknown pack → `LOCALIZE_FAILED`. |
| `batch_run {template, rows, baseData?, outDir?, workers?, width?, height?, fps?, seed?}` / `render_farm {outDir?, cacheDir?, workers?, …}` | Journaled resumable template batch + manifest verifier; GOP-aligned parallel render farm with hash-identical stitch. |
| `publish_plan {profile?, title?, description?, hashtags?, …}` | Prepare metadata, ranked thumbnails, A/B variants and a dry-run upload manifest (never uploads). |
| `review_gate {comments?, score?, minScore?, maxErrors?, applyCommentPatches?}` / `semantic_merge {base, ours, theirs, apply?}` | Approval gate/comments and three-way semantic scene merge. |
| `score_studio_grade {scene?, path?, times?, critic?, lint?}` | Deterministic Studio Grade Score (0–100): 9 weighted subscores, QA + determinism checks, certification flags, frame ranges and actionable tool suggestions. Optional critic panel `{source, scores}` blends 60/40 with code metrics. |
| `list_character_looks {}` | Studio Character v2 catalog: 8 curated looks + valid outfits, hair styles, accessories, hands and face shapes. |
| `apply_character_look {character, look?, outfit?, hairStyle?, accessories?, hands?, gloves?, face?, palette?, height?}` | Restyle a character in place (curated look rebuild or style patch) without touching its node position or animation tracks. |
| `add_light {id, kind?, x?, y?, color?, intensity?, radius?, spread?, direction?, softness?, mode?}` | Add a scene v3 camera-aware light node (`ambient`/`point`/`spot`); intensity/radius/spread/direction/color can be keyed with tracks. |
| `set_camera_lens {camera?, vignette?, dof?, focusY?, focusRange?, bloom?, bloomRadius?, clear?}` | Set camera lens effects; track `<camera>.lens.<field>` (e.g. `camera.lens.vignette`). `clear:true` removes lens. |
| `style_node {id, blendMode?, filter?, mask?, fillGradient?, clear?}` | Apply scene v3 look styling to a drawable node: blend mode, CSS-like filter/dropShadow, local rect/ellipse/polygon mask, shape gradient fill (`null`/`clear:true` resets). |
| `set_texture {kind?, opacity?, strength?, scale?, seed?, blend?, color?, angle?, density?, clear?}` | Deterministic procedural texture overlay (`paper`, `canvas`, `halftone`, `watercolor`, `grunge`, `scanlines`) composited after grade/grain under captions; skipped for transparent output; `clear:true` removes it. |
| `set_line_style {weight?, taper?, roughness?, ink?, seed?, clear?}` | Craft line polish: stroke weight multiplier, open-path taper, deterministic roughness and ink color override for shape and character line-colored outlines; `clear:true` resets. |
| `polish_overlap {omega?, damping?, lag?, suffix?, fps?}` | Follow-through/overlap polish for plain scalar rotation tracks (`.rot` suffix by default): deterministic damped-spring resampling with settle tail; clipped/looped/offset/time-scaled tracks are skipped; undoable. |

## Part-Kit Character Studio & 2.5D tools

| Tool | Purpose |
|---|---|
| `list_part_catalog {}` | Catalog of Part-Kit enums (7 head shapes, 6 noses, mouth/viseme styles, 8 hand poses, cuffs/sleeves, 6 shoe styles, trouser fits, hair/outfits), 12 `CHARACTER_TEMPLATES` with full part specs, 12 scene-angle presets and 4 2.5D backdrops. |
| `add_part_character {id, template?, spec?, x?, y?, depth?, flipX?, head?, mouth?, hand?, leg?}` | Add a deeply customizable Part-Kit character from one of the 12 templates with head/mouth/hand/leg overrides and optional 2.5D depth. |
| `edit_character_parts {character, head?, mouth?, hand?, leg?, outfit?, accessories?, palette?}` | Restyle head/mouth/hand/leg/outfit/accessories/palette on an existing character, preserving its id, transform and tracks. |
| `set_scene_angle {angle, zoom?, yaw?, pitch?, focal?, turnHeads?}` | Apply one of 12 scene/camera angle presets (eye-level, three-quarter, side-profile, low/high angle, birds/worms-eye, dutch tilt, over-the-shoulder, diagonal raking, intimate closeup) with optional head turns. |
| `animate_depth_move {character, toX, toDepth, fromX?, fromDepth?, at?, duration?, withWalkCycle?}` | Animate a character through 2.5D depth (x/y/depth perspective tracks + synchronized no-slide walk cycle). |
| `set_head_angle {character, yaw, pitch?, fromYaw?, at?, duration?}` | Animate a 2.5D head yaw/pitch turn (0 = front, ±1 = profile, pitch -1…+1). |
| `create_part_scene {name?, backdrop?, angle?, aspect?, title?, subtitle?, duration?, seed?, cast?, lines?, replace?}` | One-call multiplane 2.5D scene: 4 depth-layered backdrops, Part-Kit cast, lip-synced dialogue, subtitles and angle presets. Validates templates/speakers/duplicate ids strictly. |

Every tool validates input with zod and returns either `{ok:true,result}` or
`{ok:false,error:{code,message,hint,details?}}`. **Read `hint` — it tells you the fix.**

Actions (`add_action`): `walk`/`run`/`sneak`/`hop` (params: `distance`,
`direction: 1|-1`, `speed` multiplier ≤5 or px/s >5, `strideLength`),
`wave`, `point` (`direction`), `shrug`, `nod`, `headShake`, `jump` (`height`),
`fall` (`height`), `sit`/`stand`, `pickUp`, `throw` (event `release`),
`clap`, `dance`, `surprisePop`, `fearShake`, `turnInPlace` (`targetDirection`),
`idle` (breathing/blink/gaze), `moveTo` (`to`). Common params: `intensity`
0–2, `speed`, `style: snappy|floaty|heavy|bouncy`, `seed`, `duration`,
`exaggeration` 0–2, `loop:true`. All locomotion is distance-phased: planted
feet do not slide (QA limit 1px/s). Sequential actions on one character chain
from the character's current ground position.

## Recipe 1 — character walks in and greets (10s)

```
create_project {width:640,height:360,fps:30,background:"#dbeafe",backgroundTo:"#fef3c7"}
set_background {kind:"studio"}
add_character {id:"hero",kind:"stickman",x:70,y:300,height:180}
add_action {character:"hero",action:"walk",at:0.2,params:{distance:240,direction:1}}     // -> {duration}
add_action {character:"hero",action:"wave",at:<walkEnd+0.15>}                              // chain at walk end
add_dialogue {character:"hero",text:"Hello, welcome!",emotion:"happy",at:<wave+1.25>}      // synth voice + lipsync
add_action {character:"hero",action:"walk",at:<dlgEnd+0.2>,params:{distance:330,direction:1}}
lint_scene                                                                                 // expect 0 errors
render_final {output:"out.mp4"}
```

Notes: `add_dialogue` with only `text` synthesizes speech locally (English +
Bangla G2P) and writes the WAV under `<workDir>/.animatic-audio/`; with
`audio` it lip-syncs your recording (WAV native, mp3/ogg/m4a via ffmpeg).
Entrances/exits touching the timeline edges are info-level in lint, not errors.

## Recipe 2 — two-character conversation with a camera cut (20s)

```
create_project {width:854,height:480,fps:30}
set_background {kind:"room"}
add_character {id:"mia",kind:"stickman",x:260,y:400}
add_character {id:"leo",kind:"humanoid",x:580,y:400}
set_camera {x:427,y:240,zoom:1,at:0,duration:0.05}                  // wide two-shot
add_dialogue {character:"mia",text:"Did you build this with code?",at:0.6,emotion:"surprised"}
add_action   {character:"mia",action:"point",at:0.75,params:{direction:1}}
set_camera {x:260,y:300,zoom:2,at:5.0,duration:0.08}               // cut-like closeup (short pan)
add_dialogue {character:"leo",text:"Every frame. Even the walk cycle is just math.",at:5.2}
add_dialogue {character:"mia",text:"Show me!",at:12.0}               // explicit `at` = scheduling control
add_dialogue {character:"leo",text:"Exactly — that is the point!",at:13.8}  // < mia end => intentional overlap (warning, not error)
set_camera {x:427,y:240,zoom:1,at:19,duration:0.08}                // back wide
lint_scene  ->  render_final {preset:"shorts"}                      // vertical adds letterbox via preset dims
```

Overlapping speech is supported (each character owns independent mouth tracks);
same-character overlap is a lint error, cross-character is a warning.

## Recipe 3 — chase / travel scene

```
add_character {id:"runner",kind:"stickman",x:60,y:500,height:200}
add_action {character:"runner",action:"run",params:{distance:900,direction:1}}   // distance-phased run, no foot slide
add_action {character:"runner",action:"jump",at:<mid>}                              // obstacle hop at a marker
add_marker {name:"leap",t:<jumpStart>}
sync_to_marker {marker:"leap",character:"runner",action:"surprisePop"}             // chained gags stay frame-accurate
set_camera {x:500,y:300,zoom:1.4,at:0,duration:0.5}                                 // follow-ish framing
```

For path following in code, use the library `followPath` (Catmull-Rom,
arc-length parametrized) and `moveTo` — the same generators the tools wrap.

## Recipe 4 — explainer with pointer

```
create_project {width:1920,height:1080}
set_background {kind:"studio"}
add_character {id:"teacher",kind:"humanoid",x:300,y:900}
add_prop {id:"ptr",kind:"pointer",x:520,y:820,scale:2}
add_action {character:"teacher",action:"point",at:1,params:{direction:1,duration:6}}
add_dialogue {character:"teacher",text:"First, the engine evaluates every frame as a pure function of time.",at:1,emotion:"happy"}
describe_frame {t:2}   // verify teacher on-screen, pointer hand raised (pose=point)
lint_scene             // text safe-area + off-screen checks guard slide readability
```

## Perception loop (no vision needed)

1. `describe_scene` — what exists.
2. `describe_frame(t)` — where everything is *on screen*, current pose name,
   mouth viseme, gaze; `offScreen`/`overlaps` flags call out problems as text.
3. `describe_timeline` — when everything happens (ASCII).
4. `lint_scene` — machine QA with `suggestedPatch[]`. Apply patches with
   `apply_patch`, re-lint. Foot-slide, off-screen, jitter, dialogue overlap,
   AV-length, mouth-QA and safe-area violations are all covered.
5. `contact_sheet` — only if you can see images; still useful as a saved artifact.

## Determinism & gotchas

- Same scene + seed ⇒ identical frames. There is no wall-clock or unseeded
  randomness anywhere in the core; pass `seed` to generators for variation.
- Tracks on the same channel resolve by window: within-window (later wins) →
  last ended track holds → earliest upcoming holds. Sequential actions chain
  cleanly; don't stack two `root.x` motions at the same time.
- `render_final` encodes on GPU when a hardware encoder probes OK
  (VAAPI/NVENC/VideoToolbox), else libx264. Frame pixels are identical either way.
- Voice: ElevenLabs is supported via the TTS adapter (`ELEVENLABS_API_KEY` +
  per-character voice IDs). Without a key the engine still lip-syncs any WAV
  (transcript aligner) or raw audio (acoustic aligner).
- Custom capabilities: `registerSkill({name,description,kind}, impl)` adds
  actions/characters/viseme sets that appear in `list_capabilities` automatically.
