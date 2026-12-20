import React, { useMemo, useState } from 'react';
import { Sparkles, Play, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';
import type { SceneDocument } from '../engine/types';
import { compileMotionNL } from '../engine/motionNl';

interface MotionNLViewProps {
  scene: SceneDocument;
  onApplyPlan: (actions: SceneDocument['actions'], prompt: string) => void;
}

const EXAMPLE_PROMPTS = [
  'Ayesha waves happily then Rafi hops excitedly while Haripada nods proudly',
  'Haripada walks slowly then Ayesha points curiously while Rafi dances energetically',
  'Rafi jumps excitedly and Ayesha claps happily then Haripada shrugs nervously',
  'Haripada nods gently then Ayesha waves joyfully while Rafi spins quickly',
];

export const MotionNLView: React.FC<MotionNLViewProps> = ({ scene, onApplyPlan }) => {
  const [prompt, setPrompt] = useState(EXAMPLE_PROMPTS[0]);
  const [appliedMsg, setAppliedMsg] = useState<string | null>(null);

  const plan = useMemo(() => compileMotionNL(prompt, scene), [prompt, scene]);

  const handleApply = () => {
    if (plan.newActions.length === 0) return;
    onApplyPlan(plan.newActions, prompt);
    setAppliedMsg(`Applied ${plan.newActions.length} compiled clips to Studio Canvas!`);
    setTimeout(() => setAppliedMsg(null), 2600);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0c1215] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Intro Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#223238]">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#f29c4b]" />
              <h1 className="text-[16px] font-semibold text-[#e6eff0]">@animatic/motion-nl Compiler Lab</h1>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#18252b] text-[#79c7bd] border border-[#243840]">
                158 verbs · 40 adverbs
              </span>
            </div>
            <p className="text-[12.5px] text-[#8ea5ab] mt-1">
              Write natural-language choreography. The deterministic clause parser compiles actor bindings, timing graphs, and manner adverbs straight into scene motion tracks.
            </p>
          </div>
          <button
            onClick={handleApply}
            disabled={plan.newActions.length === 0}
            className="px-4 py-2 rounded-md bg-[#f29c4b] hover:bg-[#ffaa5c] disabled:opacity-40 text-[#0c1215] font-semibold text-[12.5px] flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Compile & Apply to Canvas
          </button>
        </div>

        {appliedMsg && (
          <div className="p-3 rounded-lg bg-[#153538] border border-[#2f6e74] text-[#9be4dd] text-[12px] font-mono flex items-center justify-between">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              {appliedMsg}
            </span>
            <span className="text-[#ffd166] inline-flex items-center gap-1">
              Switch to Studio tab <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        )}

        {/* Prompt Input & Example Chips */}
        <div className="p-4 rounded-xl bg-[#121a1e] border border-[#223238] space-y-3">
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe character actions using 'then', 'while', or 'and'..."
            className="w-full p-3 rounded-lg bg-[#0b1013] border border-[#24363d] text-[14px] text-[#f2f6f7] focus:outline-none focus:border-[#1d9a9c] resize-none leading-relaxed"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-[#7c949b] mr-1">Try preset:</span>
            {EXAMPLE_PROMPTS.map((ex, idx) => (
              <button
                key={idx}
                onClick={() => setPrompt(ex)}
                className="px-2.5 py-1 rounded-md bg-[#18242a] hover:bg-[#1f3138] border border-[#263a42] text-[11px] text-[#b9d2d4] transition-colors cursor-pointer"
              >
                Prompt {idx + 1}
              </button>
            ))}
          </div>
        </div>

        {/* Token Parse Highlight */}
        <div className="p-4 rounded-xl bg-[#121a1e] border border-[#223238] space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11.5px] font-mono uppercase tracking-wider text-[#7c949b]">Parsed Token Stream</h3>
            <div className="flex items-center gap-3 text-[10px] font-mono">
              <span className="text-[#79c7bd]">■ Actor</span>
              <span className="text-[#f29c4b]">■ Verb</span>
              <span className="text-[#ffd166]">■ Manner Adverb</span>
              <span className="text-[#a4b6bc]">■ Connector</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {plan.tokens.map((tok, i) => (
              <span
                key={i}
                className={`px-2 py-0.5 rounded font-mono text-[12px] border ${
                  tok.kind === 'actor'
                    ? 'bg-[#153438] border-[#28636b] text-[#79c7bd]'
                    : tok.kind === 'verb'
                    ? 'bg-[#382515] border-[#6e4522] text-[#f29c4b]'
                    : tok.kind === 'manner'
                    ? 'bg-[#332f17] border-[#665c29] text-[#ffd166]'
                    : tok.kind === 'connector'
                    ? 'bg-[#1a252a] border-[#2b3f47] text-[#e6eff0]'
                    : 'bg-[#0e1418] border-[#1c282e] text-[#7c949b]'
                }`}
              >
                {tok.word}
              </span>
            ))}
          </div>
        </div>

        {/* Compiled Timing Graph & Prospective QA */}
        <div className="grid md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#121a1e] border border-[#223238] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11.5px] font-mono uppercase tracking-wider text-[#7c949b]">
                Compiled Clauses ({plan.clauses.length})
              </h3>
              <span
                className={`text-[10.5px] font-mono px-2 py-0.5 rounded inline-flex items-center gap-1 ${
                  plan.qaClean ? 'bg-[#153538] text-[#79c7bd]' : 'bg-[#362819] text-[#ffd166]'
                }`}
              >
                {plan.qaClean ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                {plan.qaClean ? 'QA Clean' : `${plan.warnings.length} Notice`}
              </span>
            </div>

            <div className="space-y-2">
              {plan.clauses.map((cl, i) => (
                <div key={i} className="p-3 rounded-lg bg-[#0d1417] border border-[#1f2e34] flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 font-mono text-[12px]">
                      <span className="text-[#79c7bd] font-semibold">{cl.actorName}</span>
                      <span className="text-[#698087]">→</span>
                      <span className="text-[#f29c4b] font-semibold">{cl.action}</span>
                      {cl.manner && <span className="text-[10.5px] text-[#ffd166]">({cl.manner})</span>}
                    </div>
                    <div className="text-[10.5px] font-mono text-[#7c949b] mt-0.5">
                      connector: {cl.connector} · emotion: {cl.emotion ?? 'inherit'}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-[#dce7e8] shrink-0">
                    <div>{cl.start.toFixed(2)}s</div>
                    <div className="text-[#7c949b]">{cl.duration.toFixed(2)}s dur</div>
                  </div>
                </div>
              ))}
            </div>

            {plan.warnings.map((w, i) => (
              <div key={i} className="text-[11px] font-mono text-[#f5d5aa] bg-[#332415] border border-[#5e4123] rounded p-2">
                {w}
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-[#121a1e] border border-[#223238] space-y-2.5 flex flex-col">
            <h3 className="text-[11.5px] font-mono uppercase tracking-wider text-[#7c949b]">Generated MotionPlan JSON</h3>
            <pre className="flex-1 p-3 rounded-lg bg-[#0b1013] border border-[#1d2b30] text-[11px] font-mono text-[#c5dce0] overflow-auto max-h-80 leading-relaxed">
              {JSON.stringify(
                {
                  compiler: '@animatic/motion-nl v3.0',
                  actors: scene.characters.map((c) => c.id),
                  matchedVerbs: plan.matchedVerbs,
                  tracks: plan.newActions.map((a) => ({
                    character: a.characterId,
                    action: a.action,
                    start: a.start,
                    duration: a.duration,
                    manner: a.manner,
                  })),
                },
                null,
                2
              )}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
