import React, { useState, useRef, useEffect } from 'react';
import {
  Clapperboard,
  Terminal,
  Sparkles,
  FolderGit2,
  Download,
  Copy,
  Check,
  Image as ImageIcon,
  LayoutGrid,
  FileJson,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import type { TemplateId } from '../engine/types';

export type ViewTab = 'main-repo' | 'studio' | 'tools' | 'motion-nl' | 'repo';

interface TopBarProps {
  activeTab: ViewTab;
  onTabChange: (tab: ViewTab) => void;
  templateId: TemplateId;
  onTemplateChange: (id: TemplateId) => void;
  frameHash: string;
  onOpenClone: () => void;
  onExportPng: () => void;
  onExportContactSheet: () => void;
  onExportJson: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onTabChange,
  templateId,
  onTemplateChange,
  frameHash,
  onOpenClone,
  onExportPng,
  onExportContactSheet,
  onExportJson,
}) => {
  const [exportOpen, setExportOpen] = useState(false);
  const [hashCopied, setHashCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const copyHash = () => {
    navigator.clipboard?.writeText(`0x${frameHash}`);
    setHashCopied(true);
    setTimeout(() => setHashCopied(false), 1200);
  };

  const tabs: Array<{ id: ViewTab; label: string; icon: React.ReactNode; badge?: string }> = [
    { id: 'main-repo', label: 'Main Repo Build', icon: <Download className="w-3.5 h-3.5" />, badge: 'NEW' },
    { id: 'studio', label: 'Studio', icon: <Clapperboard className="w-3.5 h-3.5" /> },
    { id: 'tools', label: '92 Tools', icon: <Terminal className="w-3.5 h-3.5" /> },
    { id: 'motion-nl', label: 'Motion-NL', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'repo', label: 'Repo & Docs', icon: <FolderGit2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-12 px-3 bg-[#10171b] border-b border-[#223238] flex items-center justify-between gap-2 shrink-0 select-none z-30">
      {/* Left: Brand & Template Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-[#1d9a9c] to-[#125d63] border border-[#79c7bd]/40 flex items-center justify-center shadow-inner">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="7" r="3.5" fill="#ffd166" />
              <path d="M12 10.5v6M7 13l5-1.5L17 10M9 21l3-4.5 3 4.5" stroke="#e6eff0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="leading-none hidden sm:block">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[13px] tracking-tight text-[#e6eff0]">animatic</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#182328] text-[#79c7bd] border border-[#223238]">
                v3.0
              </span>
            </div>
            <a
              href="https://github.com/turjaun985123/animatic"
              target="_blank"
              rel="noreferrer"
              className="text-[10px] font-mono text-[#7c949b] hover:text-[#f29c4b] transition-colors inline-flex items-center gap-1"
            >
              turjaun985123/animatic
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </div>

        <div className="h-5 w-px bg-[#223238] hidden md:block" />

        {/* Template selector */}
        <select
          value={templateId}
          onChange={(e) => onTemplateChange(e.target.value as TemplateId)}
          className="hidden md:block bg-[#162126] border border-[#25363d] text-[12px] text-[#dce7e8] rounded-md px-2 py-1 font-mono focus:outline-none focus:border-[#1d9a9c] cursor-pointer"
          aria-label="Select template scene"
        >
          <option value="bangladesh-starter">bangladesh-starter (16:9)</option>
          <option value="yamdoot-short">yamdoot-vs-kerani (9:16)</option>
          <option value="explainer">explainer-determinism (16:9)</option>
          <option value="comedy-skit">tea-stall-dusk (16:9)</option>
        </select>
      </div>

      {/* Center: View Navigation */}
      <nav className="flex items-center bg-[#0c1215] p-0.5 rounded-lg border border-[#1f2f35] gap-0.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`px-2.5 py-1 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? 'bg-[#1a2b31] text-[#ffd166] shadow-sm border border-[#2a424b]'
                  : 'text-[#8ea5ab] hover:text-[#e6eff0] border border-transparent'
              }`}
            >
              {tab.icon}
              <span className="hidden sm:inline">{tab.label}</span>
              {tab.badge && <span className={`text-[8px] font-bold px-1 py-0.2 rounded ${active ? 'bg-[#f29c4b] text-[#0c1215]' : 'bg-[#1d9a9c] text-[#0c1215]'}`}>{tab.badge}</span>}
            </button>
          );
        })}
      </nav>

      {/* Right: Determinism Hash, Clone & Export */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={copyHash}
          title="Deterministic FrameState FNV-1a hash — identical scene + t + seed produces identical hash"
          className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded bg-[#142024] border border-[#22343a] text-[11px] font-mono text-[#79c7bd] hover:border-[#79c7bd]/60 transition-colors cursor-pointer"
        >
          <ShieldCheck className="w-3 h-3 text-[#79c7bd]" />
          <span>0x{frameHash.slice(0, 8)}</span>
          {hashCopied ? <Check className="w-3 h-3 text-[#f29c4b]" /> : <Copy className="w-2.5 h-2.5 opacity-60" />}
        </button>

        <button
          onClick={onOpenClone}
          className="px-2.5 py-1 rounded-md bg-[#18252b] hover:bg-[#1f3038] border border-[#2b4048] text-[11.5px] font-mono text-[#e6eff0] flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <FolderGit2 className="w-3.5 h-3.5 text-[#f29c4b]" />
          <span className="hidden md:inline">Clone</span>
        </button>

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setExportOpen((o) => !o)}
            className="px-2.5 py-1 rounded-md bg-[#f29c4b] hover:bg-[#ffaa5c] text-[#0c1215] font-semibold text-[11.5px] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-52 bg-[#141e23] border border-[#2a3f47] rounded-lg shadow-2xl py-1 z-50">
              <button
                onClick={() => {
                  onExportPng();
                  setExportOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#e6eff0] hover:bg-[#1d2c33] flex items-center gap-2 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#79c7bd]" />
                <div>
                  <div className="font-medium">Render Frame (PNG)</div>
                  <div className="text-[10px] text-[#8ea5ab] font-mono">Current playhead frame</div>
                </div>
              </button>
              <button
                onClick={() => {
                  onExportContactSheet();
                  setExportOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#e6eff0] hover:bg-[#1d2c33] flex items-center gap-2 cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#f29c4b]" />
                <div>
                  <div className="font-medium">Contact Sheet (2×3)</div>
                  <div className="text-[10px] text-[#8ea5ab] font-mono">6 hashed frames grid</div>
                </div>
              </button>
              <button
                onClick={() => {
                  onExportJson();
                  setExportOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#e6eff0] hover:bg-[#1d2c33] flex items-center gap-2 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-[#ffd166]" />
                <div>
                  <div className="font-medium">Export Scene JSON</div>
                  <div className="text-[10px] text-[#8ea5ab] font-mono">core/schemas v3.0.0</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
