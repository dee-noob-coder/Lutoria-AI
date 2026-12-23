import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { runServerImageGrade, runServerStatusCheck } from './server/geminiHandler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16mb' }));

app.get('/api/gemini/status', async (_req, res) => {
  const result = await runServerStatusCheck();
  res.status(result.status).json(result.payload);
});

app.post('/api/gemini/status', async (req, res) => {
  const result = await runServerStatusCheck(req.body);
  res.status(result.status).json(result.payload);
});

app.post('/api/gemini/grade', async (req, res) => {
  const result = await runServerImageGrade(req.body);
  res.status(result.status).json(result.payload);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use(express.static(distDir));

app.use((_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Lutoria AI server listening on http://0.0.0.0:${port}`);
});
