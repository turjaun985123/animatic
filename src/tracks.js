/** Agent-authored keyframe tracks. Keys are plain JSON and sampled deterministically. */
export const TRACK_EASINGS = ["linear", "smooth", "ease-in", "ease-out", "hold"];
export const TRACK_CHANNELS = ["root", "pose", "face", "look", "head"];

const clamp = (v) => Math.min(1, Math.max(0, v));

function easeProgress(name = "smooth", value) {
  const u = clamp(value);
  if (name === "linear") return u;
  if (name === "ease-in") return u * u;
  if (name === "ease-out") return 1 - (1 - u) ** 2;
  if (name === "hold") return 0;
  return u * u * (3 - 2 * u);
}

/** Validate and sort one channel. Full channel-specific validation lives in timeline.js. */
export function sortKeys(keys) {
  return Object.freeze([...keys].sort((a, b) => a.at - b.at));
}

/** Sample two adjacent already-normalized values. */
export function sampleKeys(keys, time, initial, decode, interpolate) {
  if (!keys?.length || time < keys[0].at) return initial;
  let left = keys[0];
  let leftValue = decode(left, initial);
  if (time === left.at || keys.length === 1) return leftValue;
  for (let i = 1; i < keys.length; i++) {
    const right = keys[i];
    const rightValue = decode(right, leftValue);
    if (time < right.at) {
      const u = easeProgress(left.ease ?? "smooth", (time - left.at) / (right.at - left.at));
      return interpolate(leftValue, rightValue, u);
    }
    left = right;
    leftValue = rightValue;
  }
  return leftValue;
}

export function mixNumbers(a, b, t) {
  return Object.fromEntries(Object.keys(a).map((key) => [key, a[key] + (b[key] - a[key]) * t]));
}
