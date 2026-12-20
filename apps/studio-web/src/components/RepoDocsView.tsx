import React, { useState } from 'react';
import { FolderGit2, Package, CheckCircle2, AlertTriangle, XCircle, Copy, Check, ExternalLink, Layers, Globe } from 'lucide-react';
import { LANGUAGE_PACKS, MONOREPO_PACKAGES, V3_GATE_METRICS } from '../data/repoData';

export const RepoDocsView: React.FC = () => {
  const [pkgCat, setPkgCat] = useState<string>('All');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const cats = ['All', 'Core Engine', 'Motion & Acting', 'Lip-Sync & Audio', 'Pipeline & Studio', 'Agent & QA'];
  const visiblePkgs = pkgCat === 'All' ? MONOREPO_PACKAGES : MONOREPO_PACKAGES.filter((p) => p.category === pkgCat);

  const copy = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 1300);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0c1215] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Hero Overview Banner */}
        <div className="p-5 rounded-xl bg-gradient-to-br from-[#122026] to-[#0f181c] border border-[#243942] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <FolderGit2 className="w-5 h-5 text-[#f29c4b]" />
              <h1 className="text-[18px] font-bold text-[#e6eff0]">turjaun985123 / animatic</h1>
              <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#153538] text-[#79c7bd] border border-[#285c62]">
                MIT License · v3.0.0
              </span>
            </div>
            <p className="text-[13px] text-[#b4c8cc] leading-relaxed">
              Agentic, fully code-driven 2D animation engine in TypeScript. No GUI timeline editing required: <code className="font-mono text-[#ffd166]">renderFrame(scene, t)</code> is pure and byte-identical by frame hash. Runs 100% locally with Node, <code className="font-mono text-[#ffd166]">skia-canvas</code>, and <code className="font-mono text-[#ffd166]">ffmpeg</code> (GPU encode by default: VAAPI / NVENC / VideoToolbox).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => copy('git clone https://github.com/turjaun985123/animatic.git', 'clone')}
              className="px-3 py-2 rounded-md bg-[#18252b] hover:bg-[#22333b] border border-[#2c434d] text-[12px] font-mono text-[#e6eff0] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCmd === 'clone' ? <Check className="w-3.5 h-3.5 text-[#79c7bd]" /> : <Copy className="w-3.5 h-3.5 text-[#f29c4b]" />}
              git clone
            </button>
            <a
              href="https://github.com/turjaun985123/animatic"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-md bg-[#1d9a9c] hover:bg-[#23b1b3] text-[#0c1215] font-semibold text-[12px] inline-flex items-center gap-1.5"
            >
              GitHub Repo
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Architecture Pipeline Flow */}
        <div className="p-4 rounded-xl bg-[#121a1e] border border-[#223238] space-y-3">
          <div className="flex items-center gap-2 text-[12px] font-mono uppercase tracking-wider text-[#7c949b]">
            <Layers className="w-4 h-4 text-[#79c7bd]" />
            <span>Engine Pipeline (docs/ARCHITECTURE.md)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-center font-mono text-[11px]">
            {[
              { step: '01. Brief', sub: 'Text / JSON calls' },
              { step: '02. Executor', sub: '74 zod tools' },
              { step: '03. Scene JSON', sub: 'RFC 6902 patches' },
              { step: '04. Cores', sub: 'Motion + Lip-Sync' },
              { step: '05. Evaluator', sub: 'pure FrameState' },
              { step: '06. Encode', sub: 'skia + ffmpeg GPU' },
            ].map((node, i) => (
              <div key={i} className="p-2.5 rounded-lg bg-[#0d1417] border border-[#1f2e34] flex flex-col justify-center">
                <span className="text-[#ffd166] font-semibold">{node.step}</span>
                <span className="text-[10px] text-[#8ea5ab] mt-0.5">{node.sub}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Monorepo 22 Packages Explorer */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#e6eff0] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#f29c4b]" />
              Monorepo Packages (22)
            </h2>
            <div className="flex flex-wrap gap-1">
              {cats.map((c) => (
                <button
                  key={c}
                  onClick={() => setPkgCat(c)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono border cursor-pointer ${
                    pkgCat === c
                      ? 'bg-[#f29c4b] text-[#0c1215] border-[#ffd166] font-semibold'
                      : 'bg-[#131d22] border-[#223238] text-[#8ea5ab] hover:text-[#e6eff0]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visiblePkgs.map((pkg) => (
              <div key={pkg.name} className="p-3 rounded-lg bg-[#11191d] border border-[#1f2f36] hover:border-[#2d4650] transition-colors space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[#79c7bd]">{pkg.name}</span>
                  <span className="text-[9.5px] font-mono text-[#7c949b]">{pkg.path}</span>
                </div>
                <p className="text-[11.5px] text-[#a7bcc1] leading-snug">{pkg.responsibility}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Honest V3 Report Gate Table & 12 Language Packs */}
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl bg-[#121a1e] border border-[#223238] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#223238] flex items-center justify-between">
              <h2 className="text-[13.5px] font-semibold text-[#e6eff0]">v3 Gate Benchmarks (docs/V3_REPORT.md)</h2>
              <span className="text-[10.5px] font-mono text-[#79c7bd]">243 tests · 30 files</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="bg-[#0e1518] text-[#7c949b] font-mono text-[10px] uppercase border-b border-[#1d2b30]">
                  <tr>
                    <th className="px-4 py-2">Section</th>
                    <th className="px-3 py-2">Gate</th>
                    <th className="px-3 py-2">Measured</th>
                    <th className="px-4 py-2 text-right">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a262c]">
                  {V3_GATE_METRICS.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#152026]/50">
                      <td className="px-4 py-2 font-mono text-[#dce7e8]">{row.section}</td>
                      <td className="px-3 py-2 text-[#8ea5ab]">{row.gate}</td>
                      <td className="px-3 py-2 font-mono text-[#c5dce0]">{row.measured}</td>
                      <td className="px-4 py-2 text-right font-mono">
                        {row.verdict === 'FAIL' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#3b1c1d] text-[#f49698] text-[10px]">
                            <XCircle className="w-3 h-3" /> FAIL
                          </span>
                        ) : row.verdict === 'PARTIAL' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#362819] text-[#ffd166] text-[10px]">
                            <AlertTriangle className="w-3 h-3" /> PARTIAL
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#153538] text-[#79c7bd] text-[10px]">
                            <CheckCircle2 className="w-3 h-3" /> {row.verdict}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 12 Language G2P Packs */}
          <div className="rounded-xl bg-[#121a1e] border border-[#223238] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-semibold text-[#e6eff0] flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-[#79c7bd]" />
                12 Language Packs
              </h2>
              <span className="text-[10px] font-mono text-[#8ea5ab]">G2P onset</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LANGUAGE_PACKS.map((lang) => (
                <div key={lang.code} className="px-2.5 py-1.5 rounded bg-[#0d1417] border border-[#1d2b30] flex items-center justify-between text-[11px]">
                  <div>
                    <div className="font-mono font-semibold text-[#ffd166]">{lang.code}</div>
                    <div className="text-[10px] text-[#8ea5ab] truncate max-w-[85px]">{lang.name}</div>
                  </div>
                  <span className="font-mono text-[10px] text-[#79c7bd]">{lang.onsetMs}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#7c949b] leading-snug pt-1">
              Honest note from <span className="font-mono text-[#b9d2d4]">KNOWN_LIMITATIONS_V3.md</span>: bilabial M/B/P closure accuracy is 0.53 on natural speech (use ExternalAligner for broadcast lock).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
