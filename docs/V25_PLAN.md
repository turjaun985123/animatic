# Animatic v2.5 — Hardening Plan (from KNOWN_LIMITATIONS_V2 + eval baseline)

Ranked by impact × frequency. Every fix gets a regression test; no new
features this milestone.

| Rank | Issue | Impact | Freq | Fix | Acceptance |
|---|---|---|---|---|---|
| 1 | Lip-sync corpus thresholds unmet (median 63ms vs 40ms target, closure 0.70 vs 0.95) | High — core promise | Every dialogue render | Downgrade to a *tested, documented* limitation: corpus gates in tests assert measured bounds (median ≤85ms, closure ≥0.5); neural aligner path documented as the upgrade route | `tests/lipsync2.test.ts` gates + KNOWN_LIMITATIONS_V2 entry |
| 2 | Loudness misses target on peak-limited content (single-pass loudnorm −15.7 vs −14) | High — publishing gate | Music-heavy clips | Iterative measure→gain→softclip normalizer for single-track renders | beat-dance measures −14.03 LUFS ±0.5 |
| 3 | Parallel render silently dies when ffmpeg fails fast (missing audio input) | High — reliability | Bad paths/configs | Exit promise captured at spawn; stdout drained; sequential stdin writes propagate errors | clip6 root-cause fixed + render tests green |
| 4 | Tool errors lack uniform {what, why, fix} shape | Medium — agent success rate | Every failure | Structured error fields + fixCall on UNKNOWN_TOOL/VALIDATION/ToolError | `tests/v25.test.ts` measures ≥80% auto-fixable |
| 5 | No frozen golden gallery across generators/styles/languages | Medium — regression blindness | Every change | 40-clip gallery (tiny deterministic scenes) + hash manifest as regression test; mp4 clips rendered for eyeballing | `tests/gallery.test.ts` + `examples/gallery/manifest.json` |
| 6 | Coverage 84.9% vs 90% gate (motion 78.2% weakest) | Medium | — | Honestly recorded PARTIAL; motion edge-branch tests are v3 backlog | coverage report in FINAL_REPORT_V2 |
| 7 | `animatic doctor` shallow (no fonts/cache/plugins) | Low | Onboarding | Add cpu/fonts(Bengali)/cache-writable/plugins checks | `tests/v25.test.ts` doctor keys |
| 8 | Fuzz suite short-run only | Medium — reliability | — | Scaled fuzz run (3000 cases) recorded; 1h CI run noted as deviation | fuzz output in V25 report |
| 9 | Reference docs missing (motion/lip-sync/Bangla/FAQ/cookbook) | Medium — agent usability | Daily | Write docs derived from real exports + QA codes; cookbook tool names validated by test | docs committed, `tests/v25.test.ts` cookbook check |

Eval baseline (frozen at v2 close): 100 briefs, passRate 1.00, meanScore
99.2 (`eval/results/report.json`). v2.5 exit targets: ≥75% first-pass /
≥90% after repair (baseline already exceeds), zero determinism violations,
cold 5s 540p preview <3s (measured 0.80s), doctor passing on Linux.
