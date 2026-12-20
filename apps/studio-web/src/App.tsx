import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActionType, BangladeshiPresetId, PatchOp, SceneDocument, TemplateId } from './engine/types';
import { buildCharacterFromPreset, createTemplateScene } from './engine/templates';
import { evaluateFrame, lintScene } from './engine/evaluator';
import { generateVisemeTimeline } from './engine/lipsync';
import { generateContactSheetDataUrl } from './engine/renderer';
import { TopBar, type ViewTab } from './components/TopBar';
import { StudioView } from './components/StudioView';
import { ToolsConsoleView } from './components/ToolsConsoleView';
import { MotionNLView } from './components/MotionNLView';
import { RepoDocsView } from './components/RepoDocsView';
import { CloneModal } from './components/CloneModal';
import MainRepoBuildView from './components/MainRepoBuildView';

function timeStamp() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('main-repo');
  const [cloneOpen, setCloneOpen] = useState(false);

  // Versioned scene state with Undo/Redo stacks & RFC 6902 patch log
  const [scene, setScene] = useState<SceneDocument>(() => createTemplateScene('bangladesh-starter'));
  const [undoStack, setUndoStack] = useState<SceneDocument[]>([]);
  const [redoStack, setRedoStack] = useState<SceneDocument[]>([]);
  const [patchLog, setPatchLog] = useState<PatchOp[]>([]);

  // Playback transport state
  const [currentTime, setCurrentTime] = useState(1.25);
  const [isPlaying, setIsPlaying] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keyboard Spacebar play/pause convenience
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Deterministic playback RAF loop
  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        return next > scene.duration ? 0 : next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, scene.duration]);

  // Pure FrameState evaluation & QA scoring
  const frameState = useMemo(() => evaluateFrame(scene, currentTime), [scene, currentTime]);
  const qaReport = useMemo(() => lintScene(scene), [scene]);

  const updateScene = useCallback(
    (
      updater: (prev: SceneDocument) => SceneDocument,
      patchMeta?: { op: PatchOp['op']; path: string; value: unknown; reason: string }
    ) => {
      setScene((prev) => {
        const next = updater(prev);
        if (patchMeta) {
          setUndoStack((u) => [...u.slice(-24), prev]);
          setRedoStack([]);
          setPatchLog((log) => [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: timeStamp(),
              op: patchMeta.op,
              path: patchMeta.path,
              value: patchMeta.value,
              reason: patchMeta.reason,
            },
            ...log.slice(0, 39),
          ]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = () => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const prev = u[u.length - 1];
      setRedoStack((r) => [...r, scene]);
      setScene(prev);
      return u.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, scene]);
      setScene(next);
      return r.slice(0, -1);
    });
  };

  const handleTemplateChange = (id: TemplateId) => {
    const next = createTemplateScene(id, scene.style.visemeSet);
    setUndoStack((u) => [...u.slice(-24), scene]);
    setRedoStack([]);
    setScene(next);
    setCurrentTime(0.6);
    setIsPlaying(true);
    setPatchLog((log) => [
      { id: `${Date.now()}`, timestamp: timeStamp(), op: 'replace', path: '/templateId', value: id, reason: `Load template ${id}` },
      ...log.slice(0, 39),
    ]);
  };

  const handleAddCharacter = (preset: BangladeshiPresetId) => {
    const count = scene.characters.length;
    const newId = `${preset.split('-')[0]}-${count + 1}`;
    const xPos = Math.max(150, Math.min(scene.width - 150, 260 + count * 175));
    const char = buildCharacterFromPreset(newId, preset, xPos, scene.aspect === '9:16' ? 960 : 590, count % 2 === 0 ? 1 : -1);
    updateScene(
      (prev) => ({ ...prev, characters: [...prev.characters, char] }),
      { op: 'add', path: `/characters/${newId}`, value: preset, reason: `Add preset ${preset}` }
    );
  };

  const handleAddDialogueLine = (characterId: string, text: string) => {
    const lastEnd = scene.dialogue.reduce((acc, d) => Math.max(acc, d.start + d.duration), 0.35);
    const start = Number((lastEnd + 0.35).toFixed(2));
    const isBn = /[\u0980-\u09FF]/.test(text);
    const { events, duration } = generateVisemeTimeline(text, start, scene.style.visemeSet);
    const lineId = `d-${scene.dialogue.length + 1}`;
    const newLine = {
      id: lineId,
      characterId,
      text,
      start,
      duration: Number(duration.toFixed(2)),
      lang: (isBn ? 'bn' : 'en') as 'bn' | 'en',
      emotion: 'happy' as const,
      events,
    };
    updateScene(
      (prev) => ({
        ...prev,
        dialogue: [...prev.dialogue, newLine],
        duration: Math.max(prev.duration, Number((start + duration + 0.8).toFixed(2))),
      }),
      { op: 'add', path: `/dialogue/${lineId}`, value: text, reason: 'Align & append dialogue' }
    );
    setCurrentTime(start + 0.05);
  };

  const handleTriggerAction = (characterId: string, action: ActionType) => {
    const start = Number(currentTime.toFixed(2));
    const duration = action === 'dance' ? 2.4 : 1.8;
    const clip = { id: `act-${Date.now()}`, characterId, action, start, duration };
    updateScene(
      (prev) => ({
        ...prev,
        actions: [...prev.actions.filter((a) => !(a.characterId === characterId && Math.abs(a.start - start) < 0.8)), clip],
      }),
      { op: 'add', path: `/actions/${characterId}`, value: action, reason: `Trigger ${action}` }
    );
    setIsPlaying(true);
  };

  const handleStepFrame = (delta: number) => {
    setIsPlaying(false);
    setCurrentTime((t) => {
      const next = t + delta / scene.fps;
      return Math.max(0, Math.min(scene.duration, next));
    });
  };

  const triggerDownload = (href: string, filename: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    triggerDownload(canvas.toDataURL('image/png'), `${scene.name}-f${frameState.frame}-${frameState.hash.slice(0, 8)}.png`);
  };

  const handleExportContactSheet = () => {
    const url = generateContactSheetDataUrl(scene, 3, 2);
    triggerDownload(url, `${scene.name}-contact-sheet.png`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${scene.name}-scene.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0c1215] text-[#e6eff0] overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        templateId={scene.templateId}
        onTemplateChange={handleTemplateChange}
        frameHash={frameState.hash}
        onOpenClone={() => setCloneOpen(true)}
        onExportPng={handleExportPng}
        onExportContactSheet={handleExportContactSheet}
        onExportJson={handleExportJson}
      />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        {activeTab === 'main-repo' && <MainRepoBuildView />}
        {activeTab === 'studio' && (
          <StudioView
            scene={scene}
            frameState={frameState}
            qaReport={qaReport}
            currentTime={currentTime}
            isPlaying={isPlaying}
            soundEnabled={soundEnabled}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            patchLog={patchLog}
            canvasRef={canvasRef}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeek={(t) => setCurrentTime(Math.max(0, Math.min(scene.duration, t)))}
            onStepFrame={handleStepFrame}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onUpdateScene={updateScene}
            onAddCharacter={handleAddCharacter}
            onAddDialogueLine={handleAddDialogueLine}
            onTriggerAction={handleTriggerAction}
          />
        )}

        {activeTab === 'tools' && (
          <ToolsConsoleView
            scene={scene}
            currentTime={currentTime}
            onApplyMutation={(mut, label) =>
              updateScene(mut, { op: 'replace', path: '/scene', value: label, reason: `Executed ${label}` })
            }
          />
        )}

        {activeTab === 'motion-nl' && (
          <MotionNLView
            scene={scene}
            onApplyPlan={(newActions, prompt) => {
              const maxEnd = newActions.reduce((acc, a) => Math.max(acc, a.start + a.duration), scene.duration);
              updateScene(
                (prev) => ({ ...prev, actions: newActions, duration: Math.max(prev.duration, Number((maxEnd + 0.5).toFixed(2))) }),
                { op: 'replace', path: '/actions', value: `${newActions.length} compiled clips`, reason: `plan_motion: ${prompt.slice(0, 32)}` }
              );
              setCurrentTime(0);
              setIsPlaying(true);
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'repo' && <RepoDocsView />}
      </main>

      <CloneModal open={cloneOpen} onClose={() => setCloneOpen(false)} />
    </div>
  );
}

export default App;
