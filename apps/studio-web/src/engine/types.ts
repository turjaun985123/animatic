export type BangladeshiPresetId = 'haripada-babu' | 'ayesha' | 'rafi' | 'nusrat';
export type CharacterKind = BangladeshiPresetId | 'stickman' | 'blob';

export type ActionType =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sneak'
  | 'hop'
  | 'wave'
  | 'point'
  | 'shrug'
  | 'nod'
  | 'headShake'
  | 'jump'
  | 'sit'
  | 'clap'
  | 'dance'
  | 'surprisePop'
  | 'fearShake'
  | 'turnInPlace';

export type EmotionType =
  | 'neutral'
  | 'happy'
  | 'surprised'
  | 'angry'
  | 'sad'
  | 'curious'
  | 'proud'
  | 'excited';

export type StylePackId =
  | 'flat'
  | 'papercut'
  | 'sketchy'
  | 'rubberhose'
  | 'neon'
  | 'chalkboard';

export type VisemeSetName = 'vis9' | 'vis15';
export type TemplateId = 'bangladesh-starter' | 'yamdoot-short' | 'explainer' | 'comedy-skit';
export type AspectMode = '16:9' | '9:16';

export interface CharacterNode {
  id: string;
  name: string;
  role: string;
  preset: CharacterKind;
  x: number;
  y: number;
  height: number;
  facing: 1 | -1;
  emotion: EmotionType;
  pitch: number;
  colors: {
    skin: string;
    shirt: string;
    pants: string;
    hair: string;
    shoe: string;
    line: string;
    accent?: string;
    mustache?: string;
  };
  features: {
    outfit: 'kurta' | 'sari' | 'shirt' | 'salwar' | 'stick' | 'blob';
    hairStyle: 'side' | 'tuft' | 'ponytail' | 'none' | string;
    mustache?: boolean;
    glasses?: boolean;
    ageLines?: boolean;
  };
  parts?: {
    handPoseL?: string;
    handPoseR?: string;
    handVariant?: 'five' | 'mitten';
    footStyle?: string;
    headShape?: string;
    headYaw?: number;
    noseStyle?: string;
    mouthStyle?: string;
    lipColor?: string;
    hairStyleOverride?: string;
  };
  visible: boolean;
}

export interface ActionClip {
  id: string;
  characterId: string;
  action: ActionType;
  start: number;
  duration: number;
  intensity?: number;
  manner?: string;
}

export interface VisemeEvent {
  t: number;
  end: number;
  phoneme: string;
  viseme: string;
  jawOpen: number;
  lipWidth: number;
  lipRound: number;
  teethShow: number;
  tongueShow: number;
}

export interface DialogueLine {
  id: string;
  characterId: string;
  text: string;
  start: number;
  duration: number;
  lang: 'bn' | 'en';
  emotion: EmotionType;
  events: VisemeEvent[];
}

export interface Marker {
  id: string;
  name: string;
  t: number;
  camera?: { x: number; y: number; zoom: number; rot?: number };
}

export interface SceneStyle {
  pack: StylePackId;
  grain: number;
  lineBoil: number;
  stepped: 1 | 2 | 3;
  captions: boolean;
  autoCut: boolean;
  visemeSet: VisemeSetName;
}

export interface SceneDocument {
  version: string;
  templateId: TemplateId;
  name: string;
  title: string;
  subtitle: string;
  aspect: AspectMode;
  width: number;
  height: number;
  fps: number;
  duration: number;
  seed: number;
  backgroundTop: string;
  backgroundBottom: string;
  backdropKind: 'dhaka-riverfront' | 'yamdoot-office' | 'studio-grid' | 'tea-stall-dusk';
  camera: { x: number; y: number; zoom: number; rot: number };
  style: SceneStyle;
  characters: CharacterNode[];
  actions: ActionClip[];
  dialogue: DialogueLine[];
  markers: Marker[];
}

export interface CharacterFramePose {
  id: string;
  x: number;
  y: number;
  facing: 1 | -1;
  bounceY: number;
  lean: number;
  headTilt: number;
  headBob: number;
  leftShoulder: number;
  leftElbow: number;
  rightShoulder: number;
  rightElbow: number;
  leftHip: number;
  leftKnee: number;
  rightHip: number;
  rightKnee: number;
  ponytailSwing: number;
  blink: number;
  emotion: EmotionType;
  activeAction: ActionType;
  mouth: {
    viseme: string;
    phoneme: string;
    openH: number;
    widthMul: number;
    round: number;
    teeth: number;
    tongue: number;
    closed: boolean;
  };
  gazeX: number;
  gazeY: number;
  speaking: boolean;
}

export interface FrameState {
  t: number;
  frame: number;
  steppedT: number;
  camera: { x: number; y: number; zoom: number; rot: number; shotLabel: string };
  characters: Record<string, CharacterFramePose>;
  activeDialogue: DialogueLine | null;
  boatX: number;
  boatBob: number;
  wavePhase: number;
  hash: string;
}

export interface PatchOp {
  id: string;
  timestamp: string;
  op: 'replace' | 'add' | 'remove';
  path: string;
  value: unknown;
  reason?: string;
}

export interface QAIssue {
  code: string;
  severity: 'error' | 'warn' | 'info';
  message: string;
  target?: string;
  fix?: string;
}

export interface QAReport {
  score: number;
  errors: number;
  warnings: number;
  issues: QAIssue[];
  breakdown: {
    motion: number;
    lipsync: number;
    framing: number;
    continuity: number;
    acting: number;
  };
}
