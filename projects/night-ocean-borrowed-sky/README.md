# The Night the Ocean Borrowed the Sky

24-fps, 16:9, 5-minute animated short (1920×1080 final, 300 s).

## Structure

- `film.json` — 12 scenes, 34 shots, dialogue lines L01–L21, sound cues.
- `lib/` — scene code: `core` primitives, `env`, `lighthouse`, `undersea`, `props`,
  `characters`, `audio` (per-shot mix), `shot` (lip-sync + emotion tracks),
  `shotsA`–`shotsE` (shot builders 01A–12A).
- `tools/voice.py` — Kokoro voice + Whisper word timing → `out/voice/`.
- `build.ts` — builds each shot as its own scene, mixes its audio, renders clips,
  joins them into the film with one loudness pass.

## Build

```bash
# voices (only when dialogue changes)
python3 tools/voice.py

# scenes + contact sheets + preview film (640x360)
npx tsx projects/night-ocean-borrowed-sky/build.ts --preview --sheet

# final film (1920x1080)
npx tsx projects/night-ocean-borrowed-sky/build.ts --final

# one or a few shots
npx tsx projects/night-ocean-borrowed-sky/build.ts --shots=09A,10B --preview --no-concat
```

Options: `--shots=id,id`, `--no-render`, `--no-concat`, `--workers=N`, `--sheet`.

## Outputs (`out/`)

- `night-ocean-borrowed-sky-1080p.mp4` — final film.
- `night-ocean-borrowed-sky-preview.mp4` — preview film.
- `shots/<id>/scene.json` — scene document per shot.
- `audio/<id>.wav` — mixed audio per shot.
- `clips/` — rendered shot clips.
- `sheets/<id>.png` — 4-frame contact sheet per shot.
