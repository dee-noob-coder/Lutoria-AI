import { runServerImageGrade } from '../../server/geminiHandler.js';

export const config = { maxDuration: 60 };

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(400, {
      code: 'INVALID_JSON',
      message: 'Invalid JSON request body.',
      error: 'Invalid JSON request body.',
    });
  }
  // userApiKey is used only for this request inside runServerImageGrade;
  // it is never logged, cached, or stored.
  const result = await runServerImageGrade(body);
  return jsonResponse(result.status, result.payload);
}

export async function GET(): Promise<Response> {
  return jsonResponse(405, {
    code: 'METHOD_NOT_ALLOWED',
    message: 'Use POST for AI image grading.',
    error: 'Use POST for AI image grading.',
  });
}
