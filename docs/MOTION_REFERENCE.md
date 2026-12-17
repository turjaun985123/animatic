# Motion Reference

Every generator below is exported from `@animatic/motion` and reachable from
agents via `add_action` / `sync_to_beat` / `enable_ragdoll`. All outputs are
serializable tracks on role-addressed channels (`<char>.<boneRole>.rot`,
`<char>.root.x`, `<char>.root.y`), so the same action retargets across rigs.
Visual references for each family live in the golden gallery
(`examples/gallery/clips/`).

## Locomotion (`packages/motion/src/locomotion.ts`)

| Generator | Key params | Notes |
|---|---|---|
| `walkCycle` / `runCycle` / `sneakCycle` / `hopCycle` | `distance`, `start`, `strideLength`, `style` | Distance-phased feet: steady-state slide < 1 px/s by construction |
| `distanceProfile` | `distance`, `speed` | Ease-in/out distance-over-time used by all locomotion |

## Gestures & actions (`gestures.ts`, via `generateAction`)

Builtin action names (also `BUILTIN_ACTIONS` in the agent layer):
`wave`, `point`, `shrug`, `nod`, `headShake`, `jump`, `fall`, `sit`, `stand`,
`pickUp`, `throw`, `clap`, `dance`, `surprisePop`, `fearShake`, `turnInPlace`,
`idle`, plus locomotion aliases `walk`, `run`, `sneak`, `hop`, `moveTo`.
Unknown names fail with `UNKNOWN_ACTION` listing valid names.

## Face (`face.ts`)

- `emotionTracks(charId, emotion | AuMap, {at, duration, intensity, ease, returnToNeutral})`
  — 12 presets in `EMOTIONS`: neutral, happy, sad, angry, fear, surprise,
  disgust, smug, sleepy, confused, excited, embarrassed.
- `emotionFromValenceArousal(v, a)` + `blendEmotions` for mixed states.
- `gazeTracks` / `gazeFollowTracks` for eye-line work; `blinkValueAt` drives
  seeded blinks/saccades in `idleLife`.

## Dance & beat (`beat.ts`)

`detectTempo(audio)` → `BeatGrid {bpm, period, phase, beats, downbeats}`;
generators `bounceDance`, `freestyleDance`, `robotDance`, `spinDance`,
`swayDance`, `stepTouchDance` take `{start, duration, beats, seed}`.
`beatPulse` / `cameraPulseTracks` sync secondary motion to the grid.

## Combat (`combat.ts`)

`generateCombat(name, charId, rig, opts)` with `COMBAT_ACTIONS`:
punch, kick, block, dodge, hitReact, knockback, victory, defeat.
`hitStopTracks(tracks, at, freezeSeconds)` inserts a deterministic hit-stop.

## Crowds (`crowd.ts`)

`crowdTracks(ids, {duration, formation, groundY, height})`,
`formationPositions(kind, count, opts)`, `groupReactionWave(ids, positions,
{at, center, action, rigs})` for staggered reactions.

## Physics & trajectory

- Rigid bodies: `@animatic/physics` (`bodyTracks(spec, duration, {fps})`).
- `ragdollMotion` (verlet, `ragdoll.ts`), `dropPhysics`, trajectory solvers
  in `trajectory.ts` (jump/throw to target).
- Track surgery (`edit.ts`): `retimeTracks`-family ops — crop, reverse,
  mirror, amplify, loopify, merge — plus principles post-processors in
  `principles.ts` (anticipation, follow-through, squash & stretch, exaggerate).

## Camera (`camera.ts`, `camera2.ts`)

`cameraPan`, `cameraFollow`, `frameTwoCharacters`, `craneTracks`,
`dollyZoomTracks`, `handheldTracks`, `focusPullTracks`, `autoCutFromDialogue`,
`check180Rule` (180°-line checker). Camera tracks target the `camera` node
channels `camera.x`, `camera.y`, `camera.zoom`, `camera.rot`.

## QA linkage

`run_motion_qa` / `lint_scene` report `foot-slide`, `motion-jitter`,
`motion-too-fast`, `limb-lock`, `character-overlap`, `offscreen-character`.
See `docs/FAQ.md` for fixes per code.
