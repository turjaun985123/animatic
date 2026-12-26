# Animatic 4.0 (alpha)

A 2.5D character engine for AI agents, rebuilt from scratch. Characters are JSON in, SVG out.

```js
import { characterGroup, svgDocument } from "animatic";
const hero = characterGroup({ hairStyle: "ponytail" }, { x: 200, y: 380, size: 70, yaw: 20, face: "happy", pose: "wave" });
const svg = svgDocument(400, 400, hero);
```

- `npm test` runs the tests (no dependencies needed).
- `npm install && npm run sheet` draws `out/sheet.png`.
- Agents use `drawCharacterTool` with `runDrawCharacter`.
- `npm run demo` renders `out/demo.mp4` (needs ffmpeg). Agents use `animateTool` with `runAnimate`.

## Make a video from a script
`node bin/animatic.js examples/story.json out/story.mp4`

A shot needs only `cast` and `lines`; placement, timing and camera are automatic. Add `title` to a shot, and `"music": { "file": "song.mp3" }` to the film (with `--audio folder`). Music gets quieter under recorded voices.

Lines can also move people: `{ "who": "mina", "walk": "left" }`, `{ "who": "mina", "sit": "chair" }`, `"hold": "cup"`, `{ "wait": 1 }`, and a cast member can `"enter": "left"`. A `.srt` file is written next to the video.
`node bin/animatic.js examples/story.json out/board.png` draws a storyboard first.

Gestures: stand, wave, cheer, shrug, hips, point, think, clap. Mouth shapes follow the words (English and Bangla).

## Status
Done: character design, expressions, 2.5D head turn (±28°), poses, timeline (walk, talk, jump, turn), blinking, MP4 export, agent tools.
Also done: camera pan and zoom, parallax sets (park, city, night, room).
Voice files: add `audio` to a `say` action and pass `{ audioDir }` to `exportMp4`; the mouth follows the loudness.
Music loops under voices. Text-to-speech: `--tts` (needs `espeak-ng`; English and Bangla), or pass your own `tts` provider to `scriptToScene`.
Held items stay in the hand until `put` (`{ "who": "mina", "put": "table" }`).
Agents can check a film with `previewTool` / `runPreview` before rendering.
Add content with `registerProp(name, { draw, holdable, top })` and `registerSet(name, draw)`.
Not yet: phoneme-accurate lip sync, ¾ and back views, custom outfits.

After an intended art change, refresh the snapshots with `UPDATE_GOLDEN=1 npm test`.
Walking uses a side view (add `view: "front"` to keep facing the camera).
Props: chair, table, ball, phone, box, cup; characters can `sit` and `hold`, and items can move.


## V3.1 engine improvements

- `compileScene(scene)` validates and creates an immutable scene snapshot with sorted animation, camera and prop tracks prepared once.
- `evaluateFrame(compiled, seconds)` evaluates character states at an arbitrary timestamp.
- `renderFrame(compiled, seconds)` renders one deterministic SVG frame.
- Walking supports optional `cadence` (cycles/second) and `stride` (world units) controls.
- `voicedProgress()` caches a prefix count for repeated audio-envelope queries.
- Video export uses a bounded frame queue and accepts `{ workers, quality, signal, onProgress }`. Worker count defaults conservatively to at most two.

Run the V3.1 demonstration with `npm run demo:v31` (requires Sharp and FFmpeg). It writes `out/animatic-v3.1-demo.mp4`.


## V3.2 agent-native motion tracks

Animatic remains a headless, JSON-first engine. Agents describe movement and timing directly; no visual editor is required.

A character can define independent keyframe channels under `tracks`:

```js
{
  id: "hero",
  x: 180,
  tracks: {
    root: [
      { at: 0, x: 180, ease: "ease-out" },
      { at: 2, x: 320, y: -8, yaw: 12 }
    ],
    pose: [
      { at: 0, value: "stand" },
      { at: 1, value: "wave", ease: "smooth" },
      { at: 2.5, value: "stand" }
    ],
    face: [
      { at: 0, value: "neutral" },
      { at: 1.2, value: "happy" }
    ],
    look: [
      { at: 0, x: 0, y: 0 },
      { at: 1.5, x: 0.8, y: -0.2 }
    ]
  },
  actions: [
    { type: "reach", hand: "right", at: 2, duration: 1, x: 360, y: 245 }
  ]
}
```

- `root` animates absolute world `x`, vertical `y` offset, `yaw` and `tilt`. Only fields present in the channel override action-driven values.
- `pose` blends numeric arm angles between named pose presets.
- `face` blends all numeric expression properties.
- `look` animates gaze offsets from -1 to 1.
- `ease` can be `linear`, `smooth`, `ease-in`, `ease-out` or `hold`; it controls the segment after that key.
- `reach` targets a world-space point with either hand. Both hands can reach simultaneously, using two-bone IK; optional `bend` is -1 or 1.
- Track keys are compiled, sorted, validated and frozen with the scene snapshot. Rendering remains deterministic and can sample any timestamp.

Run the V3.2 feature demo with `npm run demo:v32` (Sharp and FFmpeg required). It writes `out/animatic-v3.2-demo.mp4`.


## V3.3 agent-native locomotion and acting

V3.3 adds stance-phase foot locking with two-bone leg IK, independent walk/run/sneak gait profiles, and acceleration-driven follow-through for the head, arms and hair. Use `style` on a `walk` action to select the gait; `cadence` and `stride` remain optional overrides. Stance contacts are computed deterministically from the action clock, so they work with random-access frame rendering and compiled scenes.

Timed acting beats use a `react` action:

```js
{
  type: "react",
  kind: "anticipate", // anticipate | recoil | nod | shake | settle
  at: 4.2,
  duration: 0.8
}
```

`anticipate` compresses and prepares the body, `recoil` produces a brief hit response, `nod` and `shake` animate the head, and `settle` damps residual motion. These actions are plain data and are exposed through the agent tool schema.

Run the V3.3 motion demo with `npm run demo:v33` (Sharp and FFmpeg required). It writes `out/animatic-v3.3-demo.mp4`.

## V3.4 agent-native character performance

V3.4 adds procedural hand gestures, independent head acting, more emotional face presets, and controlled crouch/fall/recovery actions. These remain plain JSON inputs; the engine renders them directly without a visual editor.

### Hand gestures

Use `gesture` actions with `hand: "left" | "right" | "both"` and `gesture: "open" | "point" | "fist" | "pinch" | "thumbs-up" | "beckon" | "stop"`. Gesture actions blend in and out over their duration. A `both` gesture reserves both hands during validation.

### Independent head track

The `head` track separates head yaw and tilt from the body root. Keys are sampled and interpolated deterministically:

```json
{
  "tracks": {
    "head": [
      { "at": 0, "yaw": -18, "tilt": 3 },
      { "at": 1.2, "yaw": 22, "tilt": -4, "ease": "smooth" },
      { "at": 2.4, "yaw": 0, "tilt": 0, "ease": "ease-out" }
    ]
  }
}
```

### Performance actions

`crouch` accepts an optional `amount` from 0 to 1. `fall` accepts optional `direction` (-1 or 1) and animates a full-body tip. `recover` restores the character upright. These can be combined with face tracks, gaze tracks, gestures and dialogue.

New face presets: `concerned`, `determined`, `confused`, `disgusted` and `fearful`.

Run the V3.4 demonstration with `npm run demo:v34` (Sharp and FFmpeg required). It writes `out/animatic-v3.4-demo.mp4`.


## V3.5 deterministic secondary motion

V3.5 adds optional per-character spring-based follow-through for hair, clothing, head, torso and arms. It is evaluated directly from the character JSON, action list and requested timestamp; it does not rely on mutable playback state, so random-access rendering and parallel frame workers stay deterministic. Characters without a `motion` object keep the V3.4 look.

```json
{
  "id": "hero",
  "x": 180,
  "motion": {
    "preset": "natural",
    "intensity": 1.1,
    "hair": 1.2,
    "cloth": 0.9,
    "head": 1,
    "body": 1,
    "arms": 0.8
  },
  "actions": [
    { "type": "walk", "at": 0, "duration": 2, "to": 320, "style": "run" },
    { "type": "jump", "at": 2.4, "duration": 0.9 },
    { "type": "fall", "at": 4, "duration": 0.8 },
    { "type": "recover", "at": 5, "duration": 1 }
  ]
}
```

Motion presets are `natural`, `soft`, `stiff`, `heavy` and `off`. `intensity` and each component multiplier range from 0 to 2.5. Omit `motion` to preserve V3.4 behavior, or use `{"preset":"off"}` to disable a configured profile. The exported `springDisplacement()` and `secondaryMotionAt()` functions can also be used by orchestration agents and custom render pipelines.

Run the V3.5 demonstration with `npm run demo:v35` (Sharp and FFmpeg required). It writes `out/animatic-v3.5-demo.mp4`.

## V3.6 agent-native interaction and contact

V3.6 adds deterministic interactions between characters and movable props. Use an `interact` action with a target id and a kind:

```json
{
  "id": "kael",
  "x": 180,
  "actions": [
    { "type": "interact", "target": "mina", "kind": "high-five", "at": 1, "duration": 0.8 },
    { "type": "interact", "target": "ball", "kind": "kick", "direction": 1, "strength": 1.2, "at": 3, "duration": 0.9 }
  ]
}
```

Supported character interactions are `handshake`, `high-five`, `push` and `bump`. Hand contact solves a shared world-space meeting point and animates the partner's response. Pushes and bumps produce a deterministic balance response. Characters that overlap in the same depth lane are softly separated during `statesAt()` evaluation; different depth lanes do not collide.

Supported prop interactions are `push` (ball, box, cup or phone) and `kick` (ball only). The engine checks that the actor is close enough to the target. `strength` ranges from 0 to 2.5; `direction` is -1 or 1 and can be omitted to infer the direction from the actor and prop positions. Ball kicks produce a deterministic travel impulse and airborne arc. Existing `hold`/`put` actions remain the pickup and placement API.

High-level script lines can also use `{ "who": "kael", "interact": "mina", "interaction": "high-five" }`. If the target is too far away, the scene validator asks the agent to move closer instead of silently stretching the character. All contact and prop trajectories are evaluated from the requested timestamp, so random-access frame rendering remains deterministic.

Run the V3.6 demonstration with `npm run demo:v36` (Sharp and FFmpeg required). It writes `out/animatic-v3.6-demo.mp4`.

## V3.7 agent-native physical animation

V3.7 extends the deterministic interaction layer with stylized balance estimates, mass-aware prop response, pull actions, analytic throw/catch trajectories and coordinated two-character box carrying. It remains a headless JSON engine; no visual editor or mutable physics playback loop is required.

### Prop physical properties

Props may override their default physical profile:

```json
{
  "id": "crate",
  "type": "box",
  "x": 360,
  "mass": 4.2,
  "friction": 0.65,
  "restitution": 0.08
}
```

`mass` must be greater than 0 and at most 20. `friction` and `restitution` range from 0 to 1. Defaults are selected by prop type and are exposed through `DEFAULT_PROP_PHYSICS` and `propPhysics()`.

### Pulling and character balance

`interact` supports `kind: "pull"` for characters and grippable props. Character push/pull contacts keep feet grounded and provide a deterministic balance estimate on each evaluated state. The state includes center-of-mass estimate, left/right support margins, stability and carried load. These are stylized animation-control values, not a full biomechanical solver.

### Throw and catch

A character must hold a holdable prop before throwing it. Throws use a timestamp-evaluated ballistic arc, optional `height` and `flightTime`, and mass/friction/restitution-aware landing or ball roll-out. A receiver can catch the prop during its flight:

```json
{
  "characters": [
    { "id": "sender", "x": 150,
      "actions": [
        { "type": "hold", "prop": "ball", "at": 0, "duration": 0.5 },
        { "type": "throw", "prop": "ball", "to": 430, "at": 0.8, "duration": 0.8, "height": 72, "flightTime": 1.4 }
      ]
    },
    { "id": "receiver", "x": 390,
      "actions": [
        { "type": "catch", "prop": "ball", "at": 2.1, "duration": 0.5 }
      ]
    }
  ]
}
```

The scene validator checks that the prop is held before release and that the catch occurs within the flight window and within receiver reach. On catch, prop ownership transfers to the receiver and subsequent `put` actions can place it.

### Coordinated two-character carrying

Use one `team-carry` action to move two nearby characters together with a box prop. The engine preserves their spacing, computes a shared carry point, and animates their inward hands and grounded stance:

```json
{
  "id": "mina",
  "actions": [
    { "type": "team-carry", "target": "tariq", "prop": "crate", "to": 470, "at": 2, "duration": 1.8 }
  ]
}
```

Team-carry is limited to box props whose mass does not exceed 12; both characters and the prop must be within shared reach. The other character does not need a duplicate action.

Run the V3.7 demonstration with `npm run demo:v37` (Sharp and FFmpeg required). It writes `out/animatic-v3.7-demo.mp4` and demonstrates a throw/catch, coordinated box carry, and prop interaction. All trajectories and balance estimates are evaluated from the requested timestamp for deterministic random-access rendering.

## V3.8 agent-native intelligent motion planning

V3.8 adds deterministic 2D route planning for characters. The planner runs when a scene is created or compiled; frames later sample the precomputed route from their timestamp. It does not depend on playback history, mutable physics state, or a visual editor.

### Static navigation obstacles

Add axis-aligned rectangles in scene/world coordinates. `x` and `y` are the top-left corner; `width` and `height` must be positive. `padding` expands the blocked region. Set `visible: true` to render the obstacle in the scene; an invisible obstacle still blocks routes.

```json
{
  "obstacles": [
    { "id": "bench", "x": 220, "y": 270, "width": 150, "height": 85, "padding": 6, "visible": true, "color": "#9b8d7a" }
  ],
  "characters": [
    {
      "id": "kael", "x": 90, "y": 300, "size": 50,
      "actions": [
        { "type": "navigate", "x": 520, "y": 300, "at": 0, "duration": 3, "style": "walk" }
      ]
    }
  ]
}
```

The visibility-graph planner inflates each obstacle by its padding plus a character clearance of 28% of the character size. It computes a shortest route around the supplied rectangles, simplifies unnecessary waypoints, and uses normalized-distance sampling with deterministic easing during animation. The exported `planPath(from, to, obstacles, {clearance})`, `samplePath(points, progress)` and `pathDistance(points)` functions are also available to orchestration agents and custom pipelines.

### Navigation and target approach

Use `navigate` when an agent knows the destination. Use `approach` when the destination should be calculated from a character or prop target. The latter stops at a default interaction distance, or at an explicit `distance`:

```json
{
  "id": "kael",
  "actions": [
    { "type": "navigate", "x": 350, "y": 300, "at": 0, "duration": 2.5, "style": "run" },
    { "type": "approach", "target": "mina", "at": 2.7, "duration": 1.2, "distance": 74 },
    { "type": "interact", "target": "mina", "kind": "high-five", "at": 4.0, "duration": 0.8 }
  ]
}
```

Movement actions on the same character may not overlap. The validator also checks that a subsequent interaction is reachable after its planned approach; it reports blocked endpoints and impossible routes instead of silently moving the character through an obstacle.

### Synchronized formation movement

One `formation` action authored by the leader plans routes for both characters and preserves their requested spacing at the shared destination. Do not add a duplicate movement action for the partner:

```json
{
  "id": "mina",
  "actions": [
    { "type": "formation", "target": "tariq", "x": 470, "y": 300, "spacing": 112, "at": 4, "duration": 2, "style": "walk" }
  ]
}
```

The formation planner uses the characters' initial separation axis to calculate two goal points around the requested group center, then plans each participant's route independently around the same static obstacle set. Conflicting partner movement is rejected.

### High-level script commands

`scriptToScene()` accepts the same obstacle list and can create movement from compact agent-authored lines:

```js
const scene = await scriptToScene({
  width: 640, height: 360,
  obstacles: [{ id: "desk", x: 240, y: 230, width: 100, height: 80, visible: true }],
  cast: [{ id: "kael", x: 90 }, { id: "mina", x: 470 }],
  lines: [
    { who: "kael", navigate: { x: 350, y: 290, style: "walk" }, duration: 2.5 },
    { who: "kael", approach: "mina", duration: 1.2 },
    { who: "kael", interact: "mina", interaction: "high-five", duration: 0.8 }
  ]
});
```

Run the V3.8 demonstration with `npm run demo:v38` (Sharp and FFmpeg required). It writes `out/animatic-v3.8-demo.mp4` and demonstrates obstacle avoidance, target approach, character contact and synchronized formation movement.

**Scope:** V3.8 plans against static axis-aligned rectangular obstacles supplied in the scene. It is not a dynamic navmesh, crowd simulator, live moving-obstacle replanner, or general rigid-body solver. Moving targets are sampled at approach start; re-planning around moving obstacles or targets is a future capability. All compiled routes and sampled character states remain deterministic for arbitrary frame timestamps.


## V3.9 agent-native intent planning and target tracking

V3.9 adds a deterministic orchestration layer above the animation timeline. It is not an LLM and does not infer intent from prose: an agent supplies structured intent nodes, and Animatic validates dependencies, schedules shared resources, lowers each node into ordinary actions, and validates the resulting scene.

### Dependency graph and resource-aware scheduling

Use `planScene()` with a normal scene plus an `intents` array. Each intent has a unique `id`, an `actor`, a `kind`, optional `at`/`duration`, and optional `dependsOn` (or `after`) dependencies. Dependencies may be a string or an array. Cycles, unknown IDs, impossible actor references, and explicit starts before dependency completion are rejected.

```js
import { planScene, exportMp4 } from "animatic";

const scene = planScene({
  width: 640, height: 360, fps: 15,
  characters: [{ id: "kael", x: 90 }, { id: "mina", x: 500 }],
  intents: [
    { id: "arrive", actor: "kael", kind: "move", x: 300, y: 300, duration: 2 },
    { id: "line", actor: "kael", kind: "speak", text: "I'm here!", dependsOn: "arrive" },
    { id: "wave", actor: "mina", kind: "gesture", gesture: "beckon" }
  ]
});

console.log(scene.plan.order, scene.plan.nodes);
```

Independent resources can overlap: speech may run during locomotion, while conflicting movement commands for the same character are serialized. The plan result exposes the resolved order, timing, resource locks and emitted action types.

### Supported intent kinds

`move`/`navigate`, `approach`, `follow`, `interact`, `speak`, `gesture`, `emote`, `look-at`, `wait`, `pickup`, `hold`, `put`, `throw`, `catch`, and `carry` (two-person box carrying). Interactions and pickup can automatically add a path-planned approach before the contact or hold action. `emote` can lower to a face preset and a body reaction in parallel.

### Dynamic follow

A `follow` action tracks a moving character by sampling its state at the requested timestamp. The follower maintains a configurable distance, recomputes a route around the scene's static rectangular obstacles, and remains deterministic for random-access frame rendering:

```json
{
  "type": "follow", "target": "mina", "at": 2,
  "duration": 3, "distance": 82, "style": "walk"
}
```

Cyclic follow dependencies are rejected. Target tracking uses timestamp-evaluated character positions; this is not a full crowd simulation or predictive multi-agent planner. The visibility graph still uses static obstacles supplied in the scene.

Direct agent tools accept `intents` on scene inputs. `runAnimate` and direct scene shots in `runMakeVideo` compile the intent plan before export. Run the V3.9 demonstration with `npm run demo:v39` (Sharp and FFmpeg required); it writes `out/animatic-v3.9-demo.mp4`.


## V4.0 autonomous scene orchestration

V4.0 adds a deterministic film-level orchestration layer while keeping the engine headless and agent-native. The external agent still chooses story intent; Animatic validates per-shot intent plans, reports continuity breaks across shot boundaries, and can optionally repair safe character/prop handoffs before rendering.

```js
import { orchestrateFilm } from "animatic";

const result = orchestrateFilm({
  continuity: "repair", // report | strict | repair | off
  shots: [shotOne, shotTwo]
}, {
  repair: { maxRepairDistance: 320 }
});

console.log(result.orchestration);
console.log(result.diagnostics);
// Pass result.shots to exportFilm() or the normal video pipeline.
```

- `orchestrateFilm()` plans shot-level intent DAGs, compiles the film, and returns `{ film, shots, diagnostics, orchestration }`.
- `validateFilmContinuity()` reports character position/depth/facing jumps, cast changes and held-prop continuity breaks without modifying the shot inputs.
- `repairFilmContinuity()` returns a copied orchestration result with safe starting-pose, prop-position and held-prop handoffs repaired. Large jumps are left untouched and remain diagnostics.
- `continuity: "strict"` rejects unresolved continuity warnings. Mark an intentional discontinuity with `transition: "cut"` or `allowDiscontinuity: true` on the incoming shot.
- `recoverScenePlan()` can optionally move an intent to its dependency/resource-available time and extend an undersized scene. It does not conceal unknown actors/targets or impossible routes.
- Obstacles can define timestamped `moves: [{ at, duration, x?, y? }]`. `obstacleAt()` and `obstaclesAt()` evaluate them deterministically; navigation and follow routes re-plan against their current positions at the requested timestamp.

`npm run demo:v40` renders the two-shot orchestration showcase (Sharp and FFmpeg required). It includes a moving obstacle, planned character greeting, and repaired character/prop continuity between shots.
