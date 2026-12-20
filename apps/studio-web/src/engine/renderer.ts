import type { CharacterFramePose, CharacterNode, FrameState, SceneDocument } from './types';
import { hashFloat } from './prng';
import { evaluateFrame } from './evaluator';

export interface RenderOptions {
  showRig?: boolean;
  showSafeAreas?: boolean;
  showHud?: boolean;
}

function boilOffset(seed: number, steppedT: number, boil: number, idx: number): [number, number] {
  if (boil <= 0.01) return [0, 0];
  const tick = Math.floor(steppedT * 12);
  const dx = (hashFloat(seed, tick + idx * 17, 1) - 0.5) * 2 * boil;
  const dy = (hashFloat(seed, tick + idx * 29, 2) - 0.5) * 2 * boil;
  return [dx, dy];
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fill: string,
  stroke?: string,
  lineWidth = 2
) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawDhakaBackdrop(ctx: CanvasRenderingContext2D, scene: SceneDocument, fs: FrameState, isDusk: boolean) {
  const sx = scene.width / 1080;
  const grad = ctx.createLinearGradient(0, 0, 0, scene.height);
  grad.addColorStop(0, scene.backgroundTop);
  grad.addColorStop(1, scene.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, scene.width, scene.height);

  // Soft sunlit / dusk glow (exact positions adapted from packages/templates/src/bangladesh.ts)
  const sunX = 950 * sx;
  const sunY = isDusk ? 210 : 112;
  ctx.save();
  ctx.fillStyle = isDusk ? 'rgba(255,190,120,0.32)' : '#ffe39b';
  ctx.beginPath();
  ctx.ellipse(sunX, sunY, isDusk ? 98 : 72, isDusk ? 98 : 72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isDusk ? '#ffd28c' : '#fff3c2';
  ctx.beginPath();
  ctx.ellipse(sunX, sunY, isDusk ? 62 : 48, isDusk ? 62 : 48, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Gentle drifting clouds
  ctx.fillStyle = isDusk ? 'rgba(255,214,178,0.22)' : 'rgba(255,255,255,0.45)';
  for (let i = 0; i < 3; i++) {
    const cx = ((fs.steppedT * (6 + i * 2) + i * 420) % (scene.width + 260)) - 130;
    const cy = 96 + i * 46;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 62 + i * 12, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 34, cy - 10, 38, 16, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 28, cy - 6, 30, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Far Dhaka skyline (authentic silhouette points from bangladesh.ts)
  const skyline: Array<[number, number]> = [
    [0, 330], [0, 264], [85, 264], [85, 218], [142, 218], [142, 280],
    [218, 280], [218, 238], [286, 238], [286, 300], [365, 300], [365, 224],
    [418, 224], [418, 276], [516, 276], [516, 246], [594, 246], [594, 308],
    [690, 308], [690, 232], [755, 232], [755, 285], [840, 285], [840, 215],
    [902, 215], [902, 270], [990, 270], [990, 238], [1080, 238], [1080, 336],
  ].map(([px, py]) => [px * sx, py]);
  drawPolygon(ctx, skyline, isDusk ? '#424268' : '#6da8a4');

  // Building windows
  ctx.fillStyle = isDusk ? '#ffe39b' : '#d5e9c6';
  const wins: Array<[number, number]> = [
    [102, 234], [122, 234], [242, 250], [262, 250], [382, 242], [400, 242],
    [708, 250], [728, 250], [856, 234], [876, 234], [1014, 252], [1034, 252],
  ];
  for (const [wx, wy] of wins) {
    ctx.fillRect(wx * sx, wy, 10 * sx, 14);
    ctx.fillRect(wx * sx, wy + 22, 10 * sx, 14);
  }

  // Buriganga river plane
  drawPolygon(
    ctx,
    [[0, 332], [scene.width, 332], [scene.width, 492], [0, 474]],
    isDusk ? '#2d4d6b' : '#328f9c'
  );
  drawPolygon(
    ctx,
    [[0, 353], [scene.width, 363], [scene.width, 371], [0, 361]],
    isDusk ? 'rgba(255,200,130,0.35)' : '#79c7bd'
  );

  // Subtle animated river ripples
  ctx.strokeStyle = isDusk ? 'rgba(255,220,175,0.4)' : '#a5dbca';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const rx = ((48 + i * 165 + Math.sin(fs.wavePhase + i) * 14) % (scene.width - 40));
    const ry = 402 + (i % 2) * 24;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + 78, ry + 2);
    ctx.stroke();
  }

  // Animated traditional wooden boat (nouka)
  const bx = fs.boatX;
  const by = 414 + fs.boatBob;
  ctx.save();
  ctx.translate(bx, by);
  drawPolygon(ctx, [[-42, 2], [44, 2], [28, 17], [-28, 17]], '#b7603a', '#6e371f', 1.5);
  ctx.strokeStyle = '#6e4c36';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-2, -36);
  ctx.lineTo(-2, 3);
  ctx.stroke();
  drawPolygon(ctx, [[-2, -34], [-2, 0], [26, 0]], '#fff0c2', '#8c6946', 1.8);
  ctx.restore();

  // Near grassy bank
  drawPolygon(
    ctx,
    [
      [0, 455], [170 * sx, 433], [323 * sx, 458], [486 * sx, 440],
      [650 * sx, 458], [822 * sx, 436], [scene.width, 459], [scene.width, 600], [0, 600],
    ],
    isDusk ? '#3b5c49' : '#67935e'
  );

  // Stage ground
  ctx.fillStyle = isDusk ? '#8d6e53' : '#d4a76a';
  ctx.fillRect(0, 592, scene.width, scene.height - 592);
  ctx.strokeStyle = isDusk ? '#c89e72' : '#f3d09a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 592);
  ctx.lineTo(scene.width, 592);
  ctx.stroke();

  // Dusk tea-stall festive string bulbs
  if (isDusk) {
    ctx.strokeStyle = '#2d2126';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 185);
    ctx.quadraticCurveTo(scene.width * 0.5, 255, scene.width, 185);
    ctx.stroke();
    for (let i = 1; i < 11; i++) {
      const u = i / 11;
      const lx = scene.width * u;
      const ly = (1 - u) * (1 - u) * 185 + 2 * (1 - u) * u * 255 + u * u * 185;
      ctx.fillStyle = 'rgba(255, 214, 112, 0.35)';
      ctx.beginPath();
      ctx.arc(lx, ly + 8, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff0b3';
      ctx.beginPath();
      ctx.arc(lx, ly + 8, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Framing foliage stems & leaves
  for (const [i, x] of [42 * sx, 1020 * sx].entries()) {
    const dir = i ? -1 : 1;
    ctx.strokeStyle = isDusk ? '#294735' : '#426f4e';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(x, 578);
    ctx.quadraticCurveTo(x + dir * 10, 500, x + dir * 24, 425);
    ctx.stroke();
    for (let j = 0; j < 4; j++) {
      const sway = Math.sin(fs.wavePhase + j + i) * 3;
      ctx.fillStyle = j % 2 ? (isDusk ? '#3c6e47' : '#518558') : (isDusk ? '#528759' : '#7da86b');
      ctx.beginPath();
      ctx.ellipse(
        x + dir * (j % 2 ? 28 : -16) + sway,
        468 - j * 25,
        24,
        10,
        dir * (j % 2 ? -0.35 : 0.35),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // Soft grounded cast shadow behind actors
  ctx.fillStyle = 'rgba(38,56,45,0.2)';
  ctx.beginPath();
  ctx.ellipse(scene.width / 2, 608, scene.width * 0.36, 22, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawYamdootBackdrop(ctx: CanvasRenderingContext2D, scene: SceneDocument, fs: FrameState) {
  const grad = ctx.createLinearGradient(0, 0, 0, scene.height);
  grad.addColorStop(0, scene.backgroundTop);
  grad.addColorStop(1, scene.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, scene.width, scene.height);

  // Overhead office ceiling lamp cone
  const cone = ctx.createLinearGradient(360, 120, 360, 960);
  cone.addColorStop(0, 'rgba(255,214,122,0.34)');
  cone.addColorStop(1, 'rgba(255,214,122,0.0)');
  drawPolygon(ctx, [[305, 130], [415, 130], [680, 960], [40, 960]], '');
  ctx.fillStyle = cone;
  ctx.fill();

  // Lamp fixture
  ctx.strokeStyle = '#1b2029';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(360, 0);
  ctx.lineTo(360, 125);
  ctx.stroke();
  drawPolygon(ctx, [[310, 130], [410, 130], [380, 102], [340, 102]], '#263242', '#10151d', 2);

  // Tall archive filing cabinets behind kerani
  ctx.fillStyle = '#253140';
  ctx.fillRect(60, 410, 195, 530);
  ctx.strokeStyle = '#3c4e63';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.strokeRect(74, 430 + i * 124, 167, 108);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(140, 474 + i * 124, 34, 8);
  }

  // Tall moody office window
  ctx.fillStyle = '#1e3552';
  ctx.fillRect(465, 360, 190, 290);
  ctx.strokeStyle = '#3b4a5e';
  ctx.lineWidth = 8;
  ctx.strokeRect(465, 360, 190, 290);
  // Floating moon glow
  ctx.fillStyle = '#ffe9aa';
  ctx.beginPath();
  ctx.arc(585, 425, 26, 0, Math.PI * 2);
  ctx.fill();

  // Subtle retro CRT desk & floor
  ctx.fillStyle = '#201c28';
  ctx.fillRect(0, 955, scene.width, scene.height - 955);
  ctx.fillStyle = '#5c4132';
  ctx.fillRect(85, 795, 285, 168);
  ctx.fillStyle = '#8b644a';
  ctx.fillRect(72, 785, 312, 18);

  // Stacks of government paper files
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#e9d8b4' : '#f7ead0';
    ctx.fillRect(110 + (i % 2) * 3, 770 - i * 11, 76, 10);
  }
  // Blinking server status LED
  const blink = Math.sin(fs.steppedT * 5) > 0;
  ctx.fillStyle = blink ? '#e85d5d' : '#5e2323';
  ctx.beginPath();
  ctx.arc(325, 774, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawStudioBackdrop(ctx: CanvasRenderingContext2D, scene: SceneDocument, fs: FrameState) {
  const grad = ctx.createLinearGradient(0, 0, 0, scene.height);
  grad.addColorStop(0, scene.backgroundTop);
  grad.addColorStop(1, scene.backgroundBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, scene.width, scene.height);

  // Subtle drafting grid
  ctx.strokeStyle = 'rgba(121, 199, 189, 0.11)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= scene.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, scene.height);
    ctx.stroke();
  }
  for (let y = 0; y <= scene.height; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(scene.width, y);
    ctx.stroke();
  }

  // Deterministic code card accent behind actors
  ctx.fillStyle = 'rgba(12, 20, 25, 0.45)';
  ctx.strokeStyle = 'rgba(121, 199, 189, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.fillRect(scene.width - 390, 56, 330, 128);
  ctx.strokeRect(scene.width - 390, 56, 330, 128);
  ctx.fillStyle = '#79c7bd';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText(`renderFrame(scene, ${fs.steppedT.toFixed(2)})`, scene.width - 368, 88);
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`hash: 0x${fs.hash}`, scene.width - 368, 114);
  ctx.fillStyle = '#9bb2b8';
  ctx.fillText(`seed: ${scene.seed}  fps: ${scene.fps}  ${scene.style.visemeSet}`, scene.width - 368, 140);
  ctx.fillText(`pack: ${scene.style.pack}`, scene.width - 368, 162);

  // Stage horizon floor
  ctx.fillStyle = '#0f232b';
  ctx.fillRect(0, 590, scene.width, scene.height - 590);
  ctx.strokeStyle = '#1d9a9c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 590);
  ctx.lineTo(scene.width, 590);
  ctx.stroke();
}

function drawLimb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len1: number,
  ang1: number,
  len2: number,
  ang2: number,
  stroke: string,
  width: number,
  endColor?: string,
  endRadius = 8
) {
  const x1 = x + Math.sin(ang1) * len1;
  const y1 = y + Math.cos(ang1) * len1;
  const x2 = x1 + Math.sin(ang1 + ang2) * len2;
  const y2 = y1 + Math.cos(ang1 + ang2) * len2;

  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  if (endColor) {
    ctx.fillStyle = endColor;
    ctx.beginPath();
    ctx.arc(x2, y2, endRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  return { x1, y1, x2, y2 };
}

function drawHandPoseShape(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wy: number,
  foreAngle: number,
  poseName: string,
  variant: string,
  skin: string,
  line: string,
  sc: number
) {
  ctx.save();
  ctx.translate(wx, wy);
  // Align local +Y along forearm->hand direction (sin(a), cos(a)) using rotate
  ctx.rotate(-foreAngle);
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1.2, 2.2 * sc);
  ctx.fillStyle = skin;

  if (variant === 'mitten') {
    ctx.beginPath();
    ctx.ellipse(0, 9 * sc, 9 * sc, 11 * sc, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(7 * sc, 6 * sc, 4 * sc, 6.5 * sc, -0.5, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    return;
  }

  const capsule = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    ctx.strokeStyle = skin;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = line;
    ctx.lineWidth = Math.max(1, 1.3 * sc);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };

  const palm = (hw: number, hh: number) => {
    ctx.fillStyle = skin; ctx.strokeStyle = line; ctx.lineWidth = Math.max(1.2, 1.8 * sc);
    ctx.beginPath(); ctx.ellipse(0, hh * 0.6, hw, hh, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };

  if (poseName === 'open' || poseName === 'relaxed') {
    const spread = poseName === 'open' ? 4.2 : 3.4;
    const lift = poseName === 'open' ? 0 : 2;
    for (let i = 0; i < 4; i++) {
      const ox = (i - 1.5) * spread * sc * 0.9;
      const len = (i === 1 ? 12 : i === 0 || i === 2 ? 11 : 9) * sc - lift * sc;
      capsule(ox, 5 * sc, ox * 1.15, 5 * sc + len, 3.6 * sc);
    }
    palm(8.2 * sc, 7.2 * sc);
    capsule(5 * sc, 2 * sc, 13 * sc, 8 * sc, 4 * sc);
  } else if (poseName === 'point') {
    palm(8 * sc, 7 * sc);
    capsule(-4 * sc, 9 * sc, -4 * sc, 23 * sc, 4 * sc);
    capsule(6 * sc, 2 * sc, -1 * sc, 11 * sc, 3.8 * sc);
  } else if (poseName === 'thumbsUp') {
    palm(8 * sc, 7.5 * sc);
    capsule(4 * sc, -2 * sc, 4 * sc, -15 * sc, 5 * sc);
  } else if (poseName === 'peace') {
    palm(8 * sc, 7 * sc);
    capsule(-3 * sc, 7 * sc, -10 * sc, 21 * sc, 3.8 * sc);
    capsule(3 * sc, 7 * sc, 10 * sc, 21 * sc, 3.8 * sc);
    capsule(6 * sc, 2 * sc, -2 * sc, 10 * sc, 3.8 * sc);
  } else if (poseName === 'pinch') {
    palm(7.5 * sc, 6.5 * sc);
    capsule(-4 * sc, 7 * sc, -2 * sc, 15 * sc, 3.8 * sc);
    capsule(6 * sc, 3 * sc, -2 * sc, 15 * sc, 4 * sc);
  } else {
    // fist / grip
    palm(9 * sc, 8 * sc);
    for (let i = 0; i < 3; i++) {
      const kx = (-4 + i * 4) * sc;
      capsule(kx, 10 * sc, kx, 13 * sc, 3.2 * sc);
    }
  }
  ctx.restore();
}

function drawShoeShape(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  style: string,
  color: string,
  skin: string,
  line: string,
  sc: number
) {
  ctx.save();
  ctx.translate(ax - 2 * sc, ay);
  ctx.fillStyle = style === 'barefoot' ? skin : color;
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1.2, 2 * sc);
  ctx.beginPath();
  ctx.moveTo(-6 * sc, -7 * sc);
  ctx.lineTo(4 * sc, -7 * sc);
  ctx.lineTo(15 * sc, -2 * sc);
  ctx.quadraticCurveTo(17 * sc, 3 * sc, 13 * sc, 3 * sc);
  ctx.lineTo(-7 * sc, 3 * sc);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  if (style === 'sneaker') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-6 * sc, 0, 21 * sc, 3.2 * sc);
  } else if (style === 'boot') {
    ctx.fillStyle = color;
    ctx.fillRect(-6 * sc, -14 * sc, 11 * sc, 8 * sc);
    ctx.strokeRect(-6 * sc, -14 * sc, 11 * sc, 8 * sc);
  } else if (style === 'sandal') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * sc;
    ctx.beginPath(); ctx.moveTo(0, -6 * sc); ctx.lineTo(6 * sc, 0); ctx.stroke();
  }
  ctx.restore();
}

function drawRigCharacter(
  ctx: CanvasRenderingContext2D,
  char: CharacterNode,
  pose: CharacterFramePose,
  scene: SceneDocument,
  fs: FrameState,
  showRig: boolean,
  idx: number
) {
  const isNeon = scene.style.pack === 'neon';
  const isChalk = scene.style.pack === 'chalkboard';
  const isPapercut = scene.style.pack === 'papercut';
  const [bx, by] = boilOffset(scene.seed, fs.steppedT, scene.style.lineBoil, idx);

  const scale = char.height / 260;
  const lineCol = isNeon ? '#6ef7ff' : isChalk ? '#eef2e6' : char.colors.line;
  const lineW = isNeon ? 2.8 : isChalk ? 2.6 : 2.8;

  ctx.save();
  ctx.translate(pose.x + bx, pose.y + by);

  if (isPapercut) {
    ctx.shadowColor = 'rgba(0,0,0,0.34)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 5;
  }

  // Ground contact shadow
  ctx.fillStyle = 'rgba(18, 28, 24, 0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 42 * scale * (1 - Math.min(0.4, Math.abs(pose.bounceY) / 140)), 9 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Apply bounce and facing
  ctx.translate(0, pose.bounceY);
  ctx.scale(pose.facing, 1);

  if (char.preset === 'stickman') {
    const hipY = -98 * scale;
    const shoulderY = -172 * scale;
    const headY = -212 * scale;
    drawLimb(ctx, -10 * scale, hipY, 48 * scale, pose.leftHip, 48 * scale, pose.leftKnee, lineCol, 8 * scale, lineCol, 6 * scale);
    drawLimb(ctx, 10 * scale, hipY, 48 * scale, pose.rightHip, 48 * scale, pose.rightKnee, lineCol, 8 * scale, lineCol, 6 * scale);
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 9 * scale;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(Math.sin(pose.lean) * 74 * scale, shoulderY);
    ctx.stroke();
    drawLimb(ctx, -6 * scale, shoulderY, 36 * scale, pose.leftShoulder, 34 * scale, pose.leftElbow, lineCol, 7 * scale, lineCol, 5 * scale);
    drawLimb(ctx, 6 * scale, shoulderY, 36 * scale, pose.rightShoulder, 34 * scale, pose.rightElbow, lineCol, 7 * scale, lineCol, 5 * scale);
    ctx.fillStyle = '#fefefe';
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 5 * scale;
    ctx.beginPath();
    ctx.arc(Math.sin(pose.lean) * 74 * scale, headY + pose.headBob * 0.6, 30 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Humanoid Bangladeshi preset rig proportions
  const hipY = -96 * scale;
  const shoulderY = -174 * scale;
  const headCenterY = -218 * scale + pose.headBob * 0.5;
  const bodyShiftX = Math.sin(pose.lean) * 28 * scale;

  // Back/left arm
  const lArm = drawLimb(
    ctx,
    bodyShiftX - 24 * scale,
    shoulderY + 8 * scale,
    38 * scale,
    pose.leftShoulder,
    36 * scale,
    pose.leftElbow,
    isNeon ? '#10252a' : char.colors.shirt,
    18 * scale,
    char.colors.skin,
    char.parts ? 4 * scale : 9 * scale
  );
  if (char.parts) {
    const lx = bodyShiftX - 24 * scale, ly = shoulderY + 8 * scale;
    const fx = (lArm.x2 - lx) / 80, fy = (lArm.y2 - ly) / 80;
    drawHandPoseShape(ctx, lArm.x2, lArm.y2, Math.atan2(fx, fy), char.parts.handPoseL ?? 'relaxed', char.parts.handVariant ?? 'five', char.colors.skin, char.colors.line, scale * 0.85);
  }

  // Legs (left & right)
  const lLeg = drawLimb(
    ctx,
    -13 * scale,
    hipY,
    48 * scale,
    pose.leftHip,
    46 * scale,
    pose.leftKnee,
    isNeon ? '#14222b' : char.colors.pants,
    22 * scale,
    char.colors.shoe,
    11 * scale
  );
  const rLeg = drawLimb(
    ctx,
    13 * scale,
    hipY,
    48 * scale,
    pose.rightHip,
    46 * scale,
    pose.rightKnee,
    isNeon ? '#14222b' : char.colors.pants,
    22 * scale,
    char.colors.shoe,
    char.parts ? 3 * scale : 11 * scale
  );
  if (char.parts) {
    const fs = char.parts.footStyle ?? 'shoe';
    drawShoeShape(ctx, lLeg.x2, lLeg.y2, fs, char.colors.shoe, char.colors.skin, char.colors.line, scale);
    drawShoeShape(ctx, rLeg.x2, rLeg.y2, fs, char.colors.shoe, char.colors.skin, char.colors.line, scale);
  }

  // Torso outfit (sari, kurta, salwar, shirt)
  ctx.save();
  ctx.translate(bodyShiftX, hipY);
  ctx.rotate(pose.lean * 0.7);

  if (char.features.outfit === 'sari') {
    // Draped teal sari skirt + golden border (#ffd166)
    drawPolygon(
      ctx,
      [[-28 * scale, -78 * scale], [28 * scale, -78 * scale], [36 * scale, 68 * scale], [-38 * scale, 68 * scale]],
      isNeon ? '#092429' : char.colors.shirt,
      lineCol,
      lineW
    );
    // Golden woven sari border hem
    ctx.strokeStyle = char.colors.accent ?? '#ffd166';
    ctx.lineWidth = 7 * scale;
    ctx.beginPath();
    ctx.moveTo(-36 * scale, 62 * scale);
    ctx.lineTo(34 * scale, 62 * scale);
    ctx.stroke();
    // Diagonal pallu sash
    drawPolygon(
      ctx,
      [[-28 * scale, -78 * scale], [-8 * scale, -78 * scale], [30 * scale, 18 * scale], [6 * scale, 22 * scale]],
      isNeon ? '#12464a' : '#106566',
      char.colors.accent ?? '#ffd166',
      2.5 * scale
    );
  } else if (char.features.outfit === 'kurta' || char.features.outfit === 'salwar') {
    drawPolygon(
      ctx,
      [[-28 * scale, -78 * scale], [28 * scale, -78 * scale], [34 * scale, 32 * scale], [-34 * scale, 32 * scale]],
      isNeon ? '#14252a' : char.colors.shirt,
      lineCol,
      lineW
    );
    if (char.features.outfit === 'kurta') {
      // Panjabi placket & buttons
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.moveTo(0, -76 * scale);
      ctx.lineTo(0, -34 * scale);
      ctx.stroke();
      for (let b = 0; b < 3; b++) {
        ctx.fillStyle = lineCol;
        ctx.beginPath();
        ctx.arc(0, (-65 + b * 12) * scale, 2.3 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (char.colors.accent) {
      // Salwar hem embroidery
      ctx.strokeStyle = char.colors.accent;
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.moveTo(-32 * scale, 25 * scale);
      ctx.lineTo(32 * scale, 25 * scale);
      ctx.stroke();
    }
  } else {
    // Shirt (Rafi)
    drawPolygon(
      ctx,
      [[-27 * scale, -78 * scale], [27 * scale, -78 * scale], [25 * scale, 4 * scale], [-25 * scale, 4 * scale]],
      isNeon ? '#261d0f' : char.colors.shirt,
      lineCol,
      lineW
    );
    // Collar detail
    drawPolygon(
      ctx,
      [[-10 * scale, -78 * scale], [0, -64 * scale], [10 * scale, -78 * scale]],
      '#fff4d6',
      lineCol,
      1.6 * scale
    );
  }
  ctx.restore();

  // Front/right arm
  const rArm = drawLimb(
    ctx,
    bodyShiftX + 24 * scale,
    shoulderY + 8 * scale,
    38 * scale,
    pose.rightShoulder,
    36 * scale,
    pose.rightElbow,
    isNeon ? '#10252a' : char.colors.shirt,
    18 * scale,
    char.colors.skin,
    char.parts ? 4 * scale : 9.5 * scale
  );
  if (char.parts) {
    const rx = bodyShiftX + 24 * scale, ry = shoulderY + 8 * scale;
    const fx = (rArm.x2 - rx) / 80, fy = (rArm.y2 - ry) / 80;
    drawHandPoseShape(ctx, rArm.x2, rArm.y2, Math.atan2(fx, fy), char.parts.handPoseR ?? 'relaxed', char.parts.handVariant ?? 'five', char.colors.skin, char.colors.line, scale * 0.85);
  }

  // Neck
  ctx.fillStyle = char.colors.skin;
  ctx.fillRect(bodyShiftX - 8 * scale, shoulderY - 12 * scale, 16 * scale, 18 * scale);

  // Head group
  const hYaw = char.parts?.headYaw ?? 0;
  const hFore = hYaw !== 0 ? Math.max(0.35, Math.cos(hYaw * Math.PI * 0.45)) : 1;
  const hShift = hYaw !== 0 ? Math.sin(hYaw * Math.PI * 0.5) * 11 * scale : 0;
  ctx.save();
  ctx.translate(bodyShiftX + hShift, headCenterY);
  ctx.rotate(pose.headTilt);
  if (hYaw !== 0) ctx.scale(hFore, 1);

  // Nusrat spring-animated ponytail behind head
  if (char.features.hairStyle === 'ponytail') {
    ctx.save();
    ctx.translate(-28 * scale, -8 * scale);
    ctx.rotate(pose.ponytailSwing - 0.3);
    ctx.fillStyle = char.colors.hair;
    ctx.beginPath();
    ctx.ellipse(-10 * scale, 22 * scale, 14 * scale, 26 * scale, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = lineW * 0.7;
    ctx.stroke();
    ctx.restore();
  }

  // Head oval
  ctx.fillStyle = isNeon ? '#122026' : char.colors.skin;
  ctx.strokeStyle = lineCol;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.ellipse(0, 0, 34 * scale, 36 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair styling per preset
  ctx.fillStyle = isNeon ? '#263940' : char.colors.hair;
  if (char.features.hairStyle === 'tuft') {
    ctx.beginPath();
    ctx.arc(0, -10 * scale, 35 * scale, Math.PI * 0.96, Math.PI * 2.04);
    ctx.quadraticCurveTo(18 * scale, -56 * scale, 2 * scale, -44 * scale);
    ctx.quadraticCurveTo(-18 * scale, -60 * scale, -28 * scale, -34 * scale);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, -8 * scale, 35 * scale, Math.PI * 0.98, Math.PI * 2.05);
    ctx.quadraticCurveTo(8 * scale, -18 * scale, -34 * scale, -8 * scale);
    ctx.closePath();
    ctx.fill();
  }

  // Eyes + deterministic blink + gaze
  const eyeY = -4 * scale;
  const eyeOffsets = [-11 * scale, 13 * scale];
  const blinkScaleY = Math.max(0.12, 1 - pose.blink);
  for (const ex of eyeOffsets) {
    ctx.save();
    ctx.translate(ex, eyeY);
    ctx.scale(1, blinkScaleY);
    ctx.fillStyle = '#fffef9';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.2 * scale, 6.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f1916';
    ctx.beginPath();
    ctx.arc(pose.gazeX * 2.6 * scale, pose.gazeY * 1.6 * scale, 3.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Eyebrows driven by emotion AU
  const browLift = pose.emotion === 'surprised' || pose.emotion === 'excited' ? -6 : pose.emotion === 'sad' ? -1 : 0;
  const browAngle = pose.emotion === 'angry' ? 0.35 : pose.emotion === 'sad' ? -0.32 : pose.emotion === 'curious' ? 0.14 : 0;
  ctx.strokeStyle = char.features.hairStyle === 'side' && char.colors.mustache ? char.colors.mustache : '#261e1a';
  ctx.lineWidth = 3.2 * scale;
  ctx.lineCap = 'round';
  ctx.save();
  ctx.translate(-11 * scale, (-14 + browLift) * scale);
  ctx.rotate(browAngle);
  ctx.beginPath();
  ctx.moveTo(-7 * scale, 0);
  ctx.lineTo(7 * scale, 0);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.translate(13 * scale, (-14 + browLift) * scale);
  ctx.rotate(-browAngle);
  ctx.beginPath();
  ctx.moveTo(-7 * scale, 0);
  ctx.lineTo(7 * scale, 0);
  ctx.stroke();
  ctx.restore();

  // Glasses for Haripada Babu
  if (char.features.glasses) {
    ctx.strokeStyle = '#332c28';
    ctx.lineWidth = 2.4 * scale;
    ctx.beginPath();
    ctx.arc(-11 * scale, eyeY, 10.5 * scale, 0, Math.PI * 2);
    ctx.moveTo(-0.5 * scale, eyeY);
    ctx.lineTo(2.5 * scale, eyeY);
    ctx.moveTo(23.5 * scale, eyeY);
    ctx.arc(13 * scale, eyeY, 10.5 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Neat silver mustache for Haripada Babu
  if (char.features.mustache) {
    ctx.fillStyle = char.colors.mustache ?? '#77776d';
    ctx.beginPath();
    ctx.ellipse(-4 * scale, 10 * scale, 9 * scale, 3.8 * scale, -0.18, 0, Math.PI * 2);
    ctx.ellipse(8 * scale, 10 * scale, 9 * scale, 3.8 * scale, 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lip-Synced Mouth (vis9 / vis15 geometry matching packages/assets/src/mouths.ts)
  const m = pose.mouth;
  const mouthY = (char.features.mustache ? 18 : 16) * scale;
  const mouthW = (11 + 13 * m.widthMul) * scale;
  const mouthH = (2 + 17 * m.openH) * scale;

  if (m.closed && m.openH < 0.08) {
    ctx.strokeStyle = isNeon ? '#6ef7ff' : '#3a221d';
    ctx.lineWidth = 2.8 * scale;
    ctx.beginPath();
    const smile = pose.emotion === 'happy' || pose.emotion === 'excited' || pose.emotion === 'proud' ? 5 : pose.emotion === 'sad' ? -4 : 1;
    ctx.moveTo(-mouthW * 0.65, mouthY);
    ctx.quadraticCurveTo(2 * scale, mouthY + smile * scale, mouthW * 0.72, mouthY - 1 * scale);
    ctx.stroke();
  } else {
    ctx.save();
    ctx.translate(2 * scale, mouthY);
    ctx.beginPath();
    if (m.round > 0.6) {
      ctx.ellipse(0, 0, mouthW * 0.48, mouthH * 0.72, 0, 0, Math.PI * 2);
    } else {
      ctx.ellipse(0, 0, mouthW * 0.72, mouthH * 0.66, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = '#4f1b1d';
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Teeth band
    if (m.teeth > 0.2) {
      ctx.fillStyle = '#fbfaf5';
      ctx.fillRect(-mouthW, -mouthH * 0.75, mouthW * 2, mouthH * (0.28 + m.teeth * 0.22));
    }
    // Tongue
    if (m.tongue > 0.2) {
      ctx.fillStyle = '#d96b6b';
      ctx.beginPath();
      ctx.ellipse(0, mouthH * 0.55, mouthW * 0.45, mouthH * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = isNeon ? '#6ef7ff' : '#331d19';
    ctx.lineWidth = 2 * scale;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // end head

  // Rig Skeleton Overlay (for debugging FK/IK joints & autorig visual)
  if (showRig) {
    ctx.save();
    ctx.strokeStyle = '#ffd166';
    ctx.fillStyle = '#121a1e';
    ctx.lineWidth = 2;
    const pts: Array<[number, number]> = [
      [0, hipY],
      [bodyShiftX, shoulderY],
      [bodyShiftX, headCenterY],
      [rArm.x1, rArm.y1],
      [rArm.x2, rArm.y2],
      [lLeg.x1, lLeg.y1],
      [lLeg.x2, lLeg.y2],
      [rLeg.x1, rLeg.y1],
      [rLeg.x2, rLeg.y2],
    ];
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(bodyShiftX, shoulderY);
    ctx.lineTo(bodyShiftX, headCenterY);
    ctx.stroke();
    for (const [jx, jy] of pts) {
      ctx.beginPath();
      ctx.arc(jx, jy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore(); // end character

  if (showRig) {
    ctx.save();
    ctx.fillStyle = 'rgba(12, 18, 21, 0.85)';
    ctx.strokeStyle = '#f29c4b';
    ctx.lineWidth = 1;
    const tag = `${char.id} · ${pose.activeAction} · ${pose.mouth.viseme}`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    const tw = ctx.measureText(tag).width + 12;
    ctx.fillRect(pose.x - tw / 2, pose.y + 16, tw, 20);
    ctx.strokeRect(pose.x - tw / 2, pose.y + 16, tw, 20);
    ctx.fillStyle = '#ffd166';
    ctx.textAlign = 'center';
    ctx.fillText(tag, pose.x, pose.y + 30);
    ctx.restore();
  }
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  scene: SceneDocument,
  fs: FrameState,
  options: RenderOptions = {}
): void {
  const { width, height } = scene;
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Camera transform
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(fs.camera.zoom, fs.camera.zoom);
  ctx.rotate((fs.camera.rot * Math.PI) / 180);
  ctx.translate(-fs.camera.x, -fs.camera.y);

  // Backdrop plane
  if (scene.backdropKind === 'yamdoot-office') {
    drawYamdootBackdrop(ctx, scene, fs);
  } else if (scene.backdropKind === 'studio-grid') {
    drawStudioBackdrop(ctx, scene, fs);
  } else if (scene.backdropKind === 'tea-stall-dusk') {
    drawDhakaBackdrop(ctx, scene, fs, true);
  } else {
    drawDhakaBackdrop(ctx, scene, fs, false);
  }

  // Title typography on backdrop plane (matches bangladesh.ts)
  const titleColor =
    scene.backdropKind === 'yamdoot-office' || scene.backdropKind === 'studio-grid' || scene.backdropKind === 'tea-stall-dusk'
      ? '#f7f1e3'
      : '#123f4a';
  const subColor =
    scene.backdropKind === 'yamdoot-office' || scene.backdropKind === 'studio-grid' || scene.backdropKind === 'tea-stall-dusk'
      ? '#b8cfd1'
      : '#315e61';

  ctx.save();
  ctx.fillStyle = titleColor;
  ctx.font = scene.aspect === '9:16' ? '700 44px "Noto Sans Bengali", sans-serif' : '700 54px "Noto Sans Bengali", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(scene.title, scene.aspect === '9:16' ? 54 : 64, scene.aspect === '9:16' ? 110 : 94);
  ctx.fillStyle = subColor;
  ctx.font = scene.aspect === '9:16' ? '500 22px "Noto Sans Bengali", sans-serif' : '500 23px "Noto Sans Bengali", sans-serif';
  ctx.fillText(scene.subtitle, scene.aspect === '9:16' ? 56 : 66, scene.aspect === '9:16' ? 152 : 134);
  ctx.fillStyle = '#f29c4b';
  ctx.fillRect(scene.aspect === '9:16' ? 56 : 64, scene.aspect === '9:16' ? 170 : 152, 118, 6);
  ctx.restore();

  // Characters sorted left-to-right / slight z order
  scene.characters.forEach((char, idx) => {
    if (!char.visible) return;
    const pose = fs.characters[char.id];
    if (!pose) return;
    drawRigCharacter(ctx, char, pose, scene, fs, !!options.showRig, idx);
  });

  // Subtle floating dust / morning particles (deterministic PRNG)
  ctx.fillStyle = scene.backdropKind === 'tea-stall-dusk' ? 'rgba(255,214,120,0.45)' : 'rgba(255,255,255,0.32)';
  for (let i = 0; i < 16; i++) {
    const px = ((hashFloat(scene.seed, i, 10) * width + fs.steppedT * (10 + (i % 5) * 3)) % width);
    const py = hashFloat(scene.seed, i, 20) * (height - 160) + Math.sin(fs.steppedT * 1.4 + i) * 14;
    ctx.beginPath();
    ctx.arc(px, py, 1.5 + (i % 3) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore(); // end camera transform

  // Post-FX Grade Overlay per style pack
  if (scene.style.pack === 'chalkboard') {
    ctx.fillStyle = 'rgba(22, 42, 33, 0.42)';
    ctx.fillRect(0, 0, width, height);
  } else if (scene.style.pack === 'rubberhose') {
    ctx.fillStyle = 'rgba(72, 46, 20, 0.22)';
    ctx.fillRect(0, 0, width, height);
    const vig = ctx.createRadialGradient(width / 2, height / 2, width * 0.25, width / 2, height / 2, width * 0.65);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.48)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  } else if (scene.style.pack === 'neon') {
    ctx.fillStyle = 'rgba(5, 10, 18, 0.35)';
    ctx.fillRect(0, 0, width, height);
  }

  // Deterministic film grain speckles
  if (scene.style.grain > 0.005) {
    const count = Math.floor(scene.style.grain * 900);
    const tick = Math.floor(fs.steppedT * scene.fps);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < count; i++) {
      const gx = hashFloat(scene.seed + tick, i, 77) * width;
      const gy = hashFloat(scene.seed + tick, i, 99) * height;
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  // Burned-in caption scrim & subtitle (matches bangladesh.ts caption-scrim #173b3b)
  if (scene.style.captions) {
    const scrimH = scene.aspect === '9:16' ? 140 : 96;
    ctx.fillStyle = '#173b3b';
    ctx.fillRect(0, height - scrimH, width, scrimH);
    ctx.strokeStyle = 'rgba(121, 199, 189, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, height - scrimH);
    ctx.lineTo(width, height - scrimH);
    ctx.stroke();

    if (fs.activeDialogue) {
      const speaker = scene.characters.find((c) => c.id === fs.activeDialogue!.characterId);
      const speakerLabel = speaker ? `${speaker.name}: ` : '';
      ctx.textAlign = 'center';
      ctx.font = scene.aspect === '9:16' ? '600 28px "Noto Sans Bengali", sans-serif' : '600 28px "Noto Sans Bengali", sans-serif';
      ctx.fillStyle = '#ffd166';
      ctx.fillText(speakerLabel, width / 2, height - scrimH + (scene.aspect === '9:16' ? 48 : 34));
      ctx.fillStyle = '#f8f5ec';
      ctx.font = scene.aspect === '9:16' ? '600 32px "Noto Sans Bengali", sans-serif' : '600 30px "Noto Sans Bengali", sans-serif';
      ctx.fillText(fs.activeDialogue.text, width / 2, height - scrimH + (scene.aspect === '9:16' ? 96 : 72));
    } else {
      ctx.textAlign = 'center';
      ctx.font = '500 15px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(195, 224, 220, 0.6)';
      ctx.fillText(
        `ANIMATIC v3.0 · ${scene.name} · t=${fs.t.toFixed(2)}s · frame #${fs.frame} · seed=${scene.seed}`,
        width / 2,
        height - scrimH / 2 + 5
      );
    }
  }

  // Safe Area Guides
  if (options.showSafeAreas) {
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 156, 75, 0.65)';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeRect(width * 0.05, height * 0.05, width * 0.9, height * 0.9);
    ctx.strokeStyle = 'rgba(121, 199, 189, 0.5)';
    ctx.strokeRect(width * 0.1, height * 0.1, width * 0.8, height * 0.8);
    ctx.restore();
  }

  // Tiny corner HUD badge inside canvas if toggled
  if (options.showHud) {
    ctx.fillStyle = 'rgba(12, 18, 21, 0.78)';
    ctx.fillRect(16, 16, 212, 54);
    ctx.strokeStyle = 'rgba(121, 199, 189, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(16, 16, 212, 54);
    ctx.fillStyle = '#79c7bd';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`HASH  0x${fs.hash}`, 26, 36);
    ctx.fillStyle = '#e6eff0';
    ctx.fillText(`SHOT  ${fs.camera.shotLabel}  z=${fs.camera.zoom.toFixed(2)}`, 26, 56);
  }

  ctx.restore();
}

/** Generate a real downloadable 6-frame PNG Contact Sheet grid. */
export function generateContactSheetDataUrl(scene: SceneDocument, cols = 3, rows = 2): string {
  const cellW = 420;
  const cellH = Math.round(cellW * (scene.height / scene.width));
  const sheet = document.createElement('canvas');
  sheet.width = cols * cellW + (cols + 1) * 16;
  sheet.height = rows * (cellH + 28) + 64;
  const sctx = sheet.getContext('2d')!;
  sctx.fillStyle = '#0c1215';
  sctx.fillRect(0, 0, sheet.width, sheet.height);

  sctx.fillStyle = '#f29c4b';
  sctx.font = '700 18px "JetBrains Mono", monospace';
  sctx.fillText(`ANIMATIC CONTACT SHEET · ${scene.name} · seed=${scene.seed} · ${scene.style.pack}`, 16, 34);

  const off = document.createElement('canvas');
  off.width = scene.width;
  off.height = scene.height;
  const octx = off.getContext('2d')!;

  const total = cols * rows;
  for (let i = 0; i < total; i++) {
    const t = (scene.duration * (i + 0.5)) / total;
    const fs = evaluateFrame(scene, t);
    renderFrame(octx, scene, fs, { showHud: false });

    const cx = 16 + (i % cols) * (cellW + 16);
    const cy = 50 + Math.floor(i / cols) * (cellH + 28);
    sctx.drawImage(off, cx, cy, cellW, cellH);
    sctx.strokeStyle = '#223238';
    sctx.lineWidth = 2;
    sctx.strokeRect(cx, cy, cellW, cellH);
    sctx.fillStyle = '#9bb2b8';
    sctx.font = '500 12px "JetBrains Mono", monospace';
    sctx.fillText(`t=${t.toFixed(2)}s  f#${fs.frame}  0x${fs.hash.slice(0, 10)}`, cx, cy + cellH + 17);
  }

  return sheet.toDataURL('image/png');
}
