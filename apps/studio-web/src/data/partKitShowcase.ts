// Metadata mirroring main repo (@animatic/character partSchema/partTemplates, @animatic/motion sceneAngles)
// plus browser canvas preview mappings so users can try part combinations & angles live and export main-repo code.

export interface PartSpecOption {
  headShape: string;
  nose: string;
  hairStyle: string;
  mouthStyle: string;
  mouthSet: 'vis9' | 'vis15';
  lipColor: string;
  handVariant: 'five' | 'mitten';
  handPoseL: string;
  handPoseR: string;
  cuff: string;
  sleeve: string;
  footStyle: string;
  trouserFit: string;
}

export interface PartTemplateInfo {
  id: string;
  name: string;
  role: string;
  description: string;
  /** Browser character preset id used for quick canvas preview */
  browserPreset: 'haripada-babu' | 'ayesha' | 'rafi' | 'nusrat';
  head: { shape: string; nose: string; hairStyle: string; ageLines?: boolean };
  mouth: { set: 'vis9' | 'vis15'; style: string; lipColor: string };
  hand: { variant: 'five' | 'mitten'; pose: string; cuff: string; sleeve: string };
  leg: { footStyle: string; trouserFit: string };
}

export const PART_TEMPLATES_UI: PartTemplateInfo[] = [
  { id: 'haripada-babu-pro', name: 'Haripada Babu (Pro)', role: 'Retired head clerk', browserPreset: 'haripada-babu', description: 'Ivory panjabi with buttoned cuffs & placket, silver side hair, glasses, moustache, loafers.', head: { shape: 'oval', nose: 'bridge', hairStyle: 'side', ageLines: true }, mouth: { set: 'vis15', style: 'soft', lipColor: '#7d3b3b' }, hand: { variant: 'five', pose: 'relaxed', cuff: 'buttoned', sleeve: 'long' }, leg: { footStyle: 'loafer', trouserFit: 'regular' } },
  { id: 'ayesha-sari-pro', name: 'Ayesha (Pro)', role: 'School teacher', browserPreset: 'ayesha', description: 'Deep teal sari with golden pallu border, bun, bindi, gold earrings and five-finger hands.', head: { shape: 'oval', nose: 'soft', hairStyle: 'bun' }, mouth: { set: 'vis15', style: 'soft', lipColor: '#a83b4b' }, hand: { variant: 'five', pose: 'open', cuff: 'none', sleeve: 'short' }, leg: { footStyle: 'sandal', trouserFit: 'slim' } },
  { id: 'rafi-street-student', name: 'Rafi (Pro)', role: 'College student', browserPreset: 'rafi', description: 'Mustard shirt with rolled sleeves, green trousers, white-sole sneakers and hair tuft.', head: { shape: 'round', nose: 'small', hairStyle: 'tuft' }, mouth: { set: 'vis9', style: 'wide', lipColor: '#8b433c' }, hand: { variant: 'five', pose: 'relaxed', cuff: 'rolled', sleeve: 'threeQuarter' }, leg: { footStyle: 'sneaker', trouserFit: 'slim' } },
  { id: 'nusrat-artist-coral', name: 'Nusrat (Pro)', role: 'Young illustrator', browserPreset: 'nusrat', description: 'Coral kurta, blue churidar pants, sandals, ponytail with spring bones and sketching hands.', head: { shape: 'heart', nose: 'button', hairStyle: 'ponytail' }, mouth: { set: 'vis9', style: 'pout', lipColor: '#b44350' }, hand: { variant: 'five', pose: 'open', cuff: 'buttoned', sleeve: 'threeQuarter' }, leg: { footStyle: 'sandal', trouserFit: 'slim' } },
  { id: 'yamraj-commander', name: 'Yamraj Commander', role: 'Lord of reckoning', browserPreset: 'rafi', description: 'Obsidian-crimson robe, square jaw, hooked nose, hood, tall boots and heavy five-finger hands.', head: { shape: 'square', nose: 'hook', hairStyle: 'hood' }, mouth: { set: 'vis15', style: 'bold', lipColor: '#4a2024' }, hand: { variant: 'five', pose: 'grip', cuff: 'cuff', sleeve: 'long' }, leg: { footStyle: 'boot', trouserFit: 'loose' } },
  { id: 'yamdoot-emissary', name: 'Yamdoot Emissary', role: 'Afterlife messenger', browserPreset: 'haripada-babu', description: 'Midnight-blue cloak, bald mythic head with horns, pointed ears, mitten gauntlets and boots.', head: { shape: 'broad', nose: 'bridge', hairStyle: 'bald' }, mouth: { set: 'vis9', style: 'bold', lipColor: '#351d28' }, hand: { variant: 'mitten', pose: 'grip', cuff: 'wristband', sleeve: 'long' }, leg: { footStyle: 'boot', trouserFit: 'regular' } },
  { id: 'modern-office-kerani', name: 'Office Kerani', role: 'Government desk officer', browserPreset: 'haripada-babu', description: 'Sky-blue shirt, creased trousers, oxford shoes, glasses and pen-pinch hand pose.', head: { shape: 'square', nose: 'bridge', hairStyle: 'side' }, mouth: { set: 'vis15', style: 'thin', lipColor: '#8e3d46' }, hand: { variant: 'five', pose: 'pinch', cuff: 'buttoned', sleeve: 'long' }, leg: { footStyle: 'shoe', trouserFit: 'slim' } },
  { id: 'rickshaw-puller-rustam', name: 'Rustam (Rickshaw Puller)', role: 'Street puller', browserPreset: 'rafi', description: 'Mint kurta with rolled sleeves, scarf, broad head, open sandals and strong grip hands.', head: { shape: 'broad', nose: 'broad', hairStyle: 'tuft' }, mouth: { set: 'vis9', style: 'wide', lipColor: '#6f3531' }, hand: { variant: 'five', pose: 'grip', cuff: 'rolled', sleeve: 'short' }, leg: { footStyle: 'sandal', trouserFit: 'loose' } },
  { id: 'bua-grandmother', name: 'Bua (Grandmother)', role: 'Grandmother', browserPreset: 'ayesha', description: 'Sage green sari with yellow border, grey bun, glasses, round head and soft mitten hands.', head: { shape: 'round', nose: 'button', hairStyle: 'bun', ageLines: true }, mouth: { set: 'vis9', style: 'soft', lipColor: '#8d4a4f' }, hand: { variant: 'mitten', pose: 'relaxed', cuff: 'none', sleeve: 'short' }, leg: { footStyle: 'sandal', trouserFit: 'regular' } },
  { id: 'chhotu-schoolkid', name: 'Chhotu (Schoolkid)', role: 'Schoolchild', browserPreset: 'rafi', description: 'Chibi head proportions, curly hair, button nose, sky-blue shirt and chunky star sneakers.', head: { shape: 'chibi', nose: 'button', hairStyle: 'curly' }, mouth: { set: 'vis9', style: 'soft', lipColor: '#b84d52' }, hand: { variant: 'five', pose: 'open', cuff: 'rolled', sleeve: 'long' }, leg: { footStyle: 'sneaker', trouserFit: 'regular' } },
  { id: 'raja-velvet-villain', name: 'Raja (Velvet Villain)', role: 'Stage villain', browserPreset: 'haripada-babu', description: 'Crimson velvet robe, curtain hair, moustache & beard, hook nose, boots and pinching hands.', head: { shape: 'square', nose: 'hook', hairStyle: 'curtain' }, mouth: { set: 'vis15', style: 'bold', lipColor: '#5b1d2a' }, hand: { variant: 'five', pose: 'pinch', cuff: 'cuff', sleeve: 'long' }, leg: { footStyle: 'boot', trouserFit: 'slim' } },
  { id: 'nadia-hoodie-sprinter', name: 'Nadia (Hoodie Sprinter)', role: 'Street athlete', browserPreset: 'nusrat', description: 'Charcoal hoodie with cyan wristbands, slim joggers, sporty sneakers and cap.', head: { shape: 'oval', nose: 'small', hairStyle: 'cap' }, mouth: { set: 'vis15', style: 'thin', lipColor: '#9c474e' }, hand: { variant: 'five', pose: 'thumbsUp', cuff: 'wristband', sleeve: 'long' }, leg: { footStyle: 'sneaker', trouserFit: 'slim' } },
];

export const PART_OPTIONS_UI = {
  headShapes: ['round', 'oval', 'square', 'heart', 'pear', 'chibi', 'broad'],
  noses: ['button', 'bridge', 'hook', 'soft', 'broad', 'small'],
  hairStyles: ['side', 'tuft', 'ponytail', 'bald', 'hood', 'bun', 'curly', 'long', 'cap', 'braid', 'curtain', 'fringe'],
  mouthStyles: ['classic', 'soft', 'wide', 'pout', 'bold', 'thin'],
  mouthSets: ['vis9', 'vis15'],
  handVariants: ['five', 'mitten'],
  handPoses: ['fist', 'open', 'point', 'pinch', 'grip', 'thumbsUp', 'peace', 'relaxed'],
  cuffs: ['none', 'rolled', 'buttoned', 'wristband', 'cuff'],
  sleeves: ['short', 'threeQuarter', 'long'],
  footStyles: ['shoe', 'sneaker', 'boot', 'sandal', 'loafer', 'barefoot'],
  trouserFits: ['slim', 'regular', 'loose', 'cuffed'],
};

export const SCENE_ANGLES_UI = [
  { id: 'eye-level', label: 'Eye-Level Wide', desc: 'Classic straight-on framing.', yaw: 0, pitch: 0, rotDeg: 0, zoomScale: 1, headYawHint: 0 },
  { id: 'three-quarter-left', label: '3/4 Angle Left', desc: 'Depth planes slide left & foreshorten.', yaw: -0.38, pitch: 0, rotDeg: 0, zoomScale: 1.08, headYawHint: -0.42 },
  { id: 'three-quarter-right', label: '3/4 Angle Right', desc: 'Diagonal multiplane composition.', yaw: 0.38, pitch: 0, rotDeg: 0, zoomScale: 1.08, headYawHint: 0.42 },
  { id: 'side-profile', label: 'Side Profile', desc: 'Lateral view with strong depth parallax.', yaw: -0.66, pitch: 0, rotDeg: 0, zoomScale: 1.12, headYawHint: -0.85 },
  { id: 'low-angle', label: 'Heroic Low Angle', desc: 'Upward view; characters tower.', yaw: 0, pitch: -0.14, rotDeg: 0, zoomScale: 1.14, headYawHint: 0 },
  { id: 'high-angle', label: 'High Angle Look-Down', desc: 'Elevated look-down over stage.', yaw: 0.1, pitch: 0.16, rotDeg: 0, zoomScale: 1.02, headYawHint: 0 },
  { id: 'birds-eye', label: "Bird's-Eye Overhead", desc: 'Steep overhead ground compression.', yaw: 0, pitch: 0.36, rotDeg: 0, zoomScale: 0.96, headYawHint: 0 },
  { id: 'worms-eye', label: "Dramatic Worm's-Eye", desc: 'Extreme low camera + tilt.', yaw: 0.08, pitch: -0.28, rotDeg: -4, zoomScale: 1.2, headYawHint: 0 },
  { id: 'dutch-tilt', label: 'Dutch Angle Tilt', desc: '12° roll for tension or comedy.', yaw: 0.1, pitch: 0.03, rotDeg: -12, zoomScale: 1.26, headYawHint: 0 },
  { id: 'over-the-shoulder', label: 'Over-the-Shoulder', desc: 'Tighter dialogue staging view.', yaw: -0.28, pitch: 0, rotDeg: 0, zoomScale: 1.55, headYawHint: -0.35 },
  { id: 'diagonal-raking', label: 'Diagonal Raking Angle', desc: 'Yaw +0.52 with slight roll.', yaw: 0.52, pitch: 0.06, rotDeg: -5, zoomScale: 1.12, headYawHint: 0.45 },
  { id: 'intimate-closeup', label: 'Intimate Close-Up', desc: '2.05× tight facial & lip-sync shot.', yaw: 0.16, pitch: 0, rotDeg: 0, zoomScale: 2.05, headYawHint: 0.2 },
];

export const NEW_REPO_TOOLS_UI = [
  { name: 'list_part_catalog', desc: 'List all head/nose/mouth/hand/leg options, 12 character templates, 12 scene angles and 4 backdrops.' },
  { name: 'add_part_character', desc: 'Add a Part-Kit character from a template id + part overrides to the current scene.' },
  { name: 'edit_character_parts', desc: 'Rebuild head/mouth/hand/leg parts on an existing character while preserving transform & tracks.' },
  { name: 'set_scene_angle', desc: 'Apply one of 12 cinematic angle presets and enable 2.5D perspective projection.' },
  { name: 'animate_depth_move', desc: 'Walk a character toward/away from camera along Z depth with synchronized walk cycle.' },
  { name: 'set_head_angle', desc: 'Animate 2.5D head yaw (-1..1) and pitch (-1..1) with spherical facial foreshortening.' },
  { name: 'create_part_scene', desc: 'One-call multiplane scene creation: backdrop depths, Part-Kit cast, Bangla lip-sync and scene angles.' },
];

export const SHOWCASE_PNG_META = [
  { file: '01-character-templates-12.png', title: '12 Part-Kit Character Templates', sub: '12 complete cast designs built with head/mouth/hand/leg specs on skia-canvas' },
  { file: '02-hand-poses-and-mittens.png', title: 'Hands: 8 Poses + Mitten Variant', sub: 'fist, open, point, pinch, grip, thumbsUp, peace, relaxed + mitten' },
  { file: '03-head-shapes-and-nose-styles.png', title: 'Heads: 7 Shapes & 6 Nose Styles', sub: 'round, oval, square, heart, pear, chibi, broad · button, bridge, hook...' },
  { file: '04-mouth-styles-and-vis15-visemes.png', title: 'Mouths: Styles & vis15 Lip-Sync', sub: 'classic, soft, wide, pout, bold, thin · AI, O, OU, W, TH, MBP' },
  { file: '05-scene-angles-12-presets.png', title: 'Scene Angles: 12 Presets on One 2.5D Scene', sub: 'Eye-level, 3/4 left/right, low, high, bird’s-eye, dutch tilt, close-up...' },
  { file: '06-head-yaw-turns-25d.png', title: '2.5D Head Yaw Turns (-1 → +1)', sub: 'Left profile, 3/4 turn, front, 3/4 turn, right profile with lip-sync' },
];
