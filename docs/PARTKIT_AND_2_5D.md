# Part-Kit Character Studio & 2.5D Depth Engine (Main Repo Extensions)

Everything here is pure TypeScript, schema-validated with Zod, deterministic (seeded, zero wall-clock, zero `Math.random`), and **opt-in at render time** so legacy character rendering stays byte-identical (`partKit: true` flag on `CharacterDef.params` activates the detailed part renderer in `@animatic/render`).

## 1. Character Part Builder (`@animatic/character`)

Build characters explicitly from four part systems — `head`, `mouth`, `hand` and `leg`:

```ts
import { buildPartCharacter, customizePartCharacter } from "@animatic/character";

const def = buildPartCharacter({
  base: "rafi", // humanoid | stickman | blob | haripada-babu | ayesha | rafi | nusrat
  height: 258,
  outfit: "shirt", // shirt | kurta | panjabi | sari | robe | jacket | hoodie | dress
  head: {
    shape: "round",     // round | oval | square | heart | pear | chibi | broad
    size: 1.05, jawWidth: 1.0, cheek: 0.4,
    nose: "small",      // button | bridge | hook | soft | broad | small
    ears: "round",      // round | small | pointed | none
    hairStyle: "tuft",  // side | tuft | ponytail | bald | hood | bun | curly | long | cap | braid | curtain | fringe
    hairVolume: 1.2, eyeStyle: "oval", ageLines: false,
  },
  mouth: {
    set: "vis15",        // vis9 | vis15
    style: "wide",       // classic | soft | wide | pout | bold | thin
    width: 1.1, thickness: 0.4, corner: "smile", lipColor: "#a83b4b",
  },
  hand: {
    variant: "five",     // five (finger bones attached) | mitten (rounded mitten + thumb bone)
    pose: "relaxed",     // fist | open | point | pinch | grip | thumbsUp | peace | relaxed
    poseL: "open", poseR: "point", // per-hand overrides!
    fingerLength: 1.0, palmWidth: 1.05,
    cuff: "buttoned",    // none | rolled | buttoned | wristband | cuff
    sleeve: "threeQuarter", // short | threeQuarter | long
    gloves: false,
  },
  leg: {
    footStyle: "sneaker",// shoe | sneaker | boot | sandal | loafer | barefoot
    stance: "wide",      // neutral | wide | narrow
    legScale: 1.05, footScale: 1.08,
    trouserFit: "slim",  // slim | regular | loose | cuffed
    crease: true,
  },
  accessories: ["watch"],
  palette: { shirt: "#e79a31", pants: "#315d4b", shoe: "#f8fafc" },
});
```

### Rest pose baking
Five-finger rest poses from `HAND_POSE_NAMES` are baked onto the FK finger bones (`def.rig.bones`) via `handPoseOffsets`, and are **idempotent** under `customizePartCharacter` — hand limb angle channels (`<id>.hand_L...`, `<id>.upperArm_L.rot`) still apply on top.

### Detailed Part Renderer (`packages/render/src/partKitDraw.ts`)
Triggered automatically for `character.params.partKit === true` (legacy scenes bypass it completely):
- **Hands**: clean parametric cartoon hands on FK wrist/hand bones — `open` and `relaxed` spread fingers, `point` single pointing index, `thumbsUp` upright thumb + fist, `peace` V-sign, `fist`/`grip` knuckle blocks, `pinch` thumb-index pinch, plus `mitten` variant. Sleeve lengths (`short`, `threeQuarter`, `long`) + cuffs (`rolled`, `buttoned`, `wristband`, `cuff`) with wrist buttons & accents.
- **Legs & Feet**: fuller trouser widths per `trouserFit`, pressed creases, turned cuffs, and ground-aligned shoes (`shoe`, `sneaker` with midsole & laces, `boot`, `sandal` with straps, `loafer`, `barefoot`) sitting exactly on `root.y` ground line.
- **Heads & 2.5D Turning**: 7 head silhouettes with `jawWidth` and `cheek` fullness, 6 nose styles, ear styles, hair + spring chains for ponytail/braid, glasses/mustache/bindi/beard/earrings positioned in head space.
  - `fc.headYaw` (`-1` full left profile .. `0` front .. `+1` full right profile) and `fc.headPitch` (`-1` down .. `+1` up) project eyes, brows, nose, mouth & ears spherically (`<id>.headYaw` / `<id>.headPitch` scalar tracks or `params.headYaw`).
  - Far eye hides beyond ~40° profile turn; nose protrudes past silhouette edge on profile; mouth narrows with foreshortening.
- **Mouths**: `vis9` and `vis15` viseme tables via `mouthGeometry(viseme, mouthSet)`, 6 `mouthStyle`s, lip tint (`colors.lip`), corner styling, teeth & tongue clipped inside mouth interior, AU-driven corner pulls.

## 2. 12 Character Templates

`CHARACTER_TEMPLATES` (separate from `templates`'s 13 spec templates so their golden hashes are preserved):

`haripada-babu-pro`, `ayesha-sari-pro`, `rafi-street-student`, `nusrat-artist-coral`, `yamraj-commander`, `yamdoot-emissary`, `modern-office-kerani`, `rickshaw-puller-rustam`, `bua-grandmother`, `chhotu-schoolkid`, `raja-velvet-villain`, `nadia-hoodie-sprinter`.

- `buildCharacterFromTemplate(id, overrides?)`
- `customizePartCharacter(def, patch)` — restyle parts on an existing `CharacterDef` without touching node transforms or tracks.

## 3. 2.5D Multiplane Depth Engine (`@animatic/core`)

Added to `SceneNode` (`depth?: number`) and camera nodes (`yaw?: number`, `pitch?: number`) as optional fields without `.default()` — legacy `parseScene` output and JSON hashes are unchanged.

- `<id>.depth` track/channel: `depth > 0` = farther away (scales down via pinhole perspective `p = focal / (focal + Zc)`, moves toward horizon, slower parallax); `depth < 0` = closer (larger scale, faster parallax).
- Camera `yaw` / `pitch` (`<camId>.yaw`, `<camId>.pitch` tracks or `camera.yaw`, `camera.pitch` fields) rotate view relative to focal center; backdrop planes foreshorten horizontally with yaw while characters scale proportionately.
- `scene.style` flags: `depth25d: true` (or `projection: "perspective25d"`) plus `focalLength` (default `1100`) enable back-to-front depth sorting (`largest depth` rendered first/behind).
- Groups pass `parentDepth` to children unless overridden (`n.depth` or `<id>.depth` channel), so entire background groups (`plane-sky` depth 1500, skyline 980, river 520, bank 180, main stage 0, foreground leaves -280) parallax together.
- Math helpers in `@animatic/core`: `projectMatrix25D`, `projectPoint25D`, `depthPerspectiveScale`, `DEFAULT_FOCAL_LENGTH`.

## 4. Movement & Scene Angles (`@animatic/motion`)

- **`SCENE_ANGLE_PRESETS`** (12 presets): `eye-level`, `three-quarter-left`, `three-quarter-right`, `side-profile`, `low-angle`, `high-angle`, `birds-eye`, `worms-eye`, `dutch-tilt`, `over-the-shoulder`, `diagonal-raking`, `intimate-closeup`.
- `applySceneAngle(scene, angleId, opts)` — pure function returning a new scene with angle + depth25d projection enabled, and optional `headYaw` on cast.
- `animateSceneAngleTracks(scene, angleId, { at, duration })` — smoothstep camera move tracks (`x, y, zoom, rot, yaw, pitch`).
- `headTurnTracks(characterId, { yaw, pitch, at, duration })` — `<id>.headYaw` and `<id>.headPitch` tracks.
- `moveDepthTracks(nodeId, { toX, toDepth, fromDepth, groundY, at, duration })` — 2.5D depth movement tracks (`x, y, depth` + procedural walk limbs when `withWalkCycle: true`). For QA-clean lateral no-slide locomotion combined with perspective depth, pair Movement Core `locomotion()` with `<id>.depth` scalar tracks (exactly what `buildScene25D({ depthWalk: true })` does).

## 5. Scene Creation Studio (`@animatic/templates`)

`buildScene25D(spec, ctx?)` builds a complete multiplane `SceneDocument`:
- 4 depth-layered backdrops: `dhaka-riverfront`, `stage-night`, `studio-office`, `market-alley` (6 explicit depth planes from `1500` sky to `-280` foreground leaves).
- Cast from the 12 `CHARACTER_TEMPLATES` with custom `x, y, depth, flipX, height, headYaw, spec` overrides, Motion Core `actions`, and optional `depthMove`.
- Lip-synced dialogue via `DialogueSeq` (local formant synth audio WAVs with `ctx.audioDir`, `TranscriptAligner` + `coarticulate` mouth/jaw tracks), optional single-line burned-in subtitles, `angle` preset + optional animated `angleShots` list.

## 6. 7 New Unified Agent Tools (total: 90 tools)

Registered via `createFullExecutor()` / `registerAllTools()` across CLI, HTTP API and MCP stdio:
1. `list_part_catalog` — all part enums, 12 templates with full specs, 12 angle presets and 4 backdrops.
2. `add_part_character` — add a Part-Kit character (from template id + part overrides) to current project scene.
3. `edit_character_parts` — restyle head/mouth/hand/leg/outfit/palette on an existing character, preserving transform & tracks.
4. `set_scene_angle` — apply a scene angle preset (with optional `turnHeads`).
5. `animate_depth_move` — animate character through depth with walk cycle.
6. `set_head_angle` — animate 2.5D head yaw/pitch turn.
7. `create_part_scene` — one-call multiplane 2.5D scene creation with Part-Kit cast, backdrops and angles.

## 7. Running & Rendering Locally

```bash
# tests for the new engine (14 tests)
pnpm exec vitest run tests/partkit25d.test.ts

# render all showcase sheets + 11.5s MP4 with Bengali lip-sync + 2.5D angles:
npx tsx tools/renderPartKitShowcase.ts
# (optional) point ANIMATIC_FONT_DIR to a folder containing NotoSansBengali.ttf + Inter.ttf for Bengali shaping

# run a concise API example:
npx tsx examples/run-partkit.ts
```

## 8. Integration notes (current main repo)

This extension was ported manually onto the v4 codebase (it originated from an
older scene-v2 fork), so a few behaviors intentionally differ from the fork:

- **Single projection per leaf**: 2.5D projection in `sceneEval.ts` is applied
  once per rendered leaf from its raw parent world matrix (not once per group
  and again per child), preserving depth sorting, perspective scaling and
  camera parallax without double-scaling.
- **Legacy identity**: nodes without `depth` and cameras without `yaw`/`pitch`
  take the original v2/v3 evaluator and renderer paths; legacy golden hashes
  remain byte-identical. `partKit: true` is required to dispatch the detailed
  part renderer, so legacy character params are untouched.
- **Composability with P2/P3**: 2.5D projected nodes keep v3 look fields
  (blend/filter/mask/gradient/light/lens), and the Part-Kit renderer honors
  P3 craft line style (`weight`/`ink`). Screen-space titles/subtitles stay
  pinned under camera moves; only center-aligned screen-space captions get the
  dark backing plate (left-aligned titles remain unplated).
- **Strict validation**: unknown cast templates are rejected even when a
  partial `spec` is provided; cast ids must be unique and dialogue speakers
  must exist in the cast.
- **Coverage**: `tests/partkit25d.test.ts` (16 tests) covers part schemas,
  templates, hands/legs/mouths, head turns, Part-Kit craft weight/ink, projection
  invariant, depth sorting, angles, scene builder validation, determinism,
  tools and the Part-Kit dispatch path; bench cases `projectMatrix25D`,
  `scene25dEval` and `skiaDrawPartKit` were added to the baseline.
