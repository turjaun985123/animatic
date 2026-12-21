import type { BangladeshiPresetId, StylePackId, ActionType, EmotionType } from '../engine/types';

export interface PackageInfo {
  name: string;
  path: string;
  category: 'Core Engine' | 'Motion & Acting' | 'Lip-Sync & Audio' | 'Pipeline & Studio' | 'Agent & QA';
  responsibility: string;
}

export const MONOREPO_PACKAGES: PackageInfo[] = [
  { name: '@animatic/core', path: 'packages/core', category: 'Core Engine', responsibility: 'Math, seeded PRNG, simplex noise, easing/springs, tracks, scene JSON + zod schemas, RFC 6902 patch, pure FrameState evaluator' },
  { name: '@animatic/rig', path: 'packages/rig', category: 'Core Engine', responsibility: 'Skeletal rigs, FK, 2-bone IK, FABRIK, look-at/aim, angle limits, spring bones from t=0, procedural characters' },
  { name: '@animatic/motion', path: 'packages/motion', category: 'Motion & Acting', responsibility: 'Movement Core: locomotion (zero foot slide), gestures, idle life, principles, state machine, steering, camera direction' },
  { name: '@animatic/motion-nl', path: 'packages/motion-nl', category: 'Motion & Acting', responsibility: 'Natural-language motion: 158-verb registry, 40 manner adverbs, clause parser, timing-graph compiler, retrieval' },
  { name: '@animatic/lipsync', path: 'packages/lipsync', category: 'Lip-Sync & Audio', responsibility: 'WAV/DSP (FFT, mel, YIN, VAD), G2P (12 language packs), 3 aligners + artifact contract, 9/15 visemes, coarticulation' },
  { name: '@animatic/audio', path: 'packages/audio', category: 'Lip-Sync & Audio', responsibility: 'Procedural seeded music, SFX/foley synthesis, BS.1770 loudness normalization & sidechain ducking, SRT/VTT/ASS captions' },
  { name: '@animatic/physics', path: 'packages/physics', category: 'Core Engine', responsibility: 'Deterministic rigid bodies (circle/box, ground collision) and verlet ragdoll blending' },
  { name: '@animatic/render', path: 'packages/render', category: 'Core Engine', responsibility: 'skia-canvas & SVG backends, streaming ffmpeg stdin RGBA pipeline, GPU auto-probing (VAAPI/NVENC/VT), post-FX' },
  { name: '@animatic/assets', path: 'packages/assets', category: 'Core Engine', responsibility: 'Built-in characters (incl. Bangladeshi presets), mouth art sets, props, backgrounds, style packs, importers' },
  { name: '@animatic/autorig', path: 'packages/autorig', category: 'Motion & Acting', responsibility: 'Raster & flat-SVG auto-rigging, Rig Doctor (RD001–RD013), character sheets, rig DNA format' },
  { name: '@animatic/acting', path: 'packages/acting', category: 'Motion & Acting', responsibility: 'Face v3 (25 AUs, 16 emotions, VAD blends), lognormal blink model, hand grips, 8-metric acting critic & repair' },
  { name: '@animatic/templates', path: 'packages/templates', category: 'Pipeline & Studio', responsibility: '13 templates (12 spec + bangladesh-starter), typed slot validation, captions, duration auto-fit, golden hashes' },
  { name: '@animatic/studio', path: 'packages/studio', category: 'Pipeline & Studio', responsibility: 'Transaction-log editing server, version vectors, 409 conflicts, panels API, offline single-file preview UI' },
  { name: '@animatic/brand', path: 'packages/brand', category: 'Pipeline & Studio', responsibility: 'Brand kit schema & lint rules (BR001–BR006) + series registry' },
  { name: '@animatic/collab', path: 'packages/collab', category: 'Pipeline & Studio', responsibility: 'Canonical serialization, semantic three-way merge, review comments, approval gates' },
  { name: '@animatic/publish', path: 'packages/publish', category: 'Pipeline & Studio', responsibility: '9 export profiles, metadata/chapters, ranked thumbnail picker, A/B variants, dry-run upload adapters' },
  { name: '@animatic/batch', path: 'packages/batch', category: 'Pipeline & Studio', responsibility: 'Journaled resumable multi-worker batch runner + independent frame-hash manifest verifier' },
  { name: '@animatic/localize', path: 'packages/localize', category: 'Lip-Sync & Audio', responsibility: 'Unattended localization: translate, re-TTS, realign lips, reflow captions, loudness-match, QA' },
  { name: '@animatic/farm', path: 'packages/farm', category: 'Pipeline & Studio', responsibility: 'GOP-aligned range cache, parallel workers, retries/quarantine, hash-identical stream-copy stitch' },
  { name: '@animatic/eval', path: 'packages/eval', category: 'Agent & QA', responsibility: '100-brief eval harness + report comparison' },
  { name: '@animatic/bench', path: 'packages/bench', category: 'Agent & QA', responsibility: 'Micro benchmarks + baseline regression compare' },
  { name: '@animatic/agent', path: 'packages/agent', category: 'Agent & QA', responsibility: 'Unified 74-tool executor (createFullExecutor), MCP stdio server, CLI, REST API, planner loop, QA critic' },
];

export const BANGLADESHI_PRESETS: Array<{
  id: BangladeshiPresetId;
  name: string;
  role: string;
  pitch: number;
  height: number;
  description: string;
  swatch: string;
  accent: string;
}> = [
  { id: 'haripada-babu', name: 'Haripada Babu', role: 'Retired clerk', pitch: 104, height: 270, description: 'Ivory panjabi, silver side-parted hair, neat moustache & glasses.', swatch: '#f1e5c7', accent: '#394653' },
  { id: 'ayesha', name: 'Ayesha', role: 'Teacher', pitch: 168, height: 282, description: 'Teal sari with bright golden woven border (#ffd166).', swatch: '#157e80', accent: '#ffd166' },
  { id: 'rafi', name: 'Rafi', role: 'Student', pitch: 184, height: 256, description: 'Sunny mustard shirt & deep green trousers with hair tuft.', swatch: '#e79a31', accent: '#315d4b' },
  { id: 'nusrat', name: 'Nusrat', role: 'Young artist', pitch: 204, height: 224, description: 'Coral salwar kameez & lively spring-animated ponytail.', swatch: '#df735e', accent: '#496c93' },
];

export const STYLE_PACKS: Array<{
  id: StylePackId;
  label: string;
  grade: string;
  grain: number;
  lineBoil: number;
  stepped: 1 | 2 | 3;
  desc: string;
}> = [
  { id: 'flat', label: 'Flat Vector', grade: 'none', grain: 0, lineBoil: 0, stepped: 1, desc: 'Clean crisp vector geometry at native framerate.' },
  { id: 'papercut', label: 'Paper Cutout', grade: 'soft', grain: 0.04, lineBoil: 0.5, stepped: 2, desc: 'Subtle paper grain, soft elevation shadows, on 2s.' },
  { id: 'sketchy', label: 'Sketchy Pencil', grade: 'soft', grain: 0.12, lineBoil: 2.2, stepped: 2, desc: 'Organic line boil jitter with hand-drawn texture.' },
  { id: 'rubberhose', label: 'Rubber-Hose Retro', grade: 'cinema', grain: 0.1, lineBoil: 1.2, stepped: 2, desc: 'Warm vintage film grade, vignette & stepped timing.' },
  { id: 'neon', label: 'Neon Outline', grade: 'vivid', grain: 0.03, lineBoil: 0, stepped: 1, desc: 'Darkened high-contrast frame with glowing contour bloom.' },
  { id: 'chalkboard', label: 'Chalkboard', grade: 'noir', grain: 0.08, lineBoil: 1.4, stepped: 2, desc: 'Deep green slate (#1d2b22) with powdery chalk outlines.' },
];

export const ACTIONS_LIST: ActionType[] = [
  'idle', 'wave', 'walk', 'run', 'sneak', 'hop', 'point', 'shrug', 'nod',
  'headShake', 'jump', 'sit', 'clap', 'dance', 'surprisePop', 'fearShake', 'turnInPlace',
];

export const EMOTIONS_LIST: EmotionType[] = [
  'neutral', 'happy', 'excited', 'surprised', 'proud', 'curious', 'sad', 'angry',
];

export const LANGUAGE_PACKS = [
  { code: 'bn', name: 'Bangla (বাংলা)', onsetMs: '28ms' },
  { code: 'en', name: 'English', onsetMs: '42ms' },
  { code: 'hi', name: 'Hindi', onsetMs: '29ms' },
  { code: 'ur', name: 'Urdu', onsetMs: '29ms' },
  { code: 'ar', name: 'Arabic', onsetMs: '35ms' },
  { code: 'es', name: 'Spanish', onsetMs: '43ms' },
  { code: 'fr', name: 'French', onsetMs: '28ms' },
  { code: 'pt', name: 'Portuguese', onsetMs: '46ms' },
  { code: 'id', name: 'Indonesian', onsetMs: '38ms' },
  { code: 'tr', name: 'Turkish', onsetMs: '39ms' },
  { code: 'ja', name: 'Japanese', onsetMs: '40ms' },
  { code: 'zh', name: 'Chinese', onsetMs: '22ms' },
];

export const V3_GATE_METRICS = [
  { section: '3.1 Autorig pass rate', gate: '≥85% doctor-clean', measured: '50/50 raster + 10/10 SVG', verdict: 'PASS' as const },
  { section: '3.2 Motion-NL parse', gate: '≥90% / 100 prompts', measured: '100/100 (158 verbs)', verdict: 'PASS' as const },
  { section: '3.2 Compile zero-QA', gate: '≥85%', measured: '94/100', verdict: 'PASS' as const },
  { section: '3.3 Acting repair gain', gate: '≥10 pts gain', measured: '+19 (64 → 83)', verdict: 'PASS' as const },
  { section: '3.3 Blink distribution', gate: 'KS p > 0.05 lognormal', measured: 'p = 0.31 (seed 42)', verdict: 'PASS' as const },
  { section: '3.4 Lip-sync median onset', gate: '≤45ms every pack', measured: '22–46ms (synth corpus)', verdict: 'PASS*' as const },
  { section: '3.4 Closure M/B/P', gate: '≥95%', measured: '0.53 (en+bn corpus)', verdict: 'FAIL' as const },
  { section: '3.4 Bangla lexicon', gate: '≥1000 hand-verified', measured: '92 hand + 1024 gen', verdict: 'PARTIAL' as const },
  { section: '3.5 Studio round-trip', gate: '200 seq identical hash', measured: 'Identical canonical JSON', verdict: 'PASS' as const },
  { section: '3.5 Preview latency', gate: 'p95 <250ms @540p', measured: '8.1ms', verdict: 'PASS' as const },
  { section: '3.6 Templates', gate: '13 templates fill clean', measured: '13/13 golden hash match', verdict: 'PASS' as const },
  { section: '3.7 Farm byte-identical', gate: '5-min / 8-worker', measured: '60s/8 ranges MD5 match', verdict: 'PARTIAL' as const },
];

export interface ToolDef {
  name: string;
  category: 'Scene & Core' | 'Motion & Acting' | 'Lip-Sync & Audio' | 'QA & Perception' | 'Pipeline & Publish' | 'Collab & Studio';
  inputs: string;
  description: string;
  runnable?: boolean;
}

export const ALL_74_TOOLS: ToolDef[] = [
  { name: 'create_project', category: 'Scene & Core', inputs: 'name, width, height, fps, aspect, background, seed', description: 'Create a new empty project/scene with camera + overlay.' },
  { name: 'add_character', category: 'Scene & Core', inputs: 'id, kind, preset, x, y, height, colors, seed', description: 'Add a rigged character (stickman/blob/humanoid or Bangladeshi preset).', runnable: true },
  { name: 'add_prop', category: 'Scene & Core', inputs: 'id, kind, x, y, scale, color', description: 'Add built-in prop (ball, chair, table, lamp, tree, arrow, coin...).' },
  { name: 'set_background', category: 'Scene & Core', inputs: 'kind, color, gradientTo', description: 'Set scene background gradient or preset kind.' },
  { name: 'set_camera', category: 'Scene & Core', inputs: 'x, y, zoom, rot, at, duration', description: 'Set camera position, zoom, and rotation with optional easing.', runnable: true },
  { name: 'add_dialogue', category: 'Lip-Sync & Audio', inputs: 'character, text, audio, emotion, at, voice, engine, lang, speed', description: 'Add speech via Kokoro/formant/local-command/http/elevenlabs voice adapters or audio file, with lip-sync tracks.' },
  { name: 'list_voices', category: 'Lip-Sync & Audio', inputs: 'engine', description: 'List voice/TTS adapters with availability, languages and voices (formant, kokoro, local-command, http, elevenlabs).', runnable: true },
  { name: 'add_action', category: 'Motion & Acting', inputs: 'character, action, at, params', description: 'Add a motion-generator action (walk, wave, jump, dance...).', runnable: true },
  { name: 'move_character', category: 'Motion & Acting', inputs: 'character, to, at, speed, kind', description: 'Walk a character to target position with zero foot slide.' },
  { name: 'sync_to_marker', category: 'Scene & Core', inputs: 'marker, character, action, params', description: 'Resolve marker time and trigger action or camera move.' },
  { name: 'set_style', category: 'Scene & Core', inputs: 'background, backgroundTo, characterColors, lineWeight', description: 'Apply visual palette colors and line weight overrides.' },
  { name: 'apply_patch', category: 'Scene & Core', inputs: 'ops (RFC 6902)', description: 'Apply a validated, undoable RFC 6902 JSON Patch to the scene.' },
  { name: 'undo', category: 'Scene & Core', inputs: '—', description: 'Undo the last scene mutation.' },
  { name: 'redo', category: 'Scene & Core', inputs: '—', description: 'Redo an undone mutation.' },
  { name: 'lint_scene', category: 'QA & Perception', inputs: 'fps', description: 'Run full QA critic (foot slide, overlap, AV sync, mouth QA, safe areas).', runnable: true },
  { name: 'describe_scene', category: 'QA & Perception', inputs: '—', description: 'Text-native summary of settings, nodes, cast, dialogue & markers.', runnable: true },
  { name: 'describe_frame', category: 'QA & Perception', inputs: 't', description: 'Text-native frame readout: poses, viseme, gaze, screen bounds.', runnable: true },
  { name: 'describe_timeline', category: 'QA & Perception', inputs: 'width', description: 'ASCII timeline of clips, dialogue, markers & character tracks.', runnable: true },
  { name: 'list_capabilities', category: 'QA & Perception', inputs: '—', description: 'List all 74 tools, 21 actions, presets, viseme sets & skills.', runnable: true },
  { name: 'save_scene', category: 'Scene & Core', inputs: 'path', description: 'Save versioned scene JSON to disk.' },
  { name: 'load_scene', category: 'Scene & Core', inputs: 'path', description: 'Load and migrate older scene JSON files.' },
  { name: 'doctor', category: 'QA & Perception', inputs: '—', description: 'Environment health check: Node, ffmpeg, GPU encode probe, skia.', runnable: true },
  { name: 'add_transition', category: 'Scene & Core', inputs: 'transition, at, duration', description: 'Add fade/wipe/iris/slide/cut scene transition.' },
  { name: 'add_marker', category: 'Scene & Core', inputs: 'name, t', description: 'Place a named timeline marker label.' },
  { name: 'contact_sheet', category: 'Pipeline & Publish', inputs: 'times, path, cellWidth, cols', description: 'Render PNG contact sheet grid at key timestamps.' },
  { name: 'render_preview', category: 'Pipeline & Publish', inputs: 'output, width, height, fps', description: 'Render low-res preview MP4 of whole scene.' },
  { name: 'render_final', category: 'Pipeline & Publish', inputs: 'output, preset, width, height, fps, workers', description: 'Render final MP4 via GPU encoder (VAAPI/NVENC/VT) or libx264.' },
  { name: 'render_frame', category: 'Pipeline & Publish', inputs: 't, output, svg, width, height', description: 'Render single frame to PNG + optional SVG sidecar.' },
  { name: 'run_lipsync_qa', category: 'Lip-Sync & Audio', inputs: 'character', description: 'Measure lip-sync quality & onset sync per dialogue line.', runnable: true },
  { name: 'run_motion_qa', category: 'Motion & Acting', inputs: '—', description: 'Motion-only QA subset (foot slide, jitter, limb lock).', runnable: true },
  { name: 'run_flash_lint', category: 'QA & Perception', inputs: '—', description: 'WCAG 2.3.1 photosensitivity check (>3 luminance flashes/sec).', runnable: true },
  { name: 'build_from_brief', category: 'Pipeline & Publish', inputs: 'brief, output, render, aspect', description: 'One-call text brief -> storyboard -> scene -> lint -> MP4.' },
  { name: 'set_emotion', category: 'Motion & Acting', inputs: 'character, emotion, intensity, duration', description: 'Apply emotion / VAD blend via 25 action-unit tracks.', runnable: true },
  { name: 'set_personality', category: 'Motion & Acting', inputs: 'character, personality, at', description: 'Apply sustained posture profile (confident/nervous/energetic...).' },
  { name: 'auto_direct', category: 'Motion & Acting', inputs: 'apply', description: 'Propose camera plan (wide / shot / reverse-shot closeups).', runnable: true },
  { name: 'add_captions', category: 'Lip-Sync & Audio', inputs: 'srtPath, speakerNames', description: 'Generate SRT/VTT/ASS captions and burned-in subtitle tracks.' },
  { name: 'add_particles', category: 'Scene & Core', inputs: 'id, preset, x, y, rate, seed', description: 'Add deterministic particle emitter (dustPuff, rain, confetti...).' },
  { name: 'apply_postfx', category: 'Scene & Core', inputs: 'stack, grade, grain, lineBoil', description: 'Configure blur, bloom, posterize, halftone, CRT, LUT stack.' },
  { name: 'set_style_pack', category: 'Scene & Core', inputs: 'pack', description: 'Apply style pack (flat/papercut/sketchy/rubberhose/neon/chalkboard).', runnable: true },
  { name: 'import_asset', category: 'Scene & Core', inputs: 'kind, path, id, animation', description: 'Import layered SVG, Spine JSON, Lottie JSON, or PNG sequence.' },
  { name: 'export_as', category: 'Pipeline & Publish', inputs: 'format, output, fps, alpha', description: 'Export as gif/webm/apng/pngseq/sprite/lottie/svg.' },
  { name: 'retime_dialogue', category: 'Lip-Sync & Audio', inputs: 'dialogueId, character, audio, at', description: 'Swap voice file, re-align lips & shift downstream lines.' },
  { name: 'diarize_audio', category: 'Lip-Sync & Audio', inputs: 'audio, characters, speakers', description: 'Diarize mono audio via pitch/MFCC k-means into speaker turns.' },
  { name: 'sync_to_beat', category: 'Lip-Sync & Audio', inputs: 'audio, character, action, style', description: 'Detect BPM and lock dance/bob/camera pulse to beat grid.' },
  { name: 'add_physics_body', category: 'Scene & Core', inputs: 'id, kind, x, y, vx, vy, restitution', description: 'Add deterministic rigid-body circle/box simulation.' },
  { name: 'enable_ragdoll', category: 'Motion & Acting', inputs: 'character, at, duration, impulseX', description: 'Blend character into deterministic verlet ragdoll and back.' },
  { name: 'plan_motion', category: 'Motion & Acting', inputs: 'text, actors, apply', description: 'Compile natural-language motion prompt into MotionPlan tracks.', runnable: true },
  { name: 'fill_template', category: 'Pipeline & Publish', inputs: 'template, data, apply', description: 'Instantiate one of 13 templates with typed slot validation.' },
  { name: 'checkpoint', category: 'Collab & Studio', inputs: 'name', description: 'Save a named scene checkpoint snapshot.' },
  { name: 'branch_scene', category: 'Collab & Studio', inputs: 'name', description: 'Branch working scene into A/B variant take.' },
  { name: 'merge_scene', category: 'Collab & Studio', inputs: 'name', description: 'Merge a branch back into current scene.' },
  { name: 'diff_scenes', category: 'Collab & Studio', inputs: 'from, to', description: 'Readable diff between checkpoints, branches, or current scene.' },
  { name: 'continuity_check', category: 'QA & Perception', inputs: '—', description: 'Check costume/size consistency, eyelines & screen-direction flips.', runnable: true },
  { name: 'score_scene', category: 'QA & Perception', inputs: '—', description: 'Composite 0–100 quality score across lint + continuity.', runnable: true },
  { name: 'explain_issue', category: 'QA & Perception', inputs: 'code', description: 'Plain-language fix guide for any QA/RD/BR issue code.', runnable: true },
  { name: 'serve_preview', category: 'Collab & Studio', inputs: 'port', description: 'Launch live scrubbable preview + QA HTTP server.' },
  { name: 'search_assets', category: 'Scene & Core', inputs: 'query, kind', description: 'Search cross-project local asset memory by name/tag.' },
  { name: 'register_asset', category: 'Scene & Core', inputs: 'kind, name, tags, characterId', description: 'Store character/prop/background in local asset memory.' },
  { name: 'add_music', category: 'Lip-Sync & Audio', inputs: 'mood, bpm, key, duration, seed', description: 'Synthesize seeded license-free procedural music.' },
  { name: 'add_sfx', category: 'Lip-Sync & Audio', inputs: 'kind, at, surface, gainDb', description: 'Synthesize SFX/foley (footstep, impact, whoosh, boing, splash...).' },
  { name: 'auto_foley', category: 'Lip-Sync & Audio', inputs: 'surface, character, gainDb', description: 'Place surface-aware footsteps from motion foot-plant events.' },
  { name: 'duck_music', category: 'Lip-Sync & Audio', inputs: 'musicId, maxReductionDb', description: 'Sidechain duck music track under active dialogue.' },
  { name: 'normalize_loudness', category: 'Lip-Sync & Audio', inputs: 'targetLufs, apply', description: 'Normalize full audio mix to BS.1770 LUFS target.' },
  { name: 'doctor_rig', category: 'Motion & Acting', inputs: 'character', description: 'Run Rig Doctor (RD001–RD013) on bone hierarchy, roles & limits.', runnable: true },
  { name: 'auto_rig_svg', category: 'Motion & Acting', inputs: 'svg, path, id, x, y', description: 'Convert named-layer SVG bone groups into deterministic rig.' },
  { name: 'score_acting', category: 'Motion & Acting', inputs: 'character, emotion, gazeTarget, actionBeats, times, width, height', description: '16-metric acting critic: silhouette, emotion, staging, eyeline, blink/breath/gaze life, AU & gesture coverage.', runnable: true },
  { name: 'repair_acting', category: 'Motion & Acting', inputs: 'character, emotion, gazeTarget, microPerformance, microIntensity, seed, apply', description: 'Transactional acting repair with optional micro-performance layer and before/after score delta.' },
  { name: 'add_micro_performance', category: 'Motion & Acting', inputs: 'character, at, duration, seed, intensity, emotion, subtext, gazeTarget', description: 'Layer seeded micro-performance: lognormal blinks, breath/head sway, arm settle, gaze drift/lock, thought beats.' },
  { name: 'plan_shots', category: 'Motion & Acting', inputs: 'minShotSec, apply', description: 'Plan cinematic shots from characters+dialogue and run the animatic gate (coverage, tiling, framing); apply adds camera tracks + cut markers.', runnable: true },
  { name: 'run_dailies', category: 'Pipeline & Publish', inputs: 'scenes, outDir, width, height, fps, minScore, renderPreviews', description: 'Batch QC over scene takes: lint + SGS verdicts, low-res preview MP4s, contact sheets, dailies-report.json + index.html.', runnable: true },
  { name: 'lint_brand', category: 'QA & Perception', inputs: 'kit', description: 'Check BR001–BR006 palette, margin, logo, words & font compliance.', runnable: true },
  { name: 'start_studio', category: 'Collab & Studio', inputs: 'port', description: 'Start local Animatic Studio JSON-Patch transaction server.' },
  { name: 'localize_scene', category: 'Pipeline & Publish', inputs: 'to, from, translations, targetLufs', description: 'Unattended multi-language localize, re-voice, realign & QA.' },
  { name: 'batch_run', category: 'Pipeline & Publish', inputs: 'template, rows, workers, seed', description: 'Journaled resumable batch renderer with manifest verification.' },
  { name: 'render_farm', category: 'Pipeline & Publish', inputs: 'outDir, cacheDir, workers, crf', description: 'GOP-aligned parallel range render farm with MD5 stitch.' },
  { name: 'publish_plan', category: 'Pipeline & Publish', inputs: 'profile, title, hashtags, lang', description: 'Dry-run publish pack: metadata, chapters, ranked thumbnails, A/B.' },
  { name: 'review_gate', category: 'Collab & Studio', inputs: 'comments, minScore, maxErrors', description: 'Approval gate checking score threshold & open comment patches.', runnable: true },
  { name: 'semantic_merge', category: 'Collab & Studio', inputs: 'base, ours, theirs, apply', description: 'Three-way semantic merge by node id + track time overlap.' },
  // v4 look & craft tools (scene v3 lights/lens/filters + P3 textures/line/overlap):
  { name: 'add_light', category: 'Scene & Core', inputs: 'id, kind, x, y, color, intensity, radius, spread, direction, softness, mode', description: 'Add a scene v3 light node (ambient/point/spot) with animatable position/intensity/radius/color.' },
  { name: 'set_camera_lens', category: 'Scene & Core', inputs: 'camera, vignette, dof, focusY, focusRange, bloom, bloomRadius, clear', description: 'Set camera lens effects: vignette, depth-of-field blur with focus band and bloom.' },
  { name: 'style_node', category: 'Scene & Core', inputs: 'id, blendMode, filter, mask, fillGradient, clear', description: 'Apply scene v3 look properties (blend, filter, mask, fillGradient) to one node.' },
  { name: 'set_texture', category: 'QA & Perception', inputs: 'kind, opacity, strength, scale, seed, blend, color, angle, density, clear', description: 'Set deterministic procedural texture overlay (paper/canvas/halftone/watercolor/grunge/scanlines).', runnable: true },
  { name: 'set_line_style', category: 'QA & Perception', inputs: 'weight, taper, roughness, ink, seed, clear', description: 'Set craft line polish: stroke weight, open-path taper, roughness and ink override.', runnable: true },
  { name: 'polish_overlap', category: 'Motion & Acting', inputs: 'omega, damping, lag, suffix, fps', description: 'Apply damped-spring motion overlap/follow-through polish to scalar rotation tracks.' },
  // Studio-grade & Character v2 tools on main repo:
  { name: 'score_studio_grade', category: 'QA & Perception', inputs: 'scene, path, times, critic, lint', description: 'Deterministic Studio Grade Score (SGS 0–100) with 9 weighted subscores and suggestions.', runnable: true },
  { name: 'list_character_looks', category: 'Scene & Core', inputs: '—', description: 'List Studio Character v2 catalog: 8 curated looks plus outfit/hair/accessory options.', runnable: true },
  { name: 'apply_character_look', category: 'Scene & Core', inputs: 'character, look, outfit, hairStyle, accessories, hands, gloves, face, palette, height', description: 'Restyle a character with a curated studio look or part patch while keeping tracks.' },
  // The 7 new Part-Kit Character & 2.5D Scene Studio tools added on main repo (90 tools total):
  { name: 'list_part_catalog', category: 'Scene & Core', inputs: '—', description: 'List Part-Kit catalog: head/nose/mouth/hand/leg enums, 12 character templates, 12 angles, 4 backdrops.', runnable: true },
  { name: 'add_part_character', category: 'Scene & Core', inputs: 'id, template, spec, x, y, depth, flipX, head, mouth, hand, leg', description: 'Add a Part-Kit character (from 12 templates + overrides) with 5-finger/mitten rig.' },
  { name: 'edit_character_parts', category: 'Scene & Core', inputs: 'character, head, mouth, hand, leg, outfit, accessories, palette', description: 'Deeply rebuild head/mouth/hand/leg/outfit/accessories/parts in place while keeping transforms & tracks.' },
  { name: 'set_scene_angle', category: 'Scene & Core', inputs: 'angle, zoom, yaw, pitch, focal, turnHeads', description: 'Apply one of 12 cinematic angle presets and enable 2.5D perspective projection.', runnable: true },
  { name: 'animate_depth_move', category: 'Motion & Acting', inputs: 'character, toX, toDepth, fromX, fromDepth, at, duration, withWalkCycle', description: 'Animate character walking through 2.5D depth with perspective scaling & walk cycle.' },
  { name: 'set_head_angle', category: 'Motion & Acting', inputs: 'character, yaw, pitch, fromYaw, at, duration', description: 'Animate 2.5D head yaw (-1..1) & pitch (-1..1) with spherical feature foreshortening.', runnable: true },
  { name: 'create_part_scene', category: 'Pipeline & Publish', inputs: 'name, backdrop, angle, aspect, title, subtitle, duration, seed, cast, lines, replace', description: 'One-call multiplane 2.5D scene creation with Part-Kit cast, depth backdrops & Bangla lip-sync.' },
];
