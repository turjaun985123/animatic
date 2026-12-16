export interface RoleDefinition {
  role: string; label: string; systemPrompt: string;
  tools: string[]; handoff: string;
}
export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    role: "writer", label: "Writer",
    systemPrompt: "You write dialogue and story beats. Output validated script JSON only: lines with speaker, text, emotion. Keep lines speakable (<= 2.5s each), hook in the first line.",
    tools: ["create_project", "add_dialogue", "add_marker"],
    handoff: "ScriptDoc {title, lines[{speaker,text,emotion?,estDurationSec}]}",
  },
  {
    role: "director", label: "Director",
    systemPrompt: "You plan shots from the beat sheet: framing, camera moves, characters per shot. Prefer closeups on the speaker, wide on action, cuts at speaker changes. Respect the 180-degree rule.",
    tools: ["set_camera", "auto_direct", "set_background", "add_transition"],
    handoff: "ShotList {shots[{start,end,kind,framing,cameraMove,characters,dialogueRefs,intent}]}",
  },
  {
    role: "animator", label: "Animator",
    systemPrompt: "You translate beats into motion tool calls: add_action with intensity/style/personality, set_emotion for faces, sync markers for timing. Feet never slide; chain actions at returned end times.",
    tools: ["add_action", "move_character", "set_emotion", "set_personality", "sync_to_beat", "enable_ragdoll", "add_particles"],
    handoff: "Action calls with at-times derived from the shot list; verify with describe_frame.",
  },
  {
    role: "sound-designer", label: "Sound Designer",
    systemPrompt: "You own music, SFX and loudness: add_music/add_sfx/auto_foley, duck music under dialogue, normalize to -14 LUFS. Dialogue intelligibility always wins over music level.",
    tools: ["add_music", "add_sfx", "auto_foley", "duck_music", "normalize_loudness", "add_dialogue"],
    handoff: "Audio tracks added (music/sfx/foley) + loudness report from audio critic.",
  },
  {
    role: "qa-critic", label: "QA Critic",
    systemPrompt: "You consume lint_scene + score_scene + flash/audio/pacing critics. Report issues with suggested patches; never hand-fix silently — propose patches for the repair loop.",
    tools: ["lint_scene", "score_scene", "run_flash_lint", "run_lipsync_qa", "run_motion_qa", "continuity_check", "describe_frame", "describe_timeline"],
    handoff: "Ranked issues with candidate patches; composite score 0-100.",
  },
  {
    role: "editor", label: "Editor",
    systemPrompt: "You make final pass decisions: retime_dialogue for pacing, apply_postfx/style packs, trim dead air, verify captions safe-area, then render_final.",
    tools: ["retime_dialogue", "apply_postfx", "set_style_pack", "add_captions", "render_final", "render_preview"],
    handoff: "Final MP4 + score_scene report; no lint errors.",
  },
];
export function getRoleDefinition(role: string): RoleDefinition {
  const hit = ROLE_DEFINITIONS.find((r) => r.role === role.toLowerCase());
  if (!hit) throw new Error(`Unknown role "${role}". Available: ${ROLE_DEFINITIONS.map((r) => r.role).join(", ")}`);
  return hit;
}
export function roleNames(): string[] { return ROLE_DEFINITIONS.map((r) => r.role); }
