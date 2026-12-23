import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { runServerImageGrade, runServerStatusCheck } from './server/geminiHandler.ts';

const MAX_BODY_BYTES = 16 * 1024 * 1024;

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

export default defineConfig(({ mode }) => {
  // Server-only env lookup for Vite dev middleware — never injected into client bundles.
  const serverEnv = loadEnv(mode, process.cwd(), 'GEMINI_');
  const getDevKey = () => (process.env.GEMINI_API_KEY || serverEnv.GEMINI_API_KEY || '').trim();

  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [
      react(),
      {
        name: 'lutoria-server-gemini-api',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url ?? '').split('?')[0];

            if (urlPath === '/api/gemini/status' && req.method === 'GET') {
              runServerStatusCheck(undefined, getDevKey())
                .then((result) => sendJson(res, result.status, result.payload))
                .catch(() => sendJson(res, 500, { error: 'Unexpected server error.' }));
              return;
            }

            if (urlPath === '/api/gemini/status' && req.method === 'POST') {
              readJsonBody(req)
                .then((body) => runServerStatusCheck(body, getDevKey()))
                .then((result) => sendJson(res, result.status, result.payload))
                .catch((err: unknown) => {
                  const message = err instanceof Error ? err.message : '';
                  if (message === 'INVALID_JSON') {
                    sendJson(res, 400, { error: 'Invalid JSON request body.' });
                    return;
                  }
                  sendJson(res, 500, { error: 'Unexpected server error.' });
                });
              return;
            }

            if (urlPath === '/api/gemini/grade' && req.method === 'POST') {
              readJsonBody(req)
                .then((body) => runServerImageGrade(body, getDevKey()))
                .then((result) => sendJson(res, result.status, result.payload))
                .catch((err: unknown) => {
                  const message = err instanceof Error ? err.message : '';
                  if (message === 'PAYLOAD_TOO_LARGE') {
                    sendJson(res, 413, { error: 'Request payload is too large.' });
                    return;
                  }
                  if (message === 'INVALID_JSON') {
                    sendJson(res, 400, { error: 'Invalid JSON request body.' });
                    return;
                  }
                  sendJson(res, 500, { error: 'Unexpected server error.' });
                });
              return;
            }

            next();
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
