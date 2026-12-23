import { GoogleGenAI } from '@google/genai';
import type { BalanceMode } from '../types.ts';

const TEST_MODEL = 'gemini-helium';
const IMAGE_EDIT_MODEL = 'gemini-3.1-flash-lite-image';
const MAX_BASE64_LENGTH = 8_000_000; // ~6 MB decoded JPEG
const BASE64_PATTERN = /^[A-Za-z0-9+/=\s]+$/;

const SUPPORTED_ASPECT_RATIOS: Array<{ label: string; value: number }> = [
  { label: '1:1', value: 1 },
  { label: '2:3', value: 2 / 3 },
  { label: '3:2', value: 3 / 2 },
  { label: '3:4', value: 3 / 4 },
  { label: '4:3', value: 4 / 3 },
  { label: '4:5', value: 4 / 5 },
  { label: '5:4', value: 5 / 4 },
  { label: '9:16', value: 9 / 16 },
  { label: '16:9', value: 16 / 9 },
  { label: '21:9', value: 21 / 9 },
];

export interface ServerStatusPayload {
  serverKeyConfigured: boolean;
  usingUserKey: boolean;
  aiAvailable: boolean;
  valid?: boolean;
  error?: string;
}

export interface ServerGradeSuccess {
  imageDataUrl: string;
  model: string;
  note: string | null;
  usedUserKey: boolean;
}

export interface ServerGradeError {
  code?: string;
  message: string;
  error: string;
}

/**
 * Strips whitespace and any non-printable / non-ASCII characters.
 * Never logs, caches, or persists the returned key.
 */
function sanitizeApiKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^\x21-\x7E]/g, '');
  if (!cleaned || cleaned === 'PLACEHOLDER_API_KEY') return '';
  return cleaned;
}

function redactKey(text: string, key: string): string {
  if (!key || !text) return text;
  return text.split(key).join('[REDACTED]');
}

function pickClosestAspectRatio(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '16:9';
  }
  const ratio = width / height;
  let best = SUPPORTED_ASPECT_RATIOS[0];
  let minDiff = Math.abs(Math.log(ratio / best.value));
  for (const candidate of SUPPORTED_ASPECT_RATIOS) {
    const diff = Math.abs(Math.log(ratio / candidate.value));
    if (diff < minDiff) {
      minDiff = diff;
      best = candidate;
    }
  }
  return best.label;
}

function cleanBase64(input: string): string {
  const idx = input.indexOf(',');
  return (idx >= 0 ? input.slice(idx + 1) : input).trim();
}

function validateBase64Image(
  value: unknown,
  fieldName: string
): { data?: string; error?: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { error: `Missing ${fieldName} image payload.` };
  }
  const cleaned = cleanBase64(value);
  if (cleaned.length === 0 || cleaned.length > MAX_BASE64_LENGTH) {
    return { error: `${fieldName} image payload exceeds size limit.` };
  }
  if (!BASE64_PATTERN.test(cleaned)) {
    return { error: `Invalid base64 encoding for ${fieldName}.` };
  }
  return { data: cleaned };
}

function buildColoristPrompt(
  target:
    | { kind: 'preset'; name: string; aiLookPrompt: string }
    | { kind: 'reference' },
  balanceMode: BalanceMode
): string {
  const intensityDirective =
    balanceMode === 'auto'
      ? 'Strength: Auto-Balanced (~75-85% natural theatrical blend). Keep contrast disciplined, shadows open with detail, and skin tones believable.'
      : 'Strength: Full Strength (100% expressive cinematic film grade). Commit fully to the signature palette and contrast curve while still avoiding harsh clipping.';

  const preservationRules =
    'STRICT PRESERVATION: You are performing a pure Digital Intermediate (DI) color grade ONLY. Keep the exact same composition, framing, aspect ratio, crop, camera angle, lighting geometry, faces, expressions, hair, clothing, objects, hands, text, and background pixels in the exact same positions. Do NOT add, remove, redraw, warp, or hallucinate any subject or detail. Only modify color grading, exposure balance, contrast curve, white balance, split toning, saturation, highlight rolloff, shadow depth, and subtle organic film grain.';

  if (target.kind === 'preset') {
    return [
      `Apply a professional feature-film color grade to the provided photograph using the "${target.name}" look.`,
      target.aiLookPrompt,
      intensityDirective,
      preservationRules,
    ].join('\n\n');
  }

  return [
    'Image 1 is the SOURCE photograph to color grade. Image 2 is the REFERENCE mood frame.',
    'Analyze Image 2 strictly for its color palette, shadow tint, midtone warmth/coolness, highlight rolloff, contrast curve, saturation density, and film grain character — then transfer that exact cinematic color grade onto Image 1.',
    'Skin-tone protection: keep faces and skin in Image 1 natural, healthy, and true-to-life, avoiding muddy or neon casts. Keep shadow detail open and highlights smoothly rolled off.',
    intensityDirective,
    preservationRules,
  ].join('\n\n');
}

function extractHttpStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; code?: unknown };
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status <= 599) {
      return rec.status;
    }
    if (typeof rec.code === 'number' && rec.code >= 400 && rec.code <= 599) {
      return rec.code;
    }
  }
  return 502;
}

export function getServerApiKey(overrideKey?: string): string {
  return sanitizeApiKey(overrideKey ?? process.env.GEMINI_API_KEY);
}

export function isGeminiConfigured(overrideKey?: string): boolean {
  return getServerApiKey(overrideKey).length > 0;
}

function resolveApiKey(
  rawUserApiKey: unknown,
  overrideServerKey?: string
): { apiKey: string; usingUserKey: boolean; serverKeyConfigured: boolean } {
  const serverKey = getServerApiKey(overrideServerKey);
  const userKey = sanitizeApiKey(rawUserApiKey);
  if (userKey) {
    return {
      apiKey: userKey,
      usingUserKey: true,
      serverKeyConfigured: Boolean(serverKey),
    };
  }
  return {
    apiKey: serverKey,
    usingUserKey: false,
    serverKeyConfigured: Boolean(serverKey),
  };
}

/**
 * Handles GET/POST /api/gemini/status.
 * When `userApiKey` is supplied in the POST body, runs a lightweight per-request
 * Gemini check without logging, caching, or storing the key.
 */
export async function runServerStatusCheck(
  body?: unknown,
  overrideServerKey?: string
): Promise<{ status: number; payload: ServerStatusPayload }> {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const hasUserKeyField =
    typeof record.userApiKey === 'string' && record.userApiKey.trim().length > 0;
  const userKey = sanitizeApiKey(record.userApiKey);
  const serverKeyConfigured = isGeminiConfigured(overrideServerKey);

  // If the caller sent a userApiKey string to test, verify it right now
  if (hasUserKeyField) {
    if (!userKey) {
      return {
        status: 400,
        payload: {
          serverKeyConfigured,
          usingUserKey: false,
          aiAvailable: serverKeyConfigured,
          valid: false,
          error: 'Invalid API key format. Re-paste without spaces or unsupported symbols.',
        },
      };
    }

    const ai = new GoogleGenAI({
      apiKey: userKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 15_000,
      },
    });

    try {
      await ai.interactions.create({
        model: TEST_MODEL,
        input: 'Reply OK',
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      });

      return {
        status: 200,
        payload: {
          serverKeyConfigured,
          usingUserKey: true,
          aiAvailable: true,
          valid: true,
        },
      };
    } catch (err) {
      const status = extractHttpStatus(err);
      const rawDetail =
        err instanceof Error && err.message ? err.message : 'Unable to verify API key.';
      const safeDetail = redactKey(rawDetail, userKey).slice(0, 260);
      return {
        status: status >= 400 && status <= 599 ? status : 502,
        payload: {
          serverKeyConfigured,
          usingUserKey: false,
          aiAvailable: serverKeyConfigured,
          valid: false,
          error: `HTTP ${status}: ${safeDetail}`,
        },
      };
    }
  }

  return {
    status: 200,
    payload: {
      serverKeyConfigured,
      usingUserKey: false,
      aiAvailable: serverKeyConfigured,
    },
  };
}

export async function runServerImageGrade(
  body: unknown,
  overrideServerKey?: string
): Promise<{ status: number; payload: ServerGradeSuccess | ServerGradeError }> {
  if (!body || typeof body !== 'object') {
    return {
      status: 400,
      payload: {
        code: 'INVALID_BODY',
        message: 'Invalid JSON request body.',
        error: 'Invalid JSON request body.',
      },
    };
  }

  const record = body as Record<string, unknown>;
  const { apiKey, usingUserKey } = resolveApiKey(record.userApiKey, overrideServerKey);

  if (!apiKey) {
    const message =
      'No Gemini API key is configured. Add your own key with the API Key button or switch to Local WebGL mode.';
    return {
      status: 401,
      payload: {
        code: 'NO_API_KEY',
        message,
        error: message,
      },
    };
  }

  const sourceCheck = validateBase64Image(record.sourceBase64, 'sourceBase64');
  if (sourceCheck.error || !sourceCheck.data) {
    const msg = sourceCheck.error ?? 'Invalid sourceBase64 payload.';
    return {
      status: 400,
      payload: {
        code: 'INVALID_IMAGE',
        message: msg,
        error: msg,
      },
    };
  }

  const sourceWidth = typeof record.sourceWidth === 'number' ? record.sourceWidth : 16;
  const sourceHeight = typeof record.sourceHeight === 'number' ? record.sourceHeight : 9;
  const balanceMode: BalanceMode = record.balanceMode === 'full' ? 'full' : 'auto';
  const rawTarget = record.target;

  if (!rawTarget || typeof rawTarget !== 'object') {
    const msg = 'Missing target object.';
    return {
      status: 400,
      payload: { code: 'INVALID_TARGET', message: msg, error: msg },
    };
  }

  const targetObj = rawTarget as Record<string, unknown>;
  const input: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [
    {
      type: 'image',
      mime_type: 'image/jpeg',
      data: sourceCheck.data,
    },
  ];

  let promptTarget:
    | { kind: 'preset'; name: string; aiLookPrompt: string }
    | { kind: 'reference' };

  if (targetObj.kind === 'preset') {
    const name = typeof targetObj.name === 'string' ? targetObj.name.trim().slice(0, 80) : '';
    const aiLookPrompt =
      typeof targetObj.aiLookPrompt === 'string'
        ? targetObj.aiLookPrompt.trim().slice(0, 1800)
        : '';
    if (!name || !aiLookPrompt) {
      const msg = 'Preset target requires name and aiLookPrompt.';
      return {
        status: 400,
        payload: { code: 'INVALID_TARGET', message: msg, error: msg },
      };
    }
    promptTarget = { kind: 'preset', name, aiLookPrompt };
  } else if (targetObj.kind === 'reference') {
    const refCheck = validateBase64Image(targetObj.refBase64, 'refBase64');
    if (refCheck.error || !refCheck.data) {
      const msg = refCheck.error ?? 'Invalid refBase64 payload.';
      return {
        status: 400,
        payload: { code: 'INVALID_IMAGE', message: msg, error: msg },
      };
    }
    input.push({
      type: 'image',
      mime_type: 'image/jpeg',
      data: refCheck.data,
    });
    promptTarget = { kind: 'reference' };
  } else {
    const msg = 'Unsupported target kind.';
    return {
      status: 400,
      payload: { code: 'INVALID_TARGET', message: msg, error: msg },
    };
  }

  input.push({
    type: 'text',
    text: buildColoristPrompt(promptTarget, balanceMode),
  });

  const aspectRatio = pickClosestAspectRatio(sourceWidth, sourceHeight);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 60_000,
    },
  });

  try {
    const interaction = await ai.interactions.create({
      model: IMAGE_EDIT_MODEL,
      input,
      response_format: {
        type: 'image',
        aspect_ratio: aspectRatio,
      },
      store: false,
    });

    let imageDataUrl: string | null = null;
    if (interaction.output_image?.data) {
      const mime = interaction.output_image.mime_type || 'image/png';
      imageDataUrl = `data:${mime};base64,${interaction.output_image.data}`;
    } else if (Array.isArray(interaction.steps)) {
      for (let i = interaction.steps.length - 1; i >= 0; i--) {
        const step = interaction.steps[i];
        if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
        for (const block of step.content) {
          if (block.type === 'image' && block.data) {
            const mime = block.mime_type || 'image/png';
            imageDataUrl = `data:${mime};base64,${block.data}`;
            break;
          }
        }
        if (imageDataUrl) break;
      }
    }

    if (!imageDataUrl) {
      const text = interaction.output_text?.trim();
      const msg = text
        ? `Gemini did not return a graded image. Response: ${text.slice(0, 220)}`
        : `Gemini completed without returning an image (${interaction.status ?? 'NO_IMAGE'}).`;
      return {
        status: 502,
        payload: {
          code: 'NO_IMAGE',
          message: msg,
          error: msg,
        },
      };
    }

    const rawNote = interaction.output_text?.trim() || '';
    const note = rawNote ? rawNote.slice(0, 180) : null;

    return {
      status: 200,
      payload: {
        imageDataUrl,
        model: IMAGE_EDIT_MODEL,
        note,
        usedUserKey: usingUserKey,
      },
    };
  } catch (err) {
    const status = extractHttpStatus(err);
    const rawDetail =
      err instanceof Error && err.message ? err.message : 'Upstream Gemini error.';
    const safeDetail = redactKey(rawDetail, apiKey);

    if (status === 401 || status === 403) {
      const msg = usingUserKey
        ? `HTTP ${status}: Your Gemini API key was rejected. Check or replace it in API Key settings. (${safeDetail})`
        : `HTTP ${status}: Server Gemini API key was rejected. Check GEMINI_API_KEY in Settings > Secrets. (${safeDetail})`;
      return {
        status,
        payload: { code: 'UNAUTHORIZED', message: msg, error: msg },
      };
    }
    if (status === 429) {
      const msg = usingUserKey
        ? `HTTP 429: Quota or rate limit reached for your Gemini API key. Image editing (${IMAGE_EDIT_MODEL}) requires a billing-enabled (paid tier) key in Google AI Studio. (${safeDetail})`
        : `HTTP 429: Server Gemini API quota or rate limit reached. Image editing (${IMAGE_EDIT_MODEL}) requires a billing-enabled key in Settings > Secrets. (${safeDetail})`;
      return {
        status: 429,
        payload: { code: 'QUOTA_EXCEEDED', message: msg, error: msg },
      };
    }
    console.error('Server Gemini image grade failed:', safeDetail);
    const msg = `HTTP ${status}: ${safeDetail}`;
    return {
      status,
      payload: { code: 'UPSTREAM_ERROR', message: msg, error: msg },
    };
  }
}
