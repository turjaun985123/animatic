import { scalarTrack, smoothstep, type SceneDocument, type SceneNode, type Track } from "@animatic/core";

export interface SceneAnglePreset {
  id: string;
  label: string;
  description: string;
  /** Camera parameters applied relative to scene center */
  cam: {
    yaw: number;
    pitch: number;
    rotDeg: number;
    zoomScale: number;
    /** Offset of camera target relative to canvas center (world px) */
    dy: number;
    dx?: number;
  };
  focal: number;
  /** Optional default head yaw for cast (-1 left profile .. 0 front .. +1 right profile) */
  headYawHint?: number;
}

/** 12 curated scene / camera angle presets for 2.5D staging. */
export const SCENE_ANGLE_PRESETS: SceneAnglePreset[] = [
  { id: "eye-level", label: "Eye-Level Wide", description: "Classic straight-on 2D framing with zero perspective tilt.", cam: { yaw: 0, pitch: 0, rotDeg: 0, zoomScale: 1, dy: 0 }, focal: 1100, headYawHint: 0 },
  { id: "three-quarter-left", label: "3/4 Angle Left", description: "Camera swings slightly left; background depth planes slide & foreshorten.", cam: { yaw: -0.38, pitch: 0, rotDeg: 0, zoomScale: 1.08, dy: 0 }, focal: 1150, headYawHint: -0.42 },
  { id: "three-quarter-right", label: "3/4 Angle Right", description: "Camera swings right for a diagonal multiplane composition.", cam: { yaw: 0.38, pitch: 0, rotDeg: 0, zoomScale: 1.08, dy: 0 }, focal: 1150, headYawHint: 0.42 },
  { id: "side-profile", label: "Side Profile", description: "Lateral side-scrolling view with strong layer parallax separation.", cam: { yaw: -0.66, pitch: 0, rotDeg: 0, zoomScale: 1.12, dy: -4 }, focal: 1250, headYawHint: -0.85 },
  { id: "low-angle", label: "Heroic Low Angle", description: "Worm's-eye upward view (pitch -0.14) making characters tower over the horizon.", cam: { yaw: 0, pitch: -0.14, rotDeg: 0, zoomScale: 1.14, dy: -18 }, focal: 1000 },
  { id: "high-angle", label: "High Angle Look-Down", description: "Elevated look-down camera (pitch +0.16) separating characters along the floor.", cam: { yaw: 0.1, pitch: 0.16, rotDeg: 0, zoomScale: 1.02, dy: 26 }, focal: 1050 },
  { id: "birds-eye", label: "Bird's-Eye Overhead", description: "Steep overhead angle (pitch +0.36) compressing ground planes vertically.", cam: { yaw: 0, pitch: 0.36, rotDeg: 0, zoomScale: 0.96, dy: 58 }, focal: 980 },
  { id: "worms-eye", label: "Dramatic Worm's-Eye", description: "Extreme low camera (pitch -0.28) + slight roll for towering drama.", cam: { yaw: 0.08, pitch: -0.28, rotDeg: -4, zoomScale: 1.2, dy: -28 }, focal: 900 },
  { id: "dutch-tilt", label: "Dutch Angle Tilt", description: "12° Dutch roll (rot -0.21 rad) for tension, chaos or comedy.", cam: { yaw: 0.1, pitch: 0.03, rotDeg: -12, zoomScale: 1.26, dy: 0 }, focal: 1100 },
  { id: "over-the-shoulder", label: "Over-the-Shoulder", description: "Tighter lateral framing for dialogue over-the-shoulder staging.", cam: { yaw: -0.28, pitch: 0, rotDeg: 0, zoomScale: 1.55, dy: 8, dx: -55 }, focal: 950, headYawHint: -0.35 },
  { id: "diagonal-raking", label: "Diagonal Raking Angle", description: "Diagonal staging yaw (yaw +0.52) combining depth spacing & slight roll.", cam: { yaw: 0.52, pitch: 0.06, rotDeg: -5, zoomScale: 1.12, dy: 6 }, focal: 1180, headYawHint: 0.45 },
  { id: "intimate-closeup", label: "Intimate Close-Up", description: "Shallow-depth tight close-up (zoom 2.05×) centered on facial acting & lip-sync.", cam: { yaw: 0.16, pitch: 0, rotDeg: 0, zoomScale: 2.05, dy: 12 }, focal: 900, headYawHint: 0.2 },
];

export function getSceneAnglePreset(id: string): SceneAnglePreset | undefined {
  return SCENE_ANGLE_PRESETS.find((p) => p.id === id);
}

function findCameraId(nodes: SceneNode[]): string | null {
  for (const n of nodes) {
    if (n.type === "camera") return n.id;
    if (n.type === "group") { const f = findCameraId(n.children); if (f) return f; }
  }
  return null;
}

export interface ApplyAngleOptions {
  /** Override zoom scale */
  zoom?: number;
  /** Override camera yaw (radians) */
  yaw?: number;
  /** Override camera pitch (radians) */
  pitch?: number;
  focal?: number;
  /** Also turn characters' heads toward headYawHint (writes <char>.headYaw scalar track). */
  turnHeads?: boolean;
}

/**
 * Pure application of a scene angle preset to a SceneDocument (returns a deep-cloned new scene).
 * Enables depth25d projection and sets camera node yaw/pitch/rot/zoom/transform.
 */
export function applySceneAngle(scene: SceneDocument, angleId: string, opts: ApplyAngleOptions = {}): SceneDocument {
  const p = getSceneAnglePreset(angleId);
  if (!p) throw new Error(`Unknown scene angle "${angleId}". Presets: ${SCENE_ANGLE_PRESETS.map((a) => a.id).join(", ")}`);
  const next = JSON.parse(JSON.stringify(scene)) as SceneDocument;
  const w = next.settings.width, h = next.settings.height;
  next.style = { ...(next.style as Record<string, unknown>), depth25d: true, projection: "perspective25d", focalLength: opts.focal ?? p.focal, sceneAngle: p.id };

  const camId = findCameraId(next.nodes);
  const cam = camId ? findNodeRef(next.nodes, camId) : null;
  const baseTx = cam && cam.type === "camera" ? cam.transform?.x ?? w / 2 : w / 2;
  const baseTy = cam && cam.type === "camera" ? cam.transform?.y ?? h / 2 : h / 2;
  void baseTx; void baseTy;
  const camNodeObj = {
    id: camId ?? "camera",
    type: "camera" as const,
    zoom: p.cam.zoomScale * (opts.zoom ?? 1),
    yaw: opts.yaw ?? p.cam.yaw,
    pitch: opts.pitch ?? p.cam.pitch,
    transform: {
      x: w / 2 + (p.cam.dx ?? 0),
      y: h / 2 + p.cam.dy,
      rot: (p.cam.rotDeg * Math.PI) / 180,
    },
  };
  if (camId) {
    const target = findNodeRef(next.nodes, camId);
    if (target && target.type === "camera") {
      target.zoom = camNodeObj.zoom;
      target.yaw = camNodeObj.yaw;
      target.pitch = camNodeObj.pitch;
      target.transform = { ...target.transform, ...camNodeObj.transform };
      // Remove static overrides when corresponding tracks exist so tracks govern cleanly
      next.tracks = next.tracks.filter((t) => !((t.target === `${camId}.yaw` || t.target === `${camId}.pitch`) && target !== null));
    }
  } else {
    next.nodes.push(camNodeObj as unknown as SceneNode);
  }

  if (opts.turnHeads !== false && p.headYawHint !== undefined) {
    const chars: string[] = [];
    const walkChars = (ns: SceneNode[]) => { for (const n of ns) { if (n.type === "character") chars.push(n.id); else if (n.type === "group") walkChars(n.children); } };
    walkChars(next.nodes);
    next.tracks = next.tracks.filter((t) => !t.target.endsWith(".headYaw"));
    for (const cid of chars) {
      next.tracks.push(scalarTrack(`${cid}.headYaw`, [{ t: 0, v: p.headYawHint! }]) as unknown as Track);
    }
  }
  return next;
}

function findNodeRef(nodes: SceneNode[], id: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.type === "group") { const f = findNodeRef(n.children, id); if (f) return f; }
  }
  return undefined;
}

/**
 * Animated camera move from current framing into a named angle preset, writing
 * camera x, y, zoom, rot, yaw and pitch tracks with smoothstep easing.
 */
export function animateSceneAngleTracks(scene: SceneDocument, angleId: string, opts: { at?: number; duration?: number; cameraId?: string } = {}): { duration: number; tracks: Track[] } {
  const p = getSceneAnglePreset(angleId);
  if (!p) throw new Error(`Unknown scene angle "${angleId}"`);
  const w = scene.settings.width, h = scene.settings.height;
  const cameraId = opts.cameraId ?? findCameraId(scene.nodes) ?? "camera";
  const camNode = findNodeRef(scene.nodes, cameraId);
  const fx = camNode?.transform?.x ?? w / 2, fy = camNode?.transform?.y ?? h / 2;
  const frot = camNode?.transform?.rot ?? 0, fzoom = camNode && camNode.type === "camera" ? camNode.zoom : 1;
  const fyaw = camNode && camNode.type === "camera" ? camNode.yaw ?? 0 : 0;
  const fpitch = camNode && camNode.type === "camera" ? camNode.pitch ?? 0 : 0;
  const duration = opts.duration ?? 1.2;
  const at = opts.at ?? 0;
  const fps = scene.settings.fps ?? 30;
  const n = Math.max(2, Math.round(duration * fps));
  const samples: Array<{ t: number; x: number; y: number; zoom: number; rot: number; yaw: number; pitch: number }> = [];
  for (let i = 0; i <= n; i++) {
    const lt = (i / n) * duration;
    const u = smoothstep(0, duration, lt);
    samples.push({
      t: at + lt,
      x: fx + (w / 2 + (p.cam.dx ?? 0) - fx) * u,
      y: fy + (h / 2 + p.cam.dy - fy) * u,
      zoom: fzoom + (p.cam.zoomScale - fzoom) * u,
      rot: frot + ((p.cam.rotDeg * Math.PI) / 180 - frot) * u,
      yaw: fyaw + (p.cam.yaw - fyaw) * u,
      pitch: fpitch + (p.cam.pitch - fpitch) * u,
    });
  }
  const tracks: Track[] = (["x", "y", "zoom", "rot", "yaw", "pitch"] as const).map((k) =>
    scalarTrack(`${cameraId}.${k}`, samples.map((s) => ({ t: s.t, v: s[k] }))) as unknown as Track,
  );
  return { duration, tracks };
}

/**
 * Deterministic head yaw/pitch tracks for 2.5D head turns.
 * yaw: -1 = full left profile, 0 = front, +1 = full right profile; pitch: -1 down .. +1 up.
 */
export function headTurnTracks(characterId: string, opts: { yaw?: number; pitch?: number; fromYaw?: number; at?: number; duration?: number } = {}): Track[] {
  const at = opts.at ?? 0, dur = opts.duration ?? 0.6;
  const y0 = opts.fromYaw ?? 0, y1 = opts.yaw ?? 0;
  const p1 = opts.pitch ?? 0;
  return [
    scalarTrack(`${characterId}.headYaw`, [{ t: at, v: y0 }, { t: at + dur, v: y1 }]) as unknown as Track,
    scalarTrack(`${characterId}.headPitch`, [{ t: at, v: 0 }, { t: at + dur, v: p1 }]) as unknown as Track,
  ];
}
