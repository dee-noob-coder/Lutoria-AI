import type { AiGradeTarget, BalanceMode } from '../types';

export const GEMINI_STORAGE_KEY = 'lutoria_gemini_key';

export interface GeminiApiError extends Error {
  status?: number;
  code?: string;
}

const createApiError = (message: string, status?: number, code?: string): GeminiApiError => {
  const err = new Error(message) as GeminiApiError;
  err.status = status;
  err.code = code;
  return err;
};

/**
 * Strips whitespace and any non-printable / non-ASCII characters so copy/paste
 * artifacts never break requests.
 */
export function sanitizeUserApiKey(rawKey: string): string {
  return rawKey.trim().replace(/[^\x21-\x7E]/g, '');
}

export function getStoredUserApiKey(): string {
  try {
    return sanitizeUserApiKey(window.localStorage.getItem(GEMINI_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveStoredUserApiKey(rawKey: string): string {
  const cleaned = sanitizeUserApiKey(rawKey);
  try {
    if (cleaned) {
      window.localStorage.setItem(GEMINI_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(GEMINI_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
  return cleaned;
}

export function clearStoredUserApiKey(): void {
  try {
    window.localStorage.removeItem(GEMINI_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface AiStatusResponse {
  serverKeyConfigured: boolean;
  usingUserKey: boolean;
  aiAvailable: boolean;
  valid?: boolean;
  error?: string;
}

/**
 * Checks AI grading availability on the server.
 * When `userApiKey` is provided, sends it ONLY in the POST JSON body
 * (never in HTTP headers) to verify it via a lightweight server-side Gemini call.
 */
export async function checkAiStatus(userApiKey?: string): Promise<AiStatusResponse> {
  const cleaned = userApiKey ? sanitizeUserApiKey(userApiKey) : '';

  try {
    const response = cleaned
      ? await fetch('/api/gemini/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userApiKey: cleaned }),
        })
      : await fetch('/api/gemini/status');

    const data = (await response.json()) as Partial<AiStatusResponse>;
    return {
      serverKeyConfigured: Boolean(data.serverKeyConfigured),
      usingUserKey: Boolean(data.usingUserKey),
      aiAvailable: Boolean(data.aiAvailable),
      valid: data.valid,
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch {
    return {
      serverKeyConfigured: false,
      usingUserKey: false,
      aiAvailable: false,
      valid: cleaned ? false : undefined,
      error: cleaned ? 'Network error reaching /api/gemini/status.' : undefined,
    };
  }
}

export interface AiImageGradeOptions {
  sourceBase64: string;
  sourceWidth: number;
  sourceHeight: number;
  target: AiGradeTarget;
  balanceMode: BalanceMode;
  userApiKey?: string;
  timeoutMs?: number;
}

export interface AiImageGradeResult {
  imageDataUrl: string;
  model: string;
  note: string | null;
  usedUserKey: boolean;
}

/**
 * Sends the downscaled frame(s) and optional per-request `userApiKey` in the JSON
 * body to /api/gemini/grade (never in HTTP headers). Propagates exact server error
 * codes (including NO_API_KEY) without silent fallback.
 */
export async function applyAiImageGrade(
  options: AiImageGradeOptions
): Promise<AiImageGradeResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 65000);

  const cleanedKey = options.userApiKey ? sanitizeUserApiKey(options.userApiKey) : '';
  const targetPayload =
    options.target.kind === 'preset'
      ? {
          kind: 'preset' as const,
          name: options.target.preset.name,
          aiLookPrompt: options.target.preset.aiLookPrompt,
        }
      : {
          kind: 'reference' as const,
          refBase64: options.target.refBase64,
        };

  const requestBody: Record<string, unknown> = {
    sourceBase64: options.sourceBase64,
    sourceWidth: options.sourceWidth,
    sourceHeight: options.sourceHeight,
    target: targetPayload,
    balanceMode: options.balanceMode,
  };

  if (cleanedKey) {
    requestBody.userApiKey = cleanedKey;
  }

  let response: Response;
  try {
    response = await fetch('/api/gemini/grade', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw createApiError('Gemini image grade request timed out.', 408, 'TIMEOUT');
    }
    throw createApiError(
      'Network error reaching the server image grading endpoint.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timer);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    throw createApiError(
      `Server returned an unreadable response (HTTP ${response.status}).`,
      response.status
    );
  }

  if (!response.ok) {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    const message =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.error === 'string'
        ? obj.error
        : `Server returned HTTP ${response.status}.`;
    throw createApiError(message, response.status, code);
  }

  const result = payload as Partial<AiImageGradeResult>;
  if (!result.imageDataUrl) {
    throw createApiError('Server response did not include a graded image.', 502, 'NO_IMAGE');
  }

  return {
    imageDataUrl: result.imageDataUrl,
    model: result.model || 'gemini-3.1-flash-lite-image',
    note: result.note ?? null,
    usedUserKey: Boolean(result.usedUserKey),
  };
}