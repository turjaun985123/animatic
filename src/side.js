/** Profile view, drawn facing right and mirrored for left. Head centre is (0, 0). */
import { n, INK, shade, light, path, ellipse } from "./draw.js";
import { proportions, chain, reachFor, degrees, solveIK } from "./rig.js";
import { poseAngles, POSES } from "./body.js";
import { drawHand } from "./hands.js";

export function drawSide(c, ex, r, step, sway, { pose = "stand", sit = 0, held = null, reach = null, footPlant = null, footContact = null, footPlantLift = 0, handGestures = null, headTilt = 0, clothSway = 0 } = {}) {
  const { torso, leg, top, hip, foot } = proportions(c, r);
  const lw = r * 0.04, drop = leg * 0.5 * sit, angles = poseAngles(pose);
  const stroke = `stroke="${INK}" stroke-width="${n(lw)}"`;
  const limb = (pts, color, w) => { const d = "M " + pts.map((q) => `${n(q[0])} ${n(q[1])}`).join(" L "); return path(d, "none", INK, w + r * 0.08) + path(d, "none", color, w); };
  // thigh swings from the hip; the knee bends only while the leg travels forward
  const oneLeg = (phase, tone, plant = null, contactLift = 0) => {
    const a = Math.sin(phase) * 0.5, bend = Math.max(0, Math.cos(phase)) * 0.9, l = (leg - r * 0.1) / 2;
    let joints = chain([0, hip], a, -bend, l, l);
    // Planted feet use IK to keep the ankle fixed as the root travels past it.
    if (plant !== null && sit === 0) joints = solveIK([0, hip], [joints.end[0] + plant, joints.end[1] + contactLift], l, l, -1);
    // seated: keep the foot on the floor and solve for the knee in front of the body
    if (sit > 0) joints = solveIK([0, hip + drop], [joints.end[0] + (l - joints.end[0]) * sit, joints.end[1] + (foot - r * 0.12 - joints.end[1]) * sit], l, l, -1);
    const { mid: knee, end: ankle } = joints;
    return limb([[0, hip + drop - r * 0.05], knee, ankle], shade(c.pants, tone), r * 0.32) + ellipse(ankle[0] + r * 0.13, ankle[1] + r * 0.1, r * 0.3, r * 0.15, c.shoes, stroke);
  };
  // the profile arm swings with the walk, plus however far the pose differs from standing
  let raised = false;
  const oneArm = (phase, tone, key, item = null, target = null) => {
    const [da, db] = degrees(angles[key].map((v, i) => v - POSES.stand[key][i]));
    const a = Math.sin(phase) * (item ? 0.1 : 0.55) + da, len = torso * 0.45, s = [0, top + r * 0.27];
    let joints = chain(s, a, 0.35 + db, len, len);
    if (target) joints = reachFor(joints, { ...target, y: target.y - drop }, len, len, target.bend ?? 1);
    const { mid: elbow, end: hand } = joints;
    const sleeve = [(s[0] + elbow[0] * 3) / 4, (s[1] + elbow[1] * 3) / 4];
    if (key === "armR") raised = hand[1] < top;
    const gesture = handGestures?.[key === "armL" ? "left" : "right"];
    const handSvg = gesture ? drawHand(hand[0], hand[1], r, shade(c.skin, tone), gesture.kind, gesture.weight ?? 0, 1) : ellipse(hand[0], hand[1], r * 0.14, r * 0.14, shade(c.skin, tone), stroke);
    return limb([s, elbow, hand], shade(c.skin, tone), r * 0.19) + limb([s, sleeve], shade(c.shirt, tone), r * 0.3) + handSvg + (item ? item(hand[0], hand[1]) : "");
  };
  const cloth = Math.max(-1.8, Math.min(1.8, clothSway));
  const body = `M ${n(-r * 0.22)} ${n(top)} C ${n(-r * 0.46)} ${n(top + r * 0.3)} ${n(-r * 0.36)} ${n(hip)} ${n(-r * 0.3)} ${n(hip)} Q ${n(cloth * r * 0.025)} ${n(hip + r * 0.14 + cloth * r * 0.075)} ${n(r * 0.3)} ${n(hip)} C ${n(r * 0.42)} ${n(hip - r * 0.4)} ${n(r * 0.42)} ${n(top + r * 0.2)} ${n(r * 0.22)} ${n(top)} Z`;
  const folds = Math.abs(cloth) < 0.015 ? "" : path(`M ${n(-r * 0.13)} ${n(hip - r * 0.22)} q ${n(r * 0.1 + cloth * r * 0.07)} ${n(r * 0.1)} ${n(r * 0.22)} ${n(r * 0.07)}`, "none", shade(c.shirt, 0.2), r * 0.025, `opacity="${n(Math.min(0.32, Math.abs(cloth) * 0.16))}"`);
  const head = path(`M ${n(-r)} ${n(-r * 0.1)} C ${n(-r)} ${n(-r * 1.4)} ${n(r)} ${n(-r * 1.4)} ${n(r * 0.95)} ${n(-r * 0.1)} Q ${n(r * 0.93)} ${n(r * 0.12)} ${n(r * 1.14)} ${n(r * 0.32)} Q ${n(r * 1.08)} ${n(r * 0.44)} ${n(r * 0.9)} ${n(r * 0.45)} C ${n(r * 0.9)} ${n(r * 1.1)} ${n(r * 0.2)} ${n(r * 1.12)} ${n(-r * 0.2)} ${n(r * 0.88)} C ${n(-r * 0.7)} ${n(r * 0.75)} ${n(-r)} ${n(r * 0.35)} ${n(-r)} ${n(-r * 0.1)} Z`, c.skin, INK, lw);
  const eyeY = r * 0.1, shut = ex.happyEyes > 0.5 || ex.open < 0.15;
  const eye = shut
    ? path(`M ${n(r * 0.45)} ${n(eyeY)} Q ${n(r * 0.6)} ${n(eyeY + (ex.happyEyes > 0.5 ? -r * 0.14 : r * 0.08))} ${n(r * 0.76)} ${n(eyeY)}`, "none", INK, r * 0.065)
    : ellipse(r * 0.6, eyeY, r * 0.14, r * 0.23 * Math.min(1.2, ex.open), "#ffffff") + ellipse(r * 0.65, eyeY, r * 0.1, r * 0.18 * Math.min(1.2, ex.open), c.eyes) + ellipse(r * 0.67, eyeY, r * 0.05, r * 0.09, "#1d1118") + ellipse(r * 0.63, eyeY - r * 0.08, r * 0.035, r * 0.04, "#ffffff") +
      path(`M ${n(r * 0.42)} ${n(eyeY - r * 0.14)} Q ${n(r * 0.62)} ${n(eyeY - r * 0.34 * ex.open)} ${n(r * 0.78)} ${n(eyeY - r * 0.1)}`, "none", INK, r * 0.075);
  const brow = path(`M ${n(r * 0.44)} ${n(-r * (0.26 + ex.brow * 0.08) - ex.browTilt * r * 0.06)} L ${n(r * 0.78)} ${n(-r * (0.26 + ex.brow * 0.08) + ex.browTilt * r * 0.08)}`, "none", shade(c.hair, 0.2), r * 0.06);
  const mouth = ex.mouth < 0.08
    ? path(`M ${n(r * 0.58)} ${n(r * (0.64 - ex.smile * 0.06))} Q ${n(r * 0.72)} ${n(r * (0.64 + ex.smile * 0.07))} ${n(r * 0.87)} ${n(r * 0.62)}`, "none", INK, r * 0.05)
    : path(`M ${n(r * 0.6)} ${n(r * 0.6)} Q ${n(r * 0.75)} ${n(r * 0.63)} ${n(r * 0.9)} ${n(r * 0.58)} Q ${n(r * 0.78)} ${n(r * (0.62 + ex.mouth * 0.36))} ${n(r * 0.6)} ${n(r * 0.6)} Z`, "#7c2943", INK, r * 0.04);
  const tail = { long: 2.0, bob: 1.0 }[c.hairStyle];
  let back = "";
  if (tail) back = path(`M ${n(-r * 0.2)} ${n(-r * 1.1)} C ${n(-r * 1.45)} ${n(-r)} ${n(-r * 1.2)} ${n(r * 0.4)} ${n(-r * (1.15 + sway * 0.1))} ${n(r * tail)} Q ${n(-r * 0.6)} ${n(r * (tail + 0.12))} ${n(-r * 0.15)} ${n(r * (tail - 0.15))} Z`, shade(c.hair, 0.15), INK, lw);
  if (c.hairStyle === "ponytail") back = path(`M ${n(-r * 0.8)} ${n(-r * 0.75)} C ${n(-r * 1.9)} ${n(-r * 0.7)} ${n(-r * (1.55 + sway * 0.2))} ${n(r * 0.7)} ${n(-r * (1.35 + sway * 0.2))} ${n(r * 1.2)} C ${n(-r * 1.25)} ${n(r * 0.4)} ${n(-r * 1.1)} 0 ${n(-r * 0.85)} ${n(-r * 0.25)} Z`, shade(c.hair, 0.15), INK, lw);
  if (c.hairStyle === "bun") back = ellipse(-r * 0.75, -r * 1.1, r * 0.42, r * 0.4, shade(c.hair, 0.15), stroke);
  const spikes = c.hairStyle === "spiky" ? ` L ${n(-r * 1.3)} ${n(-r * 0.6)} L ${n(-r * 0.85)} ${n(-r * 0.9)} L ${n(-r * 0.8)} ${n(-r * 1.45)} L ${n(-r * 0.25)} ${n(-r * 1.2)} L ${n(r * 0.15)} ${n(-r * 1.65)} L ${n(r * 0.45)} ${n(-r * 1.15)} L ${n(r * 1.1)} ${n(-r * 1.2)}`
    : ` C ${n(-r * 1.2)} ${n(-r * 1.4)} ${n(r * 0.5)} ${n(-r * 1.65)} ${n(r * 0.98)} ${n(-r * 0.55)}`;
  const hair = path(`M ${n(-r * 0.75)} ${n(r * 0.45)} C ${n(-r * 1.05)} ${n(r * 0.2)} ${n(-r * 1.1)} ${n(-r * 0.2)} ${n(-r * 1.05)} ${n(-r * 0.3)}${spikes} Q ${n(r * 0.55)} ${n(-r * 0.4)} ${n(r * 0.3)} ${n(-r * 0.55)} Q ${n(r * 0.15)} ${n(-r * 0.2)} ${n(-r * 0.15)} ${n(-r * 0.15)} Q ${n(-r * 0.5)} 0 ${n(-r * 0.75)} ${n(r * 0.45)} Z`, c.hair, INK, lw) +
    path(`M ${n(-r * 0.55)} ${n(-r * 0.95)} Q 0 ${n(-r * 1.2)} ${n(r * 0.45)} ${n(-r * 0.95)}`, "none", light(c.hair, 0.35), r * 0.1, 'opacity="0.75"');
  const ear = ellipse(-r * 0.2, r * 0.15, r * 0.15, r * 0.21, c.skin, stroke);
  const blush = ellipse(r * 0.45, r * 0.42, r * 0.14, r * 0.08, "#f0607a", `opacity="${n(ex.blush * 0.4)}"`);
  const glasses = c.glasses ? ellipse(r * 0.62, eyeY, r * 0.22, r * 0.3, "none", `stroke="#4a3b52" stroke-width="${n(r * 0.045)}"`) + path(`M ${n(r * 0.4)} ${n(eyeY)} L ${n(-r * 0.15)} ${n(eyeY)}`, "none", "#4a3b52", r * 0.045) : "";
  const neck = limb([[0, r * 0.7], [0, top + r * 0.08]], shade(c.skin, 0.12), r * 0.26);
  const lower = (svg) => (drop ? `<g transform="translate(0 ${n(drop)})">${svg}</g>` : svg);
  const far = oneArm(step, 0.2, "armL", null, reach?.left), near = oneArm(step + Math.PI, 0, "armR", held, reach?.right ?? (reach?.x !== undefined ? reach : null));
  const behind = lower(back) + lower(far), legs = oneLeg(step + Math.PI, 0.2, footPlant?.left ?? null, footContact?.left ? footPlantLift : 0) + oneLeg(step, 0, footPlant?.right ?? null, footContact?.right ? footPlantLift : 0);
  const headContent = head + blush + eye + brow + mouth + ear + hair + glasses;
  const headFace = headTilt === 0 ? headContent : `<g transform="rotate(${n(headTilt)} 0 0)">${headContent}</g>`;
  return { foot, svg: behind + legs + lower(neck + path(body, c.shirt, INK, lw) + folds + (raised ? "" : near) + headFace + (raised ? near : "")) };
}
