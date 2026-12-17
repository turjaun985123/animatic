# Bangla Support

## Fonts & rendering

Bangla text renders through skia with a Bengali-capable font. On this
machine: **Noto Sans Bengali** (`fc-list` shows it); `animatic doctor`
reports `fonts.bengali` and the install hint when missing
(`apt install fonts-noto-core`). Set `fontFamily: "Noto Sans Bengali"` and
`weight: "bold"` on caption text nodes; burned-in captions are screen-space
(`screenSpace: true`) so they survive camera moves. Shipped projects use
burned-in captions + an `.srt` sidecar only (muxing a soft track too causes
double subtitles in players).

## G2P (`banglaToPhonemes`, `packages/lipsync/src/g2p.ts`)

Rule-based grapheme→phoneme conversion for Bengali script:

- Conjunct clusters (juktakkhor) resolved by halant handling.
- Inherent vowel (ɔ) retained by default; medial deletion applies in the
  documented contexts (before রা/AA-sign syllables and in the cluster-aware
  cases covered by the lexicon tests); the **colloquial dialect** option
  additionally deletes the final inherent vowel of multi-syllable words.
- Aspirates represented as base consonant + `HH` (e.g. ভ → B+HH) so the
  viseme mapping stays in the shared ARPAbet inventory.
- Nukta forms ড়/ঢ়/য়, anusvara (ং), visarga (ঃ), chandrabindu (ঁ) handled.
- Final glides: য়/ওয়া endings mapped per the lexicon rules.

Validation: `tests/bangla-lexicon.test.ts` — 92 hand-verified words at 100%
plus 1024 generated syllable-combination words at 100%.

## Voices

- Default: local Bangla formant synthesis (zero-dependency, deterministic,
  robot-like but intelligible; used in the shipped yamdoot short).
- ElevenLabs Bangla: adapter implemented (`ELEVENLABS_API_KEY` + per-character
  voice IDs in `voices.json` / env). Without a key the engine falls back to
  formant synth — never silently calling a network service. For the yamdoot
  project, put the key in `projects/yamdoot-vs-kerani/.env` (gitignored;
  see `.env.example`), run `list-voices.ts` to pick Bangla voices, fill
  `voices.json`, then build with `--eleven`.
- Code-switching: lines can mix Bengali and Latin script; G2P routes per word
  by Unicode block.

## Captions & reading speed

`add_captions` builds cues from dialogue timings (SRT/VTT/ASS karaoke via
`@animatic/audio`). Keep lines short; the QA layer flags overlaps
(`dialogue-overlap`) and audio extending past scene end
(`av-length-mismatch`).
