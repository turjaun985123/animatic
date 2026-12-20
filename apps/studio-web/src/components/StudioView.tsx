import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
  Bone,
  Frame,
  Eye,
  Users,
  Mic,
  Palette,
  FileCode2,
  Undo2,
  Redo2,
  Plus,
  RotateCcw,
  Camera,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import type {
  ActionType,
  BangladeshiPresetId,
  EmotionType,
  FrameState,
  PatchOp,
  QAReport,
  SceneDocument,
  StylePackId,
} from '../engine/types';
import { renderFrame } from '../engine/renderer';
import { ACTIONS_LIST, BANGLADESHI_PRESETS, EMOTIONS_LIST, STYLE_PACKS } from '../data/repoData';
import { playFormantLine } from '../engine/lipsync';
import { Timeline } from './Timeline';

type InspectorTab = 'cast' | 'lipsync' | 'style' | 'patch';

interface StudioViewProps {
  scene: SceneDocument;
  frameState: FrameState;
  qaReport: QAReport;
  currentTime: number;
  isPlaying: boolean;
  soundEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  patchLog: PatchOp[];
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onStepFrame: (delta: number) => void;
  onToggleSound: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateScene: (updater: (prev: SceneDocument) => SceneDocument, patchMeta?: { op: PatchOp['op']; path: string; value: unknown; reason: string }) => void;
  onAddCharacter: (preset: BangladeshiPresetId) => void;
  onAddDialogueLine: (characterId: string, text: string) => void;
  onTriggerAction: (characterId: string, action: ActionType) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  scene,
  frameState,
  qaReport,
  currentTime,
  isPlaying,
  soundEnabled,
  canUndo,
  canRedo,
  patchLog,
  canvasRef,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleSound,
  onUndo,
  onRedo,
  onUpdateScene,
  onAddCharacter,
  onAddDialogueLine,
  onTriggerAction,
}) => {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('cast');
  const [selectedCharId, setSelectedCharId] = useState<string>(scene.characters[1]?.id ?? scene.characters[0]?.id ?? '');
  const [showRig, setShowRig] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [showHud, setShowHud] = useState(true);
  const [newLineText, setNewLineText] = useState('আজকে আমরা নতুন অ্যানিমেশন বানাবো!');
  const [newLineSpeaker, setNewLineSpeaker] = useState<string>(scene.characters[0]?.id ?? 'haripada');
  const lastPlayedLineRef = useRef<string | null>(null);

  // Keep selectedCharId valid when template changes
  useEffect(() => {
    if (!scene.characters.some((c) => c.id === selectedCharId)) {
      setSelectedCharId(scene.characters[0]?.id ?? '');
    }
    if (!scene.characters.some((c) => c.id === newLineSpeaker)) {
      setNewLineSpeaker(scene.characters[0]?.id ?? '');
    }
  }, [scene.characters, selectedCharId, newLineSpeaker]);

  // Draw live deterministic frame onto HTML5 canvas whenever scene/frameState/overlays change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== scene.width || canvas.height !== scene.height) {
      canvas.width = scene.width;
      canvas.height = scene.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrame(ctx, scene, frameState, { showRig, showSafeAreas, showHud });
  }, [canvasRef, scene, frameState, showRig, showSafeAreas, showHud]);

  // Trigger offline Web Audio formant synthesis on active dialogue change during playback
  useEffect(() => {
    if (!isPlaying || !soundEnabled) {
      lastPlayedLineRef.current = null;
      return;
    }
    const active = frameState.activeDialogue;
    if (active && active.id !== lastPlayedLineRef.current) {
      lastPlayedLineRef.current = active.id;
      const speaker = scene.characters.find((c) => c.id === active.characterId);
      playFormantLine(active.events, speaker?.pitch ?? 150, Math.max(0, currentTime - active.start));
    } else if (!active) {
      lastPlayedLineRef.current = null;
    }
  }, [isPlaying, soundEnabled, frameState.activeDialogue, scene.characters, currentTime]);

  const selectedChar = scene.characters.find((c) => c.id === selectedCharId) ?? scene.characters[0];
  const selectedPose = selectedChar ? frameState.characters[selectedChar.id] : null;

  const handleJumpMarker = (markerId: string) => {
    const m = scene.markers.find((mk) => mk.id === markerId);
    if (!m) return;
    onSeek(m.t);
    if (m.camera && !scene.style.autoCut) {
      onUpdateScene(
        (prev) => ({ ...prev, camera: { x: m.camera!.x, y: m.camera!.y, zoom: m.camera!.zoom, rot: m.camera!.rot ?? 0 } }),
        { op: 'replace', path: '/camera', value: m.camera, reason: `Jump to marker ${m.name}` }
      );
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left/Center: Canvas Stage + Transport + Timeline */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0c1215]">
        {/* Stage Canvas Container */}
        <div className="flex-1 relative flex items-center justify-center p-3 sm:p-5 overflow-hidden bg-[radial-gradient(#1b2a30_1px,transparent_1px)] [background-size:22px_22px]">
          <div
            className={`relative rounded-lg overflow-hidden shadow-2xl border border-[#253a42] bg-[#0a0f12] flex items-center justify-center ${
              scene.aspect === '9:16' ? 'h-full max-h-[540px] aspect-[9/16]' : 'w-full max-w-[920px] aspect-video'
            }`}
          >
            <canvas ref={canvasRef} className="w-full h-full block object-contain" />
          </div>

          {/* Floating Stage Overlay Toggles */}
          <div className="absolute top-3 right-3 flex items-center gap-1 bg-[#10181c]/90 backdrop-blur border border-[#223238] rounded-md p-1">
            <button
              onClick={() => setShowRig((v) => !v)}
              title="Toggle Rig Skeleton Overlay"
              className={`px-2 py-1 rounded text-[10.5px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                showRig ? 'bg-[#f29c4b] text-[#0c1215] font-semibold' : 'text-[#8ea5ab] hover:text-[#e6eff0]'
              }`}
            >
              <Bone className="w-3 h-3" />
              Rig
            </button>
            <button
              onClick={() => setShowSafeAreas((v) => !v)}
              title="Toggle Safe Area Margins"
              className={`px-2 py-1 rounded text-[10.5px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                showSafeAreas ? 'bg-[#1d9a9c] text-[#0c1215] font-semibold' : 'text-[#8ea5ab] hover:text-[#e6eff0]'
              }`}
            >
              <Frame className="w-3 h-3" />
              Safe
            </button>
            <button
              onClick={() => setShowHud((v) => !v)}
              title="Toggle Hash HUD"
              className={`px-2 py-1 rounded text-[10.5px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
                showHud ? 'bg-[#253a42] text-[#79c7bd]' : 'text-[#8ea5ab] hover:text-[#e6eff0]'
              }`}
            >
              <Eye className="w-3 h-3" />
              HUD
            </button>
          </div>
        </div>

        {/* Transport Control Bar */}
        <div className="h-11 px-3 bg-[#121b20] border-t border-[#223238] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onSeek(0)}
              title="Restart"
              className="p-1.5 rounded hover:bg-[#1e2d34] text-[#9bb2b8] hover:text-[#e6eff0] cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onStepFrame(-1)}
              title="Previous Frame"
              className="p-1.5 rounded hover:bg-[#1e2d34] text-[#9bb2b8] hover:text-[#e6eff0] cursor-pointer"
            >
              <StepBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onTogglePlay}
              className="px-3 py-1 rounded-md bg-[#f29c4b] hover:bg-[#ffab5c] text-[#0c1215] font-semibold text-[12px] flex items-center gap-1.5 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              onClick={() => onStepFrame(1)}
              title="Next Frame"
              className="p-1.5 rounded hover:bg-[#1e2d34] text-[#9bb2b8] hover:text-[#e6eff0] cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onToggleSound}
              title={soundEnabled ? 'Mute local formant synth' : 'Enable local formant synth'}
              className={`ml-1 p-1.5 rounded border text-[11px] font-mono flex items-center gap-1 cursor-pointer ${
                soundEnabled
                  ? 'bg-[#173539] border-[#2e666d] text-[#79c7bd]'
                  : 'bg-[#141f24] border-[#223238] text-[#6d858c]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11.5px] text-[#cfe0e2]">
            <span>
              <span className="text-[#ffd166]">{currentTime.toFixed(2)}s</span>
              <span className="text-[#698087]"> / {scene.duration.toFixed(2)}s</span>
            </span>
            <span className="hidden sm:inline text-[#7c949b]">f#{frameState.frame}</span>
            <span className="hidden md:inline text-[#79c7bd]">{scene.fps}fps</span>
            <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-[#18252b] text-[10px] border border-[#23353c] text-[#9bb2b8]">
              seed:{scene.seed}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() =>
                onUpdateScene(
                  (prev) => ({ ...prev, style: { ...prev.style, autoCut: !prev.style.autoCut } }),
                  { op: 'replace', path: '/style/autoCut', value: !scene.style.autoCut, reason: 'Toggle auto-director camera cuts' }
                )
              }
              className={`px-2 py-1 rounded text-[10.5px] font-mono flex items-center gap-1 border cursor-pointer transition-colors ${
                scene.style.autoCut
                  ? 'bg-[#1d9a9c]/25 border-[#79c7bd]/60 text-[#79c7bd]'
                  : 'bg-[#162126] border-[#24363d] text-[#8ea5ab] hover:text-[#e6eff0]'
              }`}
            >
              <Camera className="w-3 h-3" />
              <span className="hidden sm:inline">Auto-Cut</span>
            </button>
            <button
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo RFC 6902 patch"
              className="p-1.5 rounded hover:bg-[#1e2d34] text-[#9bb2b8] disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo RFC 6902 patch"
              className="p-1.5 rounded hover:bg-[#1e2d34] text-[#9bb2b8] disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Multi-Track Scrubbable Timeline */}
        <Timeline
          scene={scene}
          currentTime={currentTime}
          onSeek={onSeek}
          onJumpMarker={handleJumpMarker}
        />
      </div>

      {/* Right Inspector Panel */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-[#121a1e] border-t lg:border-t-0 lg:border-l border-[#223238] flex flex-col min-h-0">
        {/* Inspector Tabs */}
        <div className="grid grid-cols-4 border-b border-[#223238] bg-[#0f161a] shrink-0">
          {[
            { id: 'cast' as const, label: 'Cast', icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'lipsync' as const, label: 'Lip-Sync', icon: <Mic className="w-3.5 h-3.5" /> },
            { id: 'style' as const, label: 'Style', icon: <Palette className="w-3.5 h-3.5" /> },
            { id: 'patch' as const, label: 'QA/Patch', icon: <FileCode2 className="w-3.5 h-3.5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setInspectorTab(tab.id)}
              className={`py-2.5 text-[11px] font-medium flex flex-col items-center gap-1 border-b-2 transition-colors cursor-pointer ${
                inspectorTab === tab.id
                  ? 'border-[#f29c4b] text-[#ffd166] bg-[#142026]'
                  : 'border-transparent text-[#8ea5ab] hover:text-[#dce7e8]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Inspector Content */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* TAB: CAST & ACTING */}
          {inspectorTab === 'cast' && (
            <>
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#7c949b]">Active Cast</div>
                <div className="space-y-1.5">
                  {scene.characters.map((c) => {
                    const isSel = c.id === selectedChar?.id;
                    const pose = frameState.characters[c.id];
                    return (
                      <button
                        key={c.id}
                        onClick={() => setSelectedCharId(c.id)}
                        className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                          isSel
                            ? 'bg-[#1a2a31] border-[#1d9a9c] text-[#e6eff0]'
                            : 'bg-[#0e1518] border-[#1f2e34] text-[#9bb2b8] hover:border-[#2e444d]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                            style={{ backgroundColor: c.colors.shirt }}
                          />
                          <div>
                            <div className="text-[12px] font-semibold leading-tight">{c.name}</div>
                            <div className="text-[10px] font-mono text-[#7c949b]">
                              {c.preset} · {pose?.activeAction ?? 'idle'}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#142024] text-[#ffd166]">
                          {pose?.mouth.viseme ?? 'REST'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedChar && (
                <>
                  {/* Quick Action Trigger */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#7c949b]">
                        Trigger Action ({selectedChar.id})
                      </span>
                      <span className="text-[10px] font-mono text-[#79c7bd]">@{currentTime.toFixed(1)}s</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {ACTIONS_LIST.slice(0, 12).map((act) => (
                        <button
                          key={act}
                          onClick={() => onTriggerAction(selectedChar.id, act)}
                          className="px-2 py-1 rounded text-[11px] font-mono bg-[#162228] hover:bg-[#f29c4b] hover:text-[#0c1215] border border-[#24363d] text-[#c7dadc] transition-colors cursor-pointer"
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Emotion / AU Selector */}
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#7c949b]">
                      Emotion (Face v3 · 25 AUs)
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {EMOTIONS_LIST.map((em) => (
                        <button
                          key={em}
                          onClick={() =>
                            onUpdateScene(
                              (prev) => ({
                                ...prev,
                                characters: prev.characters.map((ch) =>
                                  ch.id === selectedChar.id ? { ...ch, emotion: em as EmotionType } : ch
                                ),
                              }),
                              { op: 'replace', path: `/characters/${selectedChar.id}/emotion`, value: em, reason: `Set emotion ${em}` }
                            )
                          }
                          className={`py-1 rounded text-[10.5px] font-mono border capitalize cursor-pointer transition-colors ${
                            selectedChar.emotion === em
                              ? 'bg-[#1d9a9c] text-[#0c1215] border-[#79c7bd] font-semibold'
                              : 'bg-[#0e1518] border-[#1f2e34] text-[#9bb2b8] hover:text-[#e6eff0]'
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Transform X position */}
                  <div className="space-y-2 p-2.5 rounded-lg bg-[#0d1417] border border-[#1d2b30]">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-[#8ea5ab]">X Position</span>
                      <span className="text-[#ffd166]">{Math.round(selectedChar.x)}px</span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={scene.width - 100}
                      value={selectedChar.x}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateScene(
                          (prev) => ({
                            ...prev,
                            characters: prev.characters.map((ch) => (ch.id === selectedChar.id ? { ...ch, x: val } : ch)),
                          }),
                          undefined
                        );
                      }}
                      className="w-full studio-range"
                    />
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] font-mono text-[#8ea5ab]">Facing</span>
                      <button
                        onClick={() =>
                          onUpdateScene(
                            (prev) => ({
                              ...prev,
                              characters: prev.characters.map((ch) =>
                                ch.id === selectedChar.id ? { ...ch, facing: ch.facing === 1 ? -1 : 1 } : ch
                              ),
                            }),
                            { op: 'replace', path: `/characters/${selectedChar.id}/facing`, value: selectedChar.facing * -1, reason: 'Flip character facing' }
                          )
                        }
                        className="px-2 py-0.5 rounded bg-[#18252b] border border-[#263840] text-[10.5px] font-mono text-[#79c7bd] flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {selectedChar.facing === 1 ? 'Right (+1)' : 'Left (-1)'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Add Bangladeshi Preset */}
              <div className="space-y-1.5 pt-2 border-t border-[#1d2b30]">
                <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#7c949b]">Add Preset Character</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {BANGLADESHI_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => onAddCharacter(p.id)}
                      className="p-2 rounded-md bg-[#0e1518] hover:bg-[#19282e] border border-[#203036] text-left flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.swatch }} />
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[#dce7e8] truncate">{p.name}</div>
                        <div className="text-[9.5px] text-[#7c949b] truncate">{p.role}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* TAB: LIP-SYNC */}
          {inspectorTab === 'lipsync' && (
            <>
              {/* Viseme Set Toggle */}
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#0d1417] border border-[#1d2b30]">
                <div>
                  <div className="text-[11.5px] font-medium text-[#dce7e8]">Viseme Set</div>
                  <div className="text-[10px] font-mono text-[#7c949b]">packages/assets/mouths.ts</div>
                </div>
                <div className="flex bg-[#162228] p-0.5 rounded border border-[#24363d]">
                  {(['vis9', 'vis15'] as const).map((vs) => (
                    <button
                      key={vs}
                      onClick={() =>
                        onUpdateScene(
                          (prev) => ({ ...prev, style: { ...prev.style, visemeSet: vs } }),
                          { op: 'replace', path: '/style/visemeSet', value: vs, reason: `Switch viseme set to ${vs}` }
                        )
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                        scene.style.visemeSet === vs ? 'bg-[#f29c4b] text-[#0c1215] font-semibold' : 'text-[#8ea5ab]'
                      }`}
                    >
                      {vs}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Mouth Telemetry */}
              {selectedPose && (
                <div className="p-2.5 rounded-lg bg-[#0d1417] border border-[#1d2b30] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-mono uppercase text-[#7c949b]">Live Mouth · {selectedChar?.id}</span>
                    <span className="text-[12px] font-mono font-bold text-[#ffd166]">{selectedPose.mouth.viseme}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px] font-mono">
                    <div>
                      <div className="flex justify-between text-[#8ea5ab]">
                        <span>jawOpen</span>
                        <span>{selectedPose.mouth.openH.toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 bg-[#1b292f] rounded-full overflow-hidden mt-0.5">
                        <div className="h-full bg-[#f29c4b]" style={{ width: `${selectedPose.mouth.openH * 100}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[#8ea5ab]">
                        <span>widthMul</span>
                        <span>{selectedPose.mouth.widthMul.toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 bg-[#1b292f] rounded-full overflow-hidden mt-0.5">
                        <div className="h-full bg-[#79c7bd]" style={{ width: `${selectedPose.mouth.widthMul * 100}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[#8ea5ab]">
                        <span>round</span>
                        <span>{selectedPose.mouth.round.toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 bg-[#1b292f] rounded-full overflow-hidden mt-0.5">
                        <div className="h-full bg-[#ffd166]" style={{ width: `${selectedPose.mouth.round * 100}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[#8ea5ab]">
                        <span>teeth</span>
                        <span>{selectedPose.mouth.teeth.toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 bg-[#1b292f] rounded-full overflow-hidden mt-0.5">
                        <div className="h-full bg-[#e6eff0]" style={{ width: `${selectedPose.mouth.teeth * 100}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Add new Bangla / English Dialogue Line */}
              <div className="space-y-2 p-2.5 rounded-lg bg-[#142025] border border-[#22363e]">
                <div className="text-[10.5px] font-mono uppercase text-[#79c7bd]">Add Dialogue (Auto G2P Align)</div>
                <select
                  value={newLineSpeaker}
                  onChange={(e) => setNewLineSpeaker(e.target.value)}
                  className="w-full bg-[#0d1417] border border-[#23353c] rounded px-2 py-1 text-[11.5px] font-mono text-[#e6eff0]"
                >
                  {scene.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pitch}Hz)
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={newLineText}
                  onChange={(e) => setNewLineText(e.target.value)}
                  placeholder="Type Bengali or English dialogue..."
                  className="w-full bg-[#0d1417] border border-[#23353c] rounded px-2 py-1.5 text-[12px] font-bn text-[#f8f5ec] focus:outline-none focus:border-[#1d9a9c] resize-none"
                />
                <button
                  onClick={() => {
                    if (newLineText.trim()) {
                      onAddDialogueLine(newLineSpeaker, newLineText.trim());
                      setNewLineText('');
                    }
                  }}
                  className="w-full py-1.5 rounded bg-[#1d9a9c] hover:bg-[#23b1b3] text-[#0c1215] font-semibold text-[11.5px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Align & Append Line
                </button>
              </div>

              {/* Dialogue Lines List */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-mono uppercase text-[#7c949b]">
                  Aligned Lines ({scene.dialogue.length})
                </div>
                {scene.dialogue.map((d) => {
                  const active = currentTime >= d.start && currentTime <= d.start + d.duration;
                  return (
                    <button
                      key={d.id}
                      onClick={() => onSeek(d.start + 0.05)}
                      className={`w-full p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#17363a] border-[#79c7bd]'
                          : 'bg-[#0d1417] border-[#1f2e34] hover:border-[#2c424b]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#ffd166]">
                        <span>{d.characterId}</span>
                        <span className="text-[#8ea5ab]">
                          {d.start.toFixed(2)}s · {d.events.length} visemes
                        </span>
                      </div>
                      <div className="text-[12.5px] font-bn text-[#f4efe4] mt-0.5">{d.text}</div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* TAB: STYLE PACKS & POST-FX */}
          {inspectorTab === 'style' && (
            <>
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-mono uppercase text-[#7c949b]">Style Packs (assets/stylePacks.ts)</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_PACKS.map((p) => {
                    const active = scene.style.pack === p.id;
                    return (
                      <button
                        key={p.id}
                        onClick={() =>
                          onUpdateScene(
                            (prev) => ({
                              ...prev,
                              style: {
                                ...prev.style,
                                pack: p.id as StylePackId,
                                grain: p.grain,
                                lineBoil: p.lineBoil,
                                stepped: p.stepped,
                              },
                            }),
                            { op: 'replace', path: '/style/pack', value: p.id, reason: `Apply style pack "${p.id}"` }
                          )
                        }
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[#192c32] border-[#f29c4b] text-[#ffd166]'
                            : 'bg-[#0d1417] border-[#1f2e34] text-[#b4c8cc] hover:border-[#2c424b]'
                        }`}
                      >
                        <div className="text-[11.5px] font-semibold">{p.label}</div>
                        <div className="text-[9.5px] font-mono text-[#7c949b] mt-0.5">
                          on {p.stepped}s · boil {p.lineBoil}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 p-3 rounded-lg bg-[#0d1417] border border-[#1d2b30]">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-[#8ea5ab]">Film Grain</span>
                    <span className="text-[#79c7bd]">{scene.style.grain.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.25}
                    step={0.01}
                    value={scene.style.grain}
                    onChange={(e) =>
                      onUpdateScene((prev) => ({ ...prev, style: { ...prev.style, grain: Number(e.target.value) } }))
                    }
                    className="w-full studio-range"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-[#8ea5ab]">Line Boil</span>
                    <span className="text-[#79c7bd]">{scene.style.lineBoil.toFixed(1)}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3.5}
                    step={0.1}
                    value={scene.style.lineBoil}
                    onChange={(e) =>
                      onUpdateScene((prev) => ({ ...prev, style: { ...prev.style, lineBoil: Number(e.target.value) } }))
                    }
                    className="w-full studio-range"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-mono text-[#8ea5ab]">Stepped Timing</span>
                  <div className="flex gap-1">
                    {([1, 2, 3] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() =>
                          onUpdateScene(
                            (prev) => ({ ...prev, style: { ...prev.style, stepped: st } }),
                            { op: 'replace', path: '/style/stepped', value: st, reason: `Animate on ${st}s` }
                          )
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                          scene.style.stepped === st
                            ? 'bg-[#f29c4b] text-[#0c1215] border-[#ffd166] font-semibold'
                            : 'bg-[#152126] border-[#24363d] text-[#8ea5ab]'
                        }`}
                      >
                        {st}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-mono text-[#8ea5ab]">Burned-in Captions</span>
                  <button
                    onClick={() =>
                      onUpdateScene(
                        (prev) => ({ ...prev, style: { ...prev.style, captions: !prev.style.captions } }),
                        { op: 'replace', path: '/style/captions', value: !scene.style.captions, reason: 'Toggle burned-in captions' }
                      )
                    }
                    className={`px-2.5 py-0.5 rounded text-[10.5px] font-mono border cursor-pointer ${
                      scene.style.captions
                        ? 'bg-[#1d9a9c]/30 border-[#79c7bd] text-[#79c7bd]'
                        : 'bg-[#152126] border-[#24363d] text-[#8ea5ab]'
                    }`}
                  >
                    {scene.style.captions ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Camera Zoom & Seed Lock */}
              <div className="space-y-3 p-3 rounded-lg bg-[#0d1417] border border-[#1d2b30]">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-[#8ea5ab]">Camera Zoom</span>
                    <span className="text-[#ffd166]">{scene.camera.zoom.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.6}
                    step={0.05}
                    value={scene.camera.zoom}
                    onChange={(e) =>
                      onUpdateScene((prev) => ({ ...prev, camera: { ...prev.camera, zoom: Number(e.target.value) } }))
                    }
                    className="w-full studio-range"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-[#8ea5ab]">Deterministic Seed</span>
                  <input
                    type="number"
                    value={scene.seed}
                    onChange={(e) =>
                      onUpdateScene(
                        (prev) => ({ ...prev, seed: Number(e.target.value) || 1 }),
                        { op: 'replace', path: '/seed', value: Number(e.target.value) || 1, reason: 'Update PRNG seed' }
                      )
                    }
                    className="w-20 bg-[#142025] border border-[#24363d] rounded px-2 py-0.5 text-right font-mono text-[11.5px] text-[#ffd166]"
                  />
                </div>
              </div>
            </>
          )}

          {/* TAB: QA CRITIC & RFC 6902 PATCH LOG */}
          {inspectorTab === 'patch' && (
            <>
              <div className="p-3 rounded-lg bg-[#0d1417] border border-[#1d2b30] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10.5px] font-mono uppercase text-[#7c949b]">lint_scene Score</div>
                    <div className="text-[22px] font-mono font-bold text-[#ffd166] leading-tight">
                      {qaReport.score}
                      <span className="text-[12px] text-[#7c949b]"> / 100</span>
                    </div>
                  </div>
                  <div className="text-right text-[10.5px] font-mono">
                    <div className="text-[#79c7bd]">{qaReport.errors} errors</div>
                    <div className="text-[#f29c4b]">{qaReport.warnings} warns</div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {qaReport.issues.map((iss, i) => (
                    <div
                      key={i}
                      className={`p-2 rounded border text-[11px] leading-snug ${
                        iss.severity === 'error'
                          ? 'bg-[#361c1d] border-[#6e3133] text-[#f5c0c2]'
                          : iss.severity === 'warn'
                          ? 'bg-[#362819] border-[#6b4d2b] text-[#f5d5aa]'
                          : 'bg-[#12242a] border-[#21424c] text-[#b4d7dc]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-mono font-semibold text-[10px]">
                        {iss.severity === 'error' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : iss.severity === 'warn' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <Info className="w-3 h-3" />
                        )}
                        <span>{iss.code}</span>
                      </div>
                      <p className="mt-0.5">{iss.message}</p>
                    </div>
                  ))}
                  {qaReport.issues.length === 1 && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#79c7bd] font-mono pt-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Zero framing or motion errors</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10.5px] font-mono uppercase text-[#7c949b]">
                  RFC 6902 Transaction Log ({patchLog.length})
                </div>
                <div className="space-y-1 font-mono text-[10.5px]">
                  {patchLog.length === 0 ? (
                    <div className="p-2.5 rounded bg-[#0d1417] border border-[#1c2a30] text-[#6d858c]">
                      Make any edit in Cast, Lip-Sync, or Style to record validated JSON patches.
                    </div>
                  ) : (
                    patchLog.slice(0, 10).map((p) => (
                      <div key={p.id} className="p-2 rounded bg-[#0d1417] border border-[#1e2e35]">
                        <div className="flex justify-between text-[#79c7bd]">
                          <span>
                            {p.op} {p.path}
                          </span>
                          <span className="text-[#698087]">{p.timestamp}</span>
                        </div>
                        <div className="text-[#ffd166] truncate mt-0.5">→ {JSON.stringify(p.value)}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
