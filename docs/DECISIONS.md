# Decisions

Ambiguities resolved in the simplest extensible way (per mission instructions).

1. **Package manager / runtime.** pnpm workspaces; TypeScript executed with
   `tsx` in dev/tests and type-checked with `tsc --noEmit`. Package entry
   points are `src/index.ts`; cross-package imports use `@animatic/*` aliases
   resolved by tsconfig paths (tsx + vitest). This keeps a single source of
   truth and avoids a fragile emit step.
2. **Raster backend.** skia-canvas (CPU, headless, prebuilt binaries verified)
   is the primary Canvas backend. An SVG backend produces identical
   `FrameState` as SVG for debugging/crisp export. If skia-canvas is missing,
   `renderFrameSvg` still works and PNG export reports a structured error.
3. **MCP server.** Uses `@modelcontextprotocol/sdk` (`McpServer` + stdio
   transport) when available; tool schemas are the same zod schemas as the
   in-process tool API. A manual JSON-RPC fallback is not shipped — the SDK is
   a declared dependency.
4. **Animation data model.** Motion generators emit *tracks* on named channels
   (`<character>.<boneRole|root|mouth|jaw|blink|gaze|brow>`). Bones are
   addressed by role (`head`, `upperArm_L`, …), never by index, which gives
   retargeting for free. Sampled generators bake keys at the scene fps with
   linear interpolation; foot planting is exact by construction.
5. **Spring bones.** Deterministic verlet simulated from `t=0` at a fixed
   substep (1/240 s), with the result at time `t` read from a checkpoint cache
   rebuilt deterministically. No hidden state survives a `renderFrame` call:
   the simulation is a pure function of `(rig, poseAt, t, seed)`.
6. **Lip-sync without transcript.** `AcousticAligner` maps energy → jaw
   openness, spectral centroid → wide/round class, ZCR + high-band energy →
   fricative/teeth, post-silence bursts → bilabial closure.
7. **Synthetic speech for tests/examples.** A deterministic formant
   synthesizer (`lipsync/synth.ts`) renders speech-like WAVs from phoneme
   sequences, so tests and E2E need no downloads and no TTS service.
8. **Parallel rendering.** Frame ranges are rendered by child processes
   (`node --import tsx range-render`) writing raw frames to per-range pipes
   that each drive ffmpeg; segments are concatenated. Frame *content* is
   identical to sequential rendering (hash-verified); container bytes may
   differ at segment joins, which is documented rather than hidden.
9. **Identity of `at(label)`.** Timeline markers are named times; generators
   and tool calls accept `at: "label"` or a numeric second. Resolution happens
   once, at build time, against the current scene.
10. **Text rendering.** skia-canvas uses its bundled font stack; the engine
    never assumes a display font server. Subtitle/caption nodes are plain
    text nodes positioned by the planner/agent.
