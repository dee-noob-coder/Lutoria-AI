import { runServerStatusCheck } from '../../server/geminiHandler.ts';

export const config = { maxDuration: 30 };

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(): Promise<Response> {
  const result = await runServerStatusCheck();
  return jsonResponse(result.status, result.payload);
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    const text = await request.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return jsonResponse(400, {
      serverKeyConfigured: false,
      usingUserKey: false,
      aiAvailable: false,
      valid: false,
      error: 'Invalid JSON request body.',
    });
  }
  // userApiKey is used only for this request inside runServerStatusCheck;
  // it is never logged, cached, or stored.
  const result = await runServerStatusCheck(body);
  return jsonResponse(result.status, result.payload);
}
