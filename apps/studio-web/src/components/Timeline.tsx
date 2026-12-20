import React, { useRef } from 'react';
import { Flag, MessageSquare, Activity } from 'lucide-react';
import type { SceneDocument } from '../engine/types';

interface TimelineProps {
  scene: SceneDocument;
  currentTime: number;
  onSeek: (t: number) => void;
  onJumpMarker: (markerId: string) => void;
}

export const Timeline: React.FC<TimelineProps> = ({ scene, currentTime, onSeek, onJumpMarker }) => {
  const trackAreaRef = useRef<HTMLDivElement>(null);

  const handleScrub = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(frac * scene.duration);
  };

  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / scene.duration) * 100))}%`;
  const widthPct = (dur: number) => `${Math.max(1.5, Math.min(100, (dur / scene.duration) * 100))}%`;

  const ticks = [];
  const step = scene.duration > 10 ? 2 : 1;
  for (let s = 0; s <= Math.ceil(scene.duration); s += step) {
    if (s <= scene.duration + 0.05) ticks.push(s);
  }

  return (
    <div className="bg-[#0f161a] border-t border-[#223238] flex flex-col select-none shrink-0">
      {/* Header row with markers */}
      <div className="flex border-b border-[#1c292f]">
        <div className="w-36 shrink-0 px-3 py-1.5 text-[10.5px] font-mono text-[#7c949b] uppercase tracking-wider border-r border-[#1c292f] flex items-center gap-1.5">
          <Flag className="w-3 h-3 text-[#f29c4b]" />
          <span>Markers</span>
        </div>
        <div
          ref={trackAreaRef}
          className="relative flex-1 h-7 bg-[#0c1215] cursor-ew-resize overflow-hidden"
          onMouseDown={(e) => {
            handleScrub(e.clientX);
            const move = (ev: MouseEvent) => handleScrub(ev.clientX);
            const up = () => {
              window.removeEventListener('mousemove', move);
              window.removeEventListener('mouseup', up);
            };
            window.addEventListener('mousemove', move);
            window.addEventListener('mouseup', up);
          }}
        >
          {/* Time ticks */}
          {ticks.map((sec) => (
            <div
              key={sec}
              className="absolute top-0 bottom-0 border-l border-[#1f2e34] pl-1 text-[9.5px] font-mono text-[#6a8187] pt-0.5 pointer-events-none"
              style={{ left: pct(sec) }}
            >
              {sec}s
            </div>
          ))}

          {/* Camera / Scene Markers */}
          {scene.markers.map((m) => (
            <button
              key={m.id}
              onClick={(e) => {
                e.stopPropagation();
                onJumpMarker(m.id);
              }}
              title={`Jump to marker "${m.name}" @ ${m.t.toFixed(2)}s`}
              style={{ left: pct(m.t) }}
              className="absolute top-1 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#27383f] hover:bg-[#f29c4b] hover:text-[#0c1215] text-[9.5px] font-mono text-[#ffd166] border border-[#3a525c] transition-colors cursor-pointer z-10 whitespace-nowrap"
            >
              {m.name}
            </button>
          ))}

          {/* Playhead triangle */}
          <div
            className="absolute top-0 bottom-0 w-px bg-[#f29c4b] z-20 pointer-events-none"
            style={{ left: pct(currentTime) }}
          >
            <div className="w-2.5 h-2.5 bg-[#f29c4b] rotate-45 -translate-x-1 -translate-y-1 shadow" />
          </div>
        </div>
      </div>

      {/* Track rows */}
      <div className="divide-y divide-[#1a272d] max-h-36 overflow-y-auto">
        {/* Dialogue / Lip-sync Track */}
        <div className="flex h-10">
          <div className="w-36 shrink-0 px-3 text-[11px] font-mono text-[#9bb2b8] border-r border-[#1c292f] flex items-center gap-1.5">
            <MessageSquare className="w-3 h-3 text-[#79c7bd]" />
            <span>Lip-Sync ({scene.style.visemeSet})</span>
          </div>
          <div className="relative flex-1 bg-[#0e1418]" onClick={(e) => handleScrub(e.clientX)}>
            {scene.dialogue.map((d) => {
              const active = currentTime >= d.start && currentTime <= d.start + d.duration;
              return (
                <div
                  key={d.id}
                  style={{ left: pct(d.start), width: widthPct(d.duration) }}
                  title={`${d.characterId}: ${d.text}`}
                  className={`absolute top-1.5 bottom-1.5 rounded px-1.5 flex items-center gap-1 overflow-hidden border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#1d9a9c]/45 border-[#79c7bd] text-[#f8f5ec]'
                      : 'bg-[#163438] border-[#25555a] text-[#b8dedb] hover:border-[#79c7bd]/70'
                  }`}
                >
                  <span className="text-[9.5px] font-mono uppercase text-[#ffd166] shrink-0">
                    {d.characterId.slice(0, 4)}
                  </span>
                  <span className="text-[10.5px] font-bn truncate">{d.text}</span>
                </div>
              );
            })}
            <div
              className="absolute top-0 bottom-0 w-px bg-[#f29c4b]/80 pointer-events-none z-20"
              style={{ left: pct(currentTime) }}
            />
          </div>
        </div>

        {/* Character Action Clips Track */}
        <div className="flex h-10">
          <div className="w-36 shrink-0 px-3 text-[11px] font-mono text-[#9bb2b8] border-r border-[#1c292f] flex items-center gap-1.5">
            <Activity className="w-3 h-3 text-[#f29c4b]" />
            <span>Motion Clips</span>
          </div>
          <div className="relative flex-1 bg-[#0e1418]" onClick={(e) => handleScrub(e.clientX)}>
            {scene.actions.map((a) => {
              const active = currentTime >= a.start && currentTime <= a.start + a.duration;
              return (
                <div
                  key={a.id}
                  style={{ left: pct(a.start), width: widthPct(a.duration) }}
                  title={`${a.characterId} -> ${a.action} (${a.duration.toFixed(1)}s)`}
                  className={`absolute top-1.5 bottom-1.5 rounded px-1.5 flex items-center gap-1 overflow-hidden border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#f29c4b]/35 border-[#ffd166] text-[#fff6e0]'
                      : 'bg-[#362619] border-[#593c23] text-[#e5be96] hover:border-[#f29c4b]/70'
                  }`}
                >
                  <span className="text-[9.5px] font-mono text-[#ffd166] shrink-0">{a.characterId.slice(0, 4)}</span>
                  <span className="text-[10px] font-mono truncate">{a.action}</span>
                </div>
              );
            })}
            <div
              className="absolute top-0 bottom-0 w-px bg-[#f29c4b]/80 pointer-events-none z-20"
              style={{ left: pct(currentTime) }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
