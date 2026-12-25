/** Character specification: the JSON an agent writes. */
export const PALETTE = {
  skin: { porcelain: "#ffe3d0", peach: "#f9cba8", tan: "#d99a6c", brown: "#a86b45", deep: "#70452f" },
  hair: { black: "#2b2430", brown: "#6b3f2a", chestnut: "#9a4f2c", blonde: "#f0c368", pink: "#e87ca0", blue: "#4a6fc4", silver: "#c9ccd8" },
};
export const HAIR_STYLES = ["short", "bob", "long", "ponytail", "bun", "spiky"];
const DEFAULTS = {
  name: "Mina", skin: "peach", hair: "black", hairStyle: "bob", eyes: "#6a4028",
  shirt: "#e8566d", pants: "#34466b", shoes: "#2b2430", glasses: false, build: "cute",
};
const HEX = /^#[0-9a-f]{6}$/i;

/** Fill defaults and reject anything unknown, with messages an agent can act on. */
export function createCharacter(input = {}) {
  const errors = [];
  for (const key of Object.keys(input)) if (!Object.hasOwn(DEFAULTS, key)) errors.push(`unknown field "${key}"`);
  const c = { ...DEFAULTS, ...input };
  for (const key of ["skin", "hair"]) {
    if (Object.hasOwn(PALETTE[key], c[key])) c[key] = PALETTE[key][c[key]];
    else if (!HEX.test(c[key])) errors.push(`${key} must be #rrggbb or one of: ${Object.keys(PALETTE[key]).join(", ")}`);
  }
  for (const key of ["eyes", "shirt", "pants", "shoes"]) if (!HEX.test(c[key])) errors.push(`${key} must be #rrggbb`);
  if (!HAIR_STYLES.includes(c.hairStyle)) errors.push(`hairStyle must be one of: ${HAIR_STYLES.join(", ")}`);
  if (!["cute", "tall"].includes(c.build)) errors.push('build must be "cute" or "tall"');
  if (typeof c.glasses !== "boolean") errors.push("glasses must be true or false");
  if (typeof c.name !== "string") errors.push("name must be a string");
  if (errors.length) throw new Error(`Invalid character: ${errors.join("; ")}`);
  return Object.freeze(c);
}
