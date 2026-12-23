import React, { useState, useEffect, useRef } from 'react';
import {
  KeyRound,
  X,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  checkAiStatus,
  sanitizeUserApiKey,
  type AiStatusResponse,
} from '../services/geminiService';

export interface ModalTestState {
  status: 'idle' | 'testing' | 'valid' | 'invalid';
  message?: string;
}

interface ApiKeyModalProps {
  isOpen: boolean;
  currentKey: string;
  serverKeyConfigured: boolean;
  lastTestState: ModalTestState;
  onClose: () => void;
  onSaveKey: (cleanedKey: string, testState: ModalTestState, status?: AiStatusResponse) => void;
  onClearKey: () => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  currentKey,
  serverKeyConfigured,
  lastTestState,
  onClose,
  onSaveKey,
  onClearKey,
}) => {
  const [draftKey, setDraftKey] = useState(currentKey);
  const [showKey, setShowKey] = useState(false);
  const [testState, setTestState] = useState<ModalTestState>(lastTestState);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraftKey(currentKey);
      setTestState(lastTestState);
      setShowKey(false);
    }
  }, [isOpen, currentKey, lastTestState]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isTesting = testState.status === 'testing';

  const handleTest = async () => {
    const cleaned = sanitizeUserApiKey(draftKey);
    if (!cleaned) {
      setTestState({
        status: 'invalid',
        message: 'Enter a Gemini API key before testing.',
      });
      return;
    }

    setDraftKey(cleaned);
    setTestState({ status: 'testing', message: 'Verifying key with server...' });
    const status = await checkAiStatus(cleaned);

    if (status.valid) {
      const next: ModalTestState = { status: 'valid', message: 'Connected — key is valid.' };
      setTestState(next);
      onSaveKey(cleaned, next, status);
    } else {
      setTestState({
        status: 'invalid',
        message: status.error || 'Could not verify this Gemini API key.',
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeUserApiKey(draftKey);
    if (!cleaned) {
      onClearKey();
      setTestState({ status: 'idle' });
      onClose();
      return;
    }
    const nextTestState: ModalTestState =
      cleaned === currentKey ? testState : { status: 'idle' };
    onSaveKey(cleaned, nextTestState);
    onClose();
  };

  const handleClear = () => {
    setDraftKey('');
    setTestState({ status: 'idle' });
    onClearKey();
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-white/10 bg-[#0C0C0D] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E09F3E]/30 bg-[#E09F3E]/15 text-[#E09F3E]">
              <KeyRound className="h-3.5 w-3.5" />
            </div>
            <h2 id="byok-modal-title" className="text-sm font-semibold text-zinc-100">
              Gemini API Key
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key modal"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 px-5 py-5">
          <div className="space-y-2">
            <label
              htmlFor="lutoria-gemini-key-input"
              className="block text-xs font-medium text-zinc-300"
            >
              Your Gemini API key
            </label>
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                id="lutoria-gemini-key-input"
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => {
                  setDraftKey(e.target.value);
                  if (testState.status !== 'idle') {
                    setTestState({ status: 'idle' });
                  }
                }}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-white/15 bg-[#050505] py-2.5 pl-3.5 pr-10 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-[#E09F3E] focus:outline-none focus:ring-1 focus:ring-[#E09F3E]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded text-zinc-500 transition-colors hover:text-zinc-200"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Your key is stored locally in your browser and sent only per-request to process your image. It is never saved on the server.
            </p>
          </div>

          {/* Test Status */}
          {testState.status !== 'idle' && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                testState.status === 'valid'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : testState.status === 'testing'
                  ? 'border-white/10 bg-white/[0.04] text-zinc-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {testState.status === 'testing' && (
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#E09F3E]" />
                )}
                {testState.status === 'valid' && (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                )}
                {testState.status === 'invalid' && (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
                )}
                <span className="break-words leading-relaxed">{testState.message}</span>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTest}
                disabled={isTesting || !draftKey.trim()}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/30 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
              >
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5 text-[#E09F3E]" />
                )}
                Test Key
              </button>
              {(currentKey || draftKey) && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-200 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Key
                </button>
              )}
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#F4F4F5] px-4 py-2 text-xs font-semibold text-[#050505] transition-colors hover:bg-white whitespace-nowrap"
            >
              Save Key
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
