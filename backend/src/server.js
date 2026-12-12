import 'dotenv/config';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { livelihoodRoutes } from './routes/livelihood.js';
import { reliefRoutes } from './routes/relief.js';
import { managedVoiceRoutes } from './routes/managedVoice.js';
import { RequestError } from './services/relief.js';
import { openSupabase } from './services/supabase.js';
import { attachVoiceGateway } from './services/voice.js';

export function createApp(db, { managedVoiceSecret } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, databaseConfigured: !!db }));
  app.use('/api/relief/livelihood', livelihoodRoutes(db));
  app.use('/api/relief', reliefRoutes(db));
  app.use('/api/voice/exotel', managedVoiceRoutes(db, managedVoiceSecret));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));

  const dashboard = fileURLToPath(new URL('../../dashboard/dist/', import.meta.url));
  if (existsSync(resolve(dashboard, 'index.html'))) app.use(express.static(dashboard));

  app.use((error, _req, res, _next) => {
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    if (error.status === 400 || error.status === 413) {
      return res.status(error.status).json({ error: 'Invalid or oversized request body.' });
    }
    console.error('Relief API failed:', error.name);
    return res.status(502).json({ error: 'Relief service temporarily unavailable.' });
  });
  return app;
}

const db = openSupabase({
  url: process.env.SUPABASE_URL,
  publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
});
const app = createApp(db, { managedVoiceSecret: process.env.EXOTEL_MANAGED_TOOL_SECRET });

export default app;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(app);
  attachVoiceGateway(server, db);
  const port = Number(process.env.PORT ?? 3001);
  server.listen(port, () => console.log(`REBOOT relief API listening on port ${port}`));
}
