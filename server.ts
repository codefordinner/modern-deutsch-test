import express from 'express';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { createServer as createViteServer } from 'vite';
import { config, serverOptions } from './backend/src/config';
import { createApp } from './backend/src/app';
import { tuneSqlite } from './backend/src/db';
import { backfillPartOfSpeech } from './backend/src/services/backfillPartOfSpeech';
import { backfillNormalizedKeys } from './backend/src/services/backfillNormalizedKeys';
import { resumeAudioRegeneration } from './backend/src/services/audio';
import { recoverAIBulkJobs } from './backend/src/services/aiBulkJobs';
import { startTelegramAuthCleanup } from './backend/src/services/telegramAuthCleanup';
import { backfillProgressCounters } from './backend/src/services/learnerProgress';
import { readStored as readAIStoredSettings } from './backend/src/services/aiSettings';
import { resumeListeningGenerations } from './backend/src/services/listeningGeneration';

function ensureDatabase() {
  try {
    const dbPath = decodeURIComponent(config.databaseUrl.slice(5).split('?')[0]);
    // Prisma resolves relative paths from the schema directory.
    const resolved = path.resolve(process.cwd(), 'backend', 'prisma', dbPath);
    const databaseIsEmpty = !fs.existsSync(resolved) || fs.statSync(resolved).size === 0;
    const env = { ...process.env, DATABASE_URL: config.databaseUrl };
    execSync('npx prisma db push --schema=backend/prisma/schema.prisma --accept-data-loss --skip-generate', {
      stdio: 'inherit', env,
    });
    if (databaseIsEmpty) {
      console.log('[db] Initializing SQLite database schema...');
      try {
        execSync('npx tsx backend/prisma/seed.ts', { stdio: 'inherit', env });
      } catch (seedErr) {
        console.warn('[db] Seed warning:', seedErr);
      }
    }
  } catch (err) {
    console.warn('[db] Database auto-sync warning:', err);
  }
}

async function startServer() {
  try {
    ensureDatabase();

    const { port, host, trustProxy } = serverOptions('combined');
    const app = createApp(trustProxy);
    app.use('/api', (_req, res) => res.status(404).json({ error: 'API-маршрут не найден' }));

    // Serve Vite Dev Server or Production Static Build
    if (!config.production) {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
        root: path.resolve(process.cwd(), 'frontend'),
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(process.cwd(), 'frontend', 'dist');
      app.use(express.static(distPath));
      app.get('/{*splat}', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    app.listen({ port, host }, () => {
      console.log(`Server running on http://${host}:${port}`);
      tuneSqlite()
        .catch((error) => console.error('[db] sqlite tuning failed:', error))
        .then(() => {
          readAIStoredSettings().catch((error) => console.error('[ai] settings initialization failed:', error));
          backfillPartOfSpeech().catch((error) => console.error('[partOfSpeech] backfill failed:', error));
          backfillNormalizedKeys().catch((error) => console.error('[normalizedKeys] backfill failed:', error));
          resumeAudioRegeneration().catch((error) => console.error('[audio] regeneration resume failed:', error));
          recoverAIBulkJobs().catch((error) => console.error('[ai] bulk job recovery failed:', error));
          resumeListeningGenerations();
          backfillProgressCounters().catch((error) => console.error('[progress] counter backfill failed:', error));
          startTelegramAuthCleanup();
        });
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
