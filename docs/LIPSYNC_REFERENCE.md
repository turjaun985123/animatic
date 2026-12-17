# Lip-Sync Reference

Pipeline: text → phonemes (G2P) → alignment to audio → visemes (coarticulated)
→ mouth/jaw tracks. All stages are pure code; neural aligners/TTS plug in
behind interfaces and every adapter ships a code fallback.

## G2P providers (`packages/lipsync/src/`)

| Provider | Entry point | Notes |
|---|---|---|
| English | `graphemeToPhonemes` (g2p.ts) | Rule-based + dictionary overrides |
| Bangla | `banglaToPhonemes(text, opts)` (g2p.ts) | Clusters, anusvara/visarga, aspirates as base+HH, nukta; dialect option standard/colloquial. See `docs/BANGLA.md` |
| Hindi | `hindiToPhonemes` (g2pLangs.ts) | Devanagari rules |
| Spanish | `spanishToPhonemes` | |
| French | `frenchToPhonemes` | |
| Arabic | `arabicToPhonemes` | |

Code-switching is handled per-word by Unicode block (`lang` field on dialogue
lines). IPA input falls back to visemes by articulatory features when no
ARPAbet mapping exists.

## Aligners (`aligners.ts`, `ensemble.ts`)

- `TranscriptAligner` — duration model + VAD + dip/centroid refinement +
  end-anchor warp (default, zero-dependency).
- `AcousticAligner` — spectral-change segmentation of the audio.
- `EnsembleAligner` — merges multiple aligners, per-phoneme confidence out.
- `ExternalProcessAligner` — runs a configured command template
  (wav2vec2-CTC / Whisper / MFA adapters); output cached as an artifact so
  replays stay deterministic.
- `StreamingLipSync` — chunked alignment for live/avatar paths.

Measured on the synthetic corpus (formant-synth ground truth): median onset
error ≈63 ms, bilabial closure accuracy ≈0.70, flicker ≤8/s. Spec targets
(≤40 ms, ≥0.95) are **not met** by the pure-code path — see
`docs/KNOWN_LIMITATIONS_V2.md`. The external/neural path is the documented
route to spec.

## Visemes (`visemes.ts`)

- `vis9` — REST, MBP, AI, E, O, U, FV, L, DTS (default).
- `vis15` — finer split for premium mouths.
- `mouthArtForViseme(viseme, setName)` → `{jawOpen, lipWidth, lipRound,
  teethShow, tongueShow}`.
- Coarticulation (`coarticulation.ts`): anticipation window, minimum hold,
  and bilabial closure snap. Non-human mouth rigs (animal/blob/robot/puppet)
  live in `mouthRigs.ts`; `autoMapMouthArt` maps custom mouth art.

## Performance & prosody

Prosody extraction (F0/energy/rate/pauses) drives head bob, brow and jaw
energy; emotion modulation scales articulation. Singing tracks sustain
vowels with vibrato-synced jaw. `retimeAlignment` / `retimeDialogueTracks`
re-fit alignment + tracks when a dub takes longer/shorter than the source.

## QA & auto-tune (`qa.ts`)

`lipSyncQA` reports onset error percentiles, closure accuracy, vowel
confusion and flicker rate; `run_lipsync_qa` exposes it as a tool.
`autoTuneLipSyncV2` runs coordinate descent over articulation/anticipation/
hold to maximize the score for a given character.
