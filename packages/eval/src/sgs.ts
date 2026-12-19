/**
 * SGS (Studio Grade Score) re-exported from the agent package so the eval
 * package and tools share one deterministic implementation.
 */
export {
  scoreStudioGrade, withCriticPanel, applySgsCalibration, summarizeSgs,
  SGS_WEIGHTS, SGS_DIMENSIONS,
  type SgsReport, type SgsSubscore, type SgsOptions, type SgsDimension,
  type SgsCriticOverlay, type SgsSuggestion,
} from "@animatic/agent";
