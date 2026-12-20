import React, { useState } from 'react';
import { X, Copy, Check, Terminal, ExternalLink, Info } from 'lucide-react';

interface CloneModalProps {
  open: boolean;
  onClose: () => void;
}

const SNIPPETS = [
  {
    label: 'Clone & install (Node 24 recommended + pnpm + ffmpeg)',
    code: `git clone https://github.com/turjaun985123/animatic.git
cd animatic
corepack enable && pnpm install`,
  },
  {
    label: 'Run full typecheck, lint & 243 tests',
    code: `pnpm typecheck && pnpm lint && pnpm test`,
  },
  {
    label: 'Render acceptance clip 1 (stickman walk, wave, lip-sync)',
    code: `npx tsx examples/run-e2e.ts 1`,
  },
  {
    label: 'Start 74-tool MCP server over stdio',
    code: `npx tsx packages/agent/src/mcp.ts /path/to/workdir`,
  },
];

export const CloneModal: React.FC<CloneModalProps> = ({ open, onClose }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  if (!open) return null;

  const copy = (text: string, idx: number) => {
    navigator.clipboard?.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1400);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-xl bg-[#11191d] border border-[#2a3f48] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-[#152026] border-b border-[#223238] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#f29c4b]" />
            <h2 className="text-[14px] font-semibold text-[#e6eff0]">Clone turjaun985123/animatic</h2>
          </div>
          <button onClick={onClose} className="text-[#8ea5ab] hover:text-[#e6eff0] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#16272d] border border-[#24444d] text-[12px] text-[#bfe0e0]">
            <Info className="w-4 h-4 text-[#79c7bd] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              This interactive web app recreates the <strong>Animatic v3</strong> studio experience directly in your browser using pure deterministic TypeScript, HTML5 Canvas 2D, and Web Audio formant synthesis. To run the full Node.js / <code className="font-mono text-[#ffd166]">skia-canvas</code> / <code className="font-mono text-[#ffd166]">ffmpeg</code> engine locally:
            </p>
          </div>

          <div className="space-y-3">
            {SNIPPETS.map((s, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#8ea5ab]">
                  <span>{s.label}</span>
                  <button
                    onClick={() => copy(s.code, idx)}
                    className="inline-flex items-center gap-1 text-[#79c7bd] hover:text-[#ffd166] font-mono cursor-pointer"
                  >
                    {copiedIdx === idx ? (
                      <>
                        <Check className="w-3 h-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 rounded-lg bg-[#0b1013] border border-[#1f2e34] text-[11.5px] font-mono text-[#dce7e8] overflow-x-auto leading-relaxed">
                  {s.code}
                </pre>
              </div>
            ))}
          </div>

          <div className="pt-2 flex items-center justify-between border-t border-[#1e2c32]">
            <span className="text-[11px] text-[#7c949b] font-mono">License: MIT · 22 packages · 74 tools</span>
            <a
              href="https://github.com/turjaun985123/animatic"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-md bg-[#1d9a9c] hover:bg-[#23b1b3] text-[#0c1215] font-semibold text-[12px] inline-flex items-center gap-1.5"
            >
              Open on GitHub
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
