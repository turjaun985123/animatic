import React, { useMemo, useState } from 'react';
import { Search, Play, Terminal, Sparkles, CheckCircle2 } from 'lucide-react';
import { ALL_74_TOOLS, type ToolDef } from '../data/repoData';
import type { SceneDocument } from '../engine/types';
import { executeAnimaticTool, type ToolExecResult } from '../engine/toolRunner';

interface ToolsConsoleViewProps {
  scene: SceneDocument;
  currentTime: number;
  onApplyMutation: (mut: (prev: SceneDocument) => SceneDocument, label: string) => void;
}

const CATEGORIES: Array<'All' | ToolDef['category']> = [
  'All',
  'Scene & Core',
  'Motion & Acting',
  'Lip-Sync & Audio',
  'QA & Perception',
  'Pipeline & Publish',
  'Collab & Studio',
];

export const ToolsConsoleView: React.FC<ToolsConsoleViewProps> = ({ scene, currentTime, onApplyMutation }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ToolDef['category']>('All');
  const [selectedTool, setSelectedTool] = useState<string>('describe_frame');
  const [param, setParam] = useState('');
  const [history, setHistory] = useState<ToolExecResult[]>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_74_TOOLS.filter((t) => {
      if (category !== 'All' && t.category !== category) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.inputs.toLowerCase().includes(q);
    });
  }, [query, category]);

  const activeDef = ALL_74_TOOLS.find((t) => t.name === selectedTool) ?? ALL_74_TOOLS[0];

  const runTool = (toolName = activeDef.name) => {
    const res = executeAnimaticTool(toolName, scene, currentTime, param);
    setHistory((prev) => [res, ...prev.slice(0, 12)]);
    if (res.sceneMutation) {
      onApplyMutation(res.sceneMutation, `tool:${toolName}`);
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-[#0c1215]">
      {/* Left: Searchable 90-Tool Directory */}
      <div className="w-full lg:w-[390px] border-b lg:border-b-0 lg:border-r border-[#223238] bg-[#10171b] flex flex-col min-h-0 shrink-0">
        <div className="p-3 border-b border-[#223238] space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[#e6eff0] flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#f29c4b]" />
              Unified Tool Surface
            </h2>
            <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-[#18252b] text-[#79c7bd] border border-[#243840]">
              {ALL_74_TOOLS.length} tools
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7c949b] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tools (e.g. lint, rig, batch, lip)..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md bg-[#0b1013] border border-[#223238] text-[12px] text-[#e6eff0] placeholder:text-[#637b82] focus:outline-none focus:border-[#1d9a9c]"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                  category === cat
                    ? 'bg-[#1d9a9c] text-[#0c1215] border-[#79c7bd] font-semibold'
                    : 'bg-[#141f24] border-[#213137] text-[#8ea5ab] hover:text-[#e6eff0]'
                }`}
              >
                {cat === 'All' ? `All (${ALL_74_TOOLS.length})` : cat.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#1a262b] max-h-64 lg:max-h-none">
          {filtered.map((t) => {
            const active = t.name === selectedTool;
            return (
              <button
                key={t.name}
                onClick={() => {
                  setSelectedTool(t.name);
                  setParam('');
                }}
                className={`w-full px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active ? 'bg-[#182930] border-l-2 border-l-[#f29c4b]' : 'hover:bg-[#141e23] border-l-2 border-l-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-medium text-[#ffd166]">{t.name}</span>
                  {t.runnable && (
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#16363a] text-[#79c7bd]">
                      live
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#8ea5ab] line-clamp-1 mt-0.5">{t.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Tool Inspector & Live Execution Terminal */}
      <div className="flex-1 flex flex-col min-h-0 min-w-0">
        {/* Selected Tool Execution Card */}
        <div className="p-4 border-b border-[#223238] bg-[#121b20] space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-mono text-[16px] font-semibold text-[#ffd166]">{activeDef.name}</h3>
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#18262c] border border-[#253a42] text-[#9bb2b8]">
                  {activeDef.category}
                </span>
              </div>
              <p className="text-[12.5px] text-[#c7dadc] mt-1">{activeDef.description}</p>
            </div>

            <button
              onClick={() => runTool(activeDef.name)}
              className="px-3.5 py-1.5 rounded-md bg-[#f29c4b] hover:bg-[#ffaa5c] text-[#0c1215] font-semibold text-[12px] flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Run Tool
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-[11.5px]">
            <div className="p-2.5 rounded-lg bg-[#0b1013] border border-[#1f2e34] font-mono">
              <div className="text-[10px] text-[#7c949b] uppercase mb-1">Schema Inputs</div>
              <div className="text-[#79c7bd]">{activeDef.inputs}</div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={param}
                onChange={(e) => setParam(e.target.value)}
                placeholder="Optional arg (e.g. papercut, dance, excited)"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0b1013] border border-[#223238] text-[12px] font-mono text-[#e6eff0] focus:outline-none focus:border-[#1d9a9c]"
              />
            </div>
          </div>

          {/* Quick-run chips */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10.5px] font-mono text-[#7c949b] mr-1">Quick run:</span>
            {['describe_frame', 'describe_timeline', 'lint_scene', 'doctor_rig', 'score_acting', 'run_lipsync_qa', 'lint_brand'].map(
              (q) => (
                <button
                  key={q}
                  onClick={() => {
                    setSelectedTool(q);
                    runTool(q);
                  }}
                  className="px-2 py-0.5 rounded bg-[#18242a] hover:bg-[#1d9a9c] hover:text-[#0c1215] border border-[#263a42] text-[10.5px] font-mono text-[#b9d2d4] transition-colors cursor-pointer"
                >
                  {q}
                </button>
              )
            )}
          </div>
        </div>

        {/* Live JSON / ASCII Output Console */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0a0f12]">
          {history.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 text-[#7c949b] space-y-2">
              <Sparkles className="w-6 h-6 text-[#1d9a9c]" />
              <div className="text-[13px] font-medium text-[#cfe0e2]">Execute any tool against the live Studio scene</div>
              <div className="text-[11.5px] max-w-md font-mono">
                All front ends (CLI, REST API, MCP stdio server, planner loop) share <span className="text-[#ffd166]">createFullExecutor()</span>. Click <strong>Run Tool</strong> above to inspect real output.
              </div>
            </div>
          ) : (
            history.map((res, idx) => (
              <div key={idx} className="rounded-lg bg-[#0f161a] border border-[#223238] overflow-hidden">
                <div className="px-3 py-1.5 bg-[#141f25] border-b border-[#1f2f36] flex items-center justify-between text-[11px] font-mono">
                  <div className="flex items-center gap-2 text-[#79c7bd]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span className="font-semibold text-[#ffd166]">{res.tool}()</span>
                    {res.sceneMutation && (
                      <span className="px-1.5 py-0.5 rounded bg-[#f29c4b]/20 text-[#f29c4b] text-[9.5px]">
                        scene mutated
                      </span>
                    )}
                  </div>
                  <span className="text-[#7c949b]">{res.durationMs}ms</span>
                </div>
                <pre className="p-3 text-[11.5px] font-mono text-[#d8e6e8] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                  {typeof res.output === 'object' &&
                  res.output !== null &&
                  'ascii' in res.output &&
                  typeof (res.output as { ascii: string }).ascii === 'string'
                    ? (res.output as { ascii: string }).ascii
                    : JSON.stringify(res.output, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
