import { scalarTrack, smoothstep, type Track } from "@animatic/core";

export interface DepthMoveOptions {
  fromX?: number;
  fromDepth?: number;
  toX: number;
  toDepth: number;
  groundY?: number;
  yOffset?: number;
  at?: number;
  duration?: number;
  fps?: number;
  withWalkCycle?: boolean;
  strideHeight?: number;
}

/**
 * 2.5D Depth Locomotion — moves a character along a Z-depth path (walk toward or away from camera,
 * cross-stage diagonals). Writes `<id>.x`, `<id>.y`, `<id>.depth` tracks plus a deterministic no-slide
 * leg & arm walk cycle `<id>.thigh_*.rot`, `shin_*.rot`, `foot_*.rot`, `upperArm_*.rot` tracks.
 *
 * Because `renderFrame` projects depth with pinhole perspective around camera focal center, a character
 * walking to larger positive depth automatically moves up toward the horizon and scales down,
 * while negative depth brings them forward and larger!
 */
export function moveDepthTracks(nodeId: string, opts: DepthMoveOptions): Track[] {
  const at = opts.at ?? 0;
  const duration = Math.max(0.2, opts.duration ?? 3);
  const fps = opts.fps ?? 30;
  const fromX = opts.fromX ?? opts.toX;
  const fromDepth = opts.fromDepth ?? 0;
  const groundY = opts.groundY ?? 590;
  const stride = opts.strideHeight ?? 1;

  const n = Math.max(2, Math.round(duration * fps));
  const keysX: Array<{ t: number; v: number }> = [];
  const keysY: Array<{ t: number; v: number }> = [];
  const keysD: Array<{ t: number; v: number }> = [];
  const tL: Array<{ t: number; v: number }> = [], tR: Array<{ t: number; v: number }> = [];
  const sL: Array<{ t: number; v: number }> = [], sR: Array<{ t: number; v: number }> = [];
  const fL: Array<{ t: number; v: number }> = [], fR: Array<{ t: number; v: number }> = [];
  const aL: Array<{ t: number; v: number }> = [], aR: Array<{ t: number; v: number }> = [];

  // Total screen-space travel approximated by weighted world displacement (drives stride frequency)
  const totalTravel = Math.max(1, Math.abs(opts.toX - fromX) + Math.abs(opts.toDepth - fromDepth) * 0.65);
  const cycles = Math.max(1, Math.round(totalTravel / 105));

  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const lt = u * duration;
    // Smooth acceleration/deceleration envelope on X/depth so feet ease in/out
    const uPos = smoothstep(0, duration, lt);
    const t = at + lt;
    const x = fromX + (opts.toX - fromX) * uPos;
    const d = fromDepth + (opts.toDepth - fromDepth) * uPos;
    const ph = u * cycles * Math.PI * 2;
    const env = Math.sin(Math.PI * u); // fade walk cycle cleanly at start/end
    const legSwing = 0.52 * env * stride;
    const kneeBend = 0.62 * env * stride;

    keysX.push({ t, v: x });
    keysD.push({ t, v: d });
    keysY.push({ t, v: groundY + (opts.yOffset ?? 0) * u - Math.abs(Math.cos(ph)) * 5 * env });

    tL.push({ t, v: Math.sin(ph) * legSwing });
    tR.push({ t, v: -Math.sin(ph) * legSwing });
    sL.push({ t, v: Math.max(0, -Math.cos(ph)) * kneeBend });
    sR.push({ t, v: Math.max(0, Math.cos(ph)) * kneeBend });
    fL.push({ t, v: -Math.sin(ph) * legSwing * 0.35 });
    fR.push({ t, v: Math.sin(ph) * legSwing * 0.35 });
    aL.push({ t, v: -Math.sin(ph) * legSwing * 0.8 });
    aR.push({ t, v: Math.sin(ph) * legSwing * 0.8 });
  }

  const tracks: Track[] = [
    scalarTrack(`${nodeId}.x`, keysX) as unknown as Track,
    scalarTrack(`${nodeId}.y`, keysY) as unknown as Track,
    scalarTrack(`${nodeId}.depth`, keysD) as unknown as Track,
  ];
  if (opts.withWalkCycle !== false) {
    tracks.push(
      scalarTrack(`${nodeId}.thigh_L.rot`, tL) as unknown as Track,
      scalarTrack(`${nodeId}.thigh_R.rot`, tR) as unknown as Track,
      scalarTrack(`${nodeId}.shin_L.rot`, sL) as unknown as Track,
      scalarTrack(`${nodeId}.shin_R.rot`, sR) as unknown as Track,
      scalarTrack(`${nodeId}.foot_L.rot`, fL) as unknown as Track,
      scalarTrack(`${nodeId}.foot_R.rot`, fR) as unknown as Track,
      scalarTrack(`${nodeId}.upperArm_L.rot`, aL) as unknown as Track,
      scalarTrack(`${nodeId}.upperArm_R.rot`, aR) as unknown as Track,
    );
  }
  return tracks;
}

export interface LayeredDriftOptions {
  layers: Array<{ id: string; factor?: number }>;
  dx?: number;
  dy?: number;
  duration?: number;
  at?: number;
  fps?: number;
}

/** Camera-independent ambient parallax drift on background groups (deterministic sine float). */
export function parallaxDriftTracks(opts: LayeredDriftOptions): Track[] {
  const duration = opts.duration ?? 6;
  const at = opts.at ?? 0;
  const fps = opts.fps ?? 30;
  const n = Math.max(2, Math.round(duration * fps));
  const out: Track[] = [];
  opts.layers.forEach((layer, li) => {
    const factor = layer.factor ?? 1;
    const xs: Array<{ t: number; v: number }> = [];
    const ys: Array<{ t: number; v: number }> = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const t = at + u * duration;
      xs.push({ t, v: Math.sin(u * Math.PI * 2 + li * 0.7) * (opts.dx ?? 18) * factor });
      ys.push({ t, v: Math.cos(u * Math.PI * 2 + li) * (opts.dy ?? 4) * factor });
    }
    out.push(scalarTrack(`${layer.id}.x`, xs) as unknown as Track);
    out.push(scalarTrack(`${layer.id}.y`, ys) as unknown as Track);
  });
  return out;
}
