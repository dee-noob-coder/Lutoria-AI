import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { ProcessingState } from '../types';

interface Props {
  state: ProcessingState;
  mode?: 'ai' | 'local';
}

const LOCAL_STAGES = [
  { label: 'Source Analysis', start: 0, done: 35 },
  { label: 'Color Trim', start: 35, done: 72 },
  { label: 'Look Render', start: 72, done: 100 },
];

const AI_STAGES = [
  { label: 'Downscale Frame', start: 0, done: 25 },
  { label: 'Gemini Image Grade', start: 25, done: 88 },
  { label: 'Display Result', start: 88, done: 100 },
];

export const ProcessingLog: React.FC<Props> = ({ state, mode = 'local' }) => {
  if (!state.isProcessing && state.stage === '') return null;

  const stages = mode === 'ai' ? AI_STAGES : LOCAL_STAGES;

  return (
    <div
      className="fixed bottom-6 right-6 z-40 w-72 rounded-xl border border-white/10 bg-[#0C0C0D]/95 p-4 shadow-2xl backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs font-medium text-zinc-100 whitespace-nowrap">
          <Loader2
            className={`h-3.5 w-3.5 text-[#E09F3E] ${state.isProcessing ? 'animate-spin' : ''}`}
          />
          {state.stage || (mode === 'ai' ? 'AI Image Grade' : 'Grading Pipeline')}
        </span>
        <span className="font-mono text-xs tabular-nums text-zinc-400">
          {Math.round(state.progress)}%
        </span>
      </div>

      <div className="space-y-2">
        {stages.map((stage) => {
          const completed = state.progress >= stage.done;
          const active = !completed && state.progress >= stage.start;
          return (
            <div
              key={stage.label}
              className={`flex items-center justify-between text-xs transition-colors ${
                completed
                  ? 'text-zinc-400'
                  : active
                  ? 'text-zinc-100'
                  : 'text-zinc-600'
              }`}
            >
              <span>{stage.label}</span>
              {completed ? (
                <Check className="h-3.5 w-3.5 text-[#E09F3E]" />
              ) : active ? (
                <span className="font-mono text-[11px] text-[#E09F3E]">
                  Active
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full bg-[#E09F3E] transition-all duration-150 ease-out"
          style={{ width: `${Math.min(100, Math.max(0, state.progress))}%` }}
        />
      </div>
    </div>
  );
};