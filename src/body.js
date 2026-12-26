/** Body with outlined limbs. Arm angles are degrees away from hanging straight down. */
import { n, INK, shade, path, ellipse } from "./draw.js";

export const POSES = {
  stand: { armL: [10, 4], armR: [10, 4] },
  wave: { armL: [10, 4], armR: [92, 68] },
  cheer: { armL: [112, 30], armR: [112, 30] },
  shrug: { armL: [30, 75], armR: [30, 75] },
  hips: { armL: [48, -100], armR: [48, -100] },
  point: { armL: [10, 4], armR: [92, 0] },
  think: { armL: [10, 4], armR: [74, -192] },
  clap: { armL: [35, -112], armR: [35, -112] },
};
export function poseAngles(pose) {
  if (typeof pose !== "string") return pose;
  if (!Object.hasOwn(POSES, pose)) throw new Error(`Unknown pose "${pose}". Use: ${Object.keys(POSES).join(", ")}`);
  return POSES[pose];
}
/** step is null when standing, or the walk cycle phase in radians. */
export function drawBody(c, r, yaw, pose, step = null, { sit = 0, held = null } = {}) {
  const angles = poseAngles(pose);
  const tall = c.build === "tall", torso = r * (tall ? 1.45 : 1.05), leg = r * (tall ? 1.7 : 0.9);
  // sitting lowers the upper body while the feet stay on the floor
  const top = r * 0.98, hip = top + torso, foot = hip + leg, drop = leg * 0.5 * sit;
  const narrow = 1 - Math.abs(Math.sin(yaw)) * 0.18, sh = r * 0.58 * narrow, turn = Math.sin(yaw);
  const limb = (pts, color, w) => {
    const d = `M ${pts.map((q) => `${n(q[0])} ${n(q[1])}`).join(" L ")}`;
    return path(d, "none", INK, w + r * 0.08) + path(d, "none", color, w);
  };
  const arm = (side) => {
    const [a, b] = angles[side < 0 ? "armL" : "armR"].map((v) => (v * Math.PI) / 180);
    const s0 = [side * sh * 0.88, top + r * 0.27], len = torso * 0.46;
    const elbow = [s0[0] + side * Math.sin(a) * len, s0[1] + Math.cos(a) * len];
    const hand = [elbow[0] + side * Math.sin(a + b) * len, elbow[1] + Math.cos(a + b) * len];
    const sleeve = [s0[0] + (elbow[0] - s0[0]) * 0.75, s0[1] + (elbow[1] - s0[1]) * 0.75];
    return limb([s0, elbow, hand], c.skin, r * 0.19) + limb([s0, sleeve], c.shirt, r * 0.3) +
      ellipse(hand[0], hand[1], r * 0.15, r * 0.15, c.skin, `stroke="${INK}" stroke-width="${n(r * 0.04)}"`) +
      (side > 0 && held ? held(hand[0], hand[1]) : "");
  };
  const legs = [-1, 1].map((side) => {
    const x = side * r * 0.25 * narrow;
    // front-view walk: feet alternately lift and drift in the walking direction
    const swing = step === null ? 0 : Math.sin(step + (side > 0 ? Math.PI : 0));
    const lift = Math.max(0, swing) * r * 0.22, dx = swing * turn * r * 0.45;
    const knee = [x * (1 + 0.7 * sit) + dx * 0.5, (hip + drop + foot) / 2 - lift * 0.5 - sit * (foot - hip - drop) * 0.3];
    const end = [x * (1 + 0.5 * sit) + dx, foot - r * 0.12 - lift];
    return limb([[x, hip + drop - r * 0.1], ...(sit > 0 ? [knee] : []), end], c.pants, r * 0.33) +
      ellipse(x * (1 + 0.5 * sit) + dx + turn * r * 0.18 + side * r * 0.04, foot - lift, r * 0.29, r * 0.16, c.shoes, `stroke="${INK}" stroke-width="${n(r * 0.04)}"`);
  }).join("");
  const body = `M ${n(-sh * 0.55)} ${n(top)} C ${n(-sh)} ${n(top)} ${n(-sh)} ${n(top + r * 0.35)} ${n(-sh * 0.93)} ${n(hip)} Q 0 ${n(hip + r * 0.15)} ${n(sh * 0.93)} ${n(hip)} C ${n(sh)} ${n(top + r * 0.35)} ${n(sh)} ${n(top)} ${n(sh * 0.55)} ${n(top)} Z`;
  const neck = limb([[turn * r * 0.08, r * 0.7], [0, top + r * 0.08]], shade(c.skin, 0.12), r * 0.27);
  const collar = path(`M ${n(-r * 0.24 + turn * r * 0.1)} ${n(top)} Q ${n(turn * r * 0.15)} ${n(top + r * 0.3)} ${n(r * 0.24 + turn * r * 0.1)} ${n(top)}`, c.skin, INK, r * 0.04);
  // the arm on the far side of a turned body goes behind the torso
  const far = turn > 0.2 ? -1 : turn < -0.2 ? 1 : 0;
  const behind = far ? arm(far) : "", front = [-1, 1].filter((s) => s !== far).map(arm).join("");
  const upper = behind + neck + path(body, c.shirt, INK, r * 0.04) + collar + front;
  // thighs come toward the viewer when seated, so legs are drawn over the torso
  const low = `<g transform="translate(0 ${n(drop)})">${upper}</g>`;
  return { svg: sit > 0.5 ? low + legs : legs + low, foot, drop };
}
