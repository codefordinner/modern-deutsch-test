import express from 'express';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { createServer as createViteServer } from 'vite';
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

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:./dev.db';
}

function ensureDatabase() {
  try {
    const dbUrl = process.env.DATABASE_URL || '';
    if (dbUrl.startsWith('file:')) {
      const dbPath = decodeURIComponent(dbUrl.replace(/^file:/, '').split('?')[0]);
      // Prisma resolves SQLite paths relative to backend/prisma/schema.prisma,
      // not to the process working directory.
      const resolved = path.resolve(process.cwd(), 'backend', 'prisma', dbPath);
      const databaseIsEmpty = !fs.existsSync(resolved) || fs.statSync(resolved).size === 0;
      // Always apply the current schema. Previously this ran only for a new
      // database, so an existing dev.db never received newly added tables
      // such as AiErrorLog. The error logger then failed while recording and
      // its caller intentionally ignored that secondary failure.
      execSync('npx prisma db push --schema=backend/prisma/schema.prisma --accept-data-loss --skip-generate', {
        stdio: 'inherit',
        env: { ...process.env, DATABASE_URL: dbUrl },
      });
      if (databaseIsEmpty) {
        console.log('[db] Initializing SQLite database schema...');
        try {
          execSync('npx tsx backend/prisma/seed.ts', {
            stdio: 'inherit',
            env: { ...process.env, DATABASE_URL: dbUrl },
          });
        } catch (seedErr) {
          console.warn('[db] Seed warning:', seedErr);
        }
      }
    }
  } catch (err) {
    console.warn('[db] Database auto-sync warning:', err);
  }
}

async function startServer() {
  try {
    ensureDatabase();

    const app = createApp();
    const PORT = Number(process.env.PORT ?? 3000);
    const HOST = process.env.HOST ?? '0.0.0.0';

    // A single Cloudflare Tunnel proxy is the default in this entry point.
    const trustProxy = Number(process.env.TRUST_PROXY ?? 1);
    if (trustProxy > 0) app.set('trust proxy', trustProxy);
    app.use('/api', (_req, res) => res.status(404).json({ error: 'API-маршрут не найден' }));

    // Serve Vite Dev Server or Production Static Build
    if (process.env.NODE_ENV !== 'production') {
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

    app.listen(PORT, HOST, () => {
      console.log(`Server running on http://${HOST}:${PORT}`);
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
