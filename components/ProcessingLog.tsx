import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { ProcessingState } from '../types';

interface Props {
  state: ProcessingState;
}

const STAGES = [
  { label: 'Source Analysis', start: 0, done: 30 },
  { label: 'Color Trim', start: 30, done: 60 },
  { label: 'Look Engine', start: 60, done: 85 },
  { label: 'Final Render', start: 85, done: 100 },
];

export const ProcessingLog: React.FC<Props> = ({ state }) => {
  if (!state.isProcessing && state.stage === '') return null;

  return (
    <div
      className="fixed bottom-6 right-6 z-40 w-72 rounded-xl border border-white/10 bg-[#0C0C0D]/95 p-4 shadow-2xl backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-medium text-zinc-100">
          <Loader2
            className={`h-3.5 w-3.5 text-[#E09F3E] ${state.isProcessing ? 'animate-spin' : ''}`}
          />
          Local GPU Pipeline
        </span>
        <span className="font-mono text-xs tabular-nums text-zinc-400">
          {Math.round(state.progress)}%
        </span>
      </div>

      <div className="space-y-2">
        {STAGES.map((stage) => {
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