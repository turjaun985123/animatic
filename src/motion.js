/**
 * Stateless, frame-order-independent secondary motion.
 * Impulses are solved analytically as damped oscillators, so seeking and
 * parallel rendering produce the same result as sequential playback.
 */
export const MOTION_PRESETS = ["natural", "soft", "stiff", "heavy", "off"];
export const MOTION_COMPONENTS = ["intensity", "hair", "cloth", "head", "body", "arms"];

const PRESETS = {
  natural: {
    hair: { frequency: 2.2, damping: 0.43, scale: 1 },
    cloth: { frequency: 2.8, damping: 0.58, scale: 1 },
    head: { frequency: 2.0, damping: 0.62, scale: 5.2 },
    body: { frequency: 2.5, damping: 0.66, scale: 3.4 },
    arms: { frequency: 2.7, damping: 0.55, scale: 4.5 },
  },
  soft: {
    hair: { frequency: 1.55, damping: 0.32, scale: 1.2 },
    cloth: { frequency: 1.9, damping: 0.42, scale: 1.15 },
    head: { frequency: 1.7, damping: 0.48, scale: 6.2 },
    body: { frequency: 1.8, damping: 0.52, scale: 3.8 },
    arms: { frequency: 1.9, damping: 0.43, scale: 5.2 },
  },
  stiff: {
    hair: { frequency: 3.6, damping: 0.78, scale: 0.72 },
    cloth: { frequency: 4.0, damping: 0.82, scale: 0.7 },
    head: { frequency: 3.2, damping: 0.82, scale: 3.6 },
    body: { frequency: 3.4, damping: 0.84, scale: 2.5 },
    arms: { frequency: 3.7, damping: 0.8, scale: 3.2 },
  },
  heavy: {
    hair: { frequency: 1.25, damping: 0.38, scale: 1.35 },
    cloth: { frequency: 1.45, damping: 0.45, scale: 1.3 },
    head: { frequency: 1.35, damping: 0.5, scale: 7.0 },
    body: { frequency: 1.5, damping: 0.54, scale: 4.5 },
    arms: { frequency: 1.45, damping: 0.48, scale: 5.8 },
  },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const zero = () => ({ hair: 0, cloth: 0, head: 0, body: 0, arms: 0 });

/** Return the displacement of one damped spring after an instantaneous impulse. */
export function springDisplacement(time, at, amplitude, frequency = 2, damping = 0.55) {
  if (![time, at, amplitude, frequency, damping].every(Number.isFinite) || frequency <= 0 || damping < 0 || damping >= 1) {
    throw new Error("springDisplacement needs finite values, frequency > 0 and damping in [0, 1)");
  }
  const elapsed = time - at;
  if (elapsed < 0 || elapsed > 4) return 0;
  const omega = Math.PI * 2 * frequency;
  const damped = omega * Math.sqrt(1 - damping * damping);
  return amplitude * Math.exp(-damping * omega * elapsed) * Math.sin(damped * elapsed);
}

/** Validate the optional per-character secondary-motion profile. */
export function validateMotionConfig(config, id = "character") {
  if (config === undefined) return [];
  const errors = [];
  if (!config || typeof config !== "object" || Array.isArray(config)) return [`${id}: motion must be an object`];
  for (const key of Object.keys(config)) if (!MOTION_COMPONENTS.includes(key) && key !== "preset") errors.push(`${id}: unknown motion setting "${key}"`);
  if (config.preset !== undefined && !MOTION_PRESETS.includes(config.preset)) errors.push(`${id}: motion.preset must be ${MOTION_PRESETS.join(", ")}`);
  for (const key of MOTION_COMPONENTS) {
    if (config[key] !== undefined && !(Number.isFinite(config[key]) && config[key] >= 0 && config[key] <= 2.5)) {
      errors.push(`${id}: motion.${key} must be between 0 and 2.5`);
    }
  }
  return errors;
}

/**
 * Evaluate secondary motion using authored actions as impulses. No mutable
 * simulation state is kept: the same (character, time) always yields the same
 * values, including on workers that render frames out of order.
 */
export function secondaryMotionAt(character, time, gaitPhase = null, actions = character.actions ?? []) {
  const config = character.motion;
  if (!config || config.preset === "off") return zero();
  const preset = PRESETS[config.preset ?? "natural"];
  if (!preset || !Number.isFinite(time) || time < 0) return zero();

  const intensity = config.intensity ?? 1;
  const result = zero();
  const emit = (component, at, amplitude) => {
    const material = preset[component];
    const factor = config[component] ?? 1;
    if (factor === 0 || amplitude === 0) return;
    result[component] += springDisplacement(time, at, amplitude * material.scale * factor * intensity, material.frequency, material.damping);
  };

  for (const action of actions) {
    const at = action.at, end = at + action.duration;
    if (time < at - 4 || time > end + 4) continue;
    const direction = action.type === "walk" ? Math.sign((action.to ?? character.x) - (character.x ?? 0)) || 1 : (action.direction ?? 1);
    if (action.type === "walk") {
      emit("hair", at, 0.38 * direction); emit("hair", end, -0.28 * direction);
      emit("cloth", at, 0.28 * direction); emit("cloth", end, -0.22 * direction);
      emit("head", at, -0.22 * direction); emit("head", end, 0.18 * direction);
      emit("body", at, 0.24 * direction); emit("body", end, -0.2 * direction);
      emit("arms", at, -0.32 * direction); emit("arms", end, 0.26 * direction);
    } else if (action.type === "jump") {
      const launch = at + action.duration * 0.18, landing = at + action.duration * 0.82;
      emit("hair", launch, -0.35); emit("hair", landing, 0.72);
      emit("cloth", launch, -0.3); emit("cloth", landing, 0.68);
      emit("head", landing, -0.55); emit("body", landing, 0.8); emit("arms", landing, 0.55);
    } else if (action.type === "fall") {
      const impact = at + action.duration * 0.78;
      emit("hair", impact, 0.85 * direction); emit("cloth", impact, 0.8 * direction);
      emit("head", impact, -0.72 * direction); emit("body", impact, 1.0 * direction); emit("arms", impact, 0.75);
    } else if (action.type === "recover") {
      emit("hair", at + action.duration * 0.12, -0.32);
      emit("cloth", at + action.duration * 0.12, -0.28);
      emit("head", at + action.duration * 0.12, 0.36);
      emit("body", at + action.duration * 0.12, -0.38);
      emit("arms", at + action.duration * 0.12, -0.3);
    } else if (action.type === "react" && action.kind === "recoil") {
      emit("hair", at, 0.52); emit("cloth", at, 0.42); emit("head", at, -0.62); emit("body", at, 0.52); emit("arms", at, 0.48);
    } else if (action.type === "react" && action.kind === "settle") {
      emit("hair", at, -0.25); emit("cloth", at, -0.2); emit("head", at, 0.28); emit("body", at, -0.22); emit("arms", at, -0.18);
    }
  }

  // Gait motion is phase-locked, not time-locked, so it survives seeking,
  // variable frame rates and walk-to-run style transitions.
  if (gaitPhase !== null && Number.isFinite(gaitPhase)) {
    result.hair += Math.sin(gaitPhase - 0.7) * 0.13 * (config.hair ?? 1) * intensity;
    result.cloth += Math.sin(gaitPhase * 2 - 0.35) * 0.075 * (config.cloth ?? 1) * intensity;
    result.head += Math.sin(gaitPhase + 0.4) * 1.25 * (config.head ?? 1) * intensity;
    result.body += Math.sin(gaitPhase * 2 + 0.2) * 0.85 * (config.body ?? 1) * intensity;
    result.arms += Math.sin(gaitPhase + Math.PI) * 1.4 * (config.arms ?? 1) * intensity;
  }

  result.hair = clamp(result.hair, -1.8, 1.8);
  result.cloth = clamp(result.cloth, -1.8, 1.8);
  result.head = clamp(result.head, -12, 12);
  result.body = clamp(result.body, -8, 8);
  result.arms = clamp(result.arms, -12, 12);
  return result;
}
