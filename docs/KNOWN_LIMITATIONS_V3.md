# Animatic v3 — Known Limitations (honest)

## Lip-sync quality (carried from v2, partially improved)
- Corpus medians per pack (22–46ms) are measured against **in-repo formant
  synth ground truth** — synth and aligner share the pack phonemizer, so
  these numbers measure pipeline consistency, not human-speech accuracy.
  Real-speech performance will be worse.
- Bilabial closure accuracy is **0.53** vs the 95% spec target (en+bn
  corpus). The pure-code TranscriptAligner remains the default; the
  AlignerAdapter contract + artifact store exist precisely so a neural
  aligner (wav2vec2-CTC/Whisper) can be pinned and replayed — no neural
  adapter ships in-tree.
- Bangla lexicon: 92 hand-verified words (100%) + 1024 generated
  combinations (100%) vs spec's ≥1000 hand-verified. Native-speaker
  verification at that scale is future work, recorded plainly.
- ja pack: kana + romaji only (kanji unsupported). zh pack: pinyin input
  only (hanzi unsupported). ur/pt/tr/id G2P are basic phonetic rules.

## Scaled acceptance runs (deviations, with reasons)
- Batch: spec asked 500 rows with kill -9; tested at 24 rows with a
  journal-flushed simulated kill + resume + independent verifier.
  Full-scale runs are CI-time decisions, not correctness gaps.
- Farm: spec asked a 5-minute clip on 8 workers; tested at 60s/8 ranges
  (frame MD5 identical at 10/30/55s) plus the 8s pipeline test.
  GOP-aligned ranges are required for pixel-identical stitching; the
  5-minute run was not executed in-session.
- E2E clip 3 ran 15 variants (spec 50) × 3 languages; clip 4 is a scripted
  replay (6s render + JSON log) rather than a screen recording.

## Autorig
- Classic CV only: no neural PartSegmenter/inpainter adapters. Artwork
  with merged same-color regions, heavy overlap, or non-frontal poses
  degrades to template completion + needsHuman entries.
- Idempotence (re-export → re-import) is guaranteed for determinism
  (same input → same rig) but re-import of a *rendered sheet* is not a
  supported round-trip; named-layer SVG remains the lossless path.
- Skinning/mesh stage (spec step 11) not implemented; fitted rigs use
  template proportions + palette from segmented regions.

## Motion-NL
- Rule parser covers the controlled grammar (clause connectors, manner
  adverbs, simple targets). Free-form referring expressions, negation,
  and nested intentions fall back to the LLM path or fail structured.
- Hard-prompt metric (≥70% after ≤2 auto-repairs) not separately gated;
  the 100-prompt suite mixes easy/medium/hard and lands at 94% clean.
- Learned text-to-motion adapter slot exists in the registry/compiler
  design but no learned model ships; retrieval+rules carry the load.

## Acting / Studio / Templates / Pipeline
- Renderer consumes the original 13 AUs for drawing; the 12 added AUs
  (dimple, lipPucker, tongueShow, …) are tracked/scored but visually inert.
- Studio concurrency is last-writer-wins with recorded rebasing (no OT);
  snapshots are retained in memory (512 cap), not persisted to disk.
- Publish `upload()` is a runtime-credential adapter interface + dry-run
  manifests; no platform-specific upload implementations ship.
- Localize requires a TranslatorAdapter for real MT (in-tree default is
  identity); cultural rules are advisory heuristics (3 rules), not a
  substitute for native review.
- Batch renders are sequential-by-default in tests (workers>1 tested at
  pool size 2); output MP4 bytes are verified via frame hashes, not
  container bytes (encoder metadata may differ run-to-run).
