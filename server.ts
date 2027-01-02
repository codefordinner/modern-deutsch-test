import express from 'express';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { createServer as createViteServer } from 'vite';
import { config } from './backend/src/config';
import { runServer } from './backend/src/server';

function ensureDatabase() {
  const dbPath = decodeURIComponent(config.databaseUrl.slice(5).split('?')[0]);
  // Prisma resolves relative paths from the schema directory.
  const resolved = path.resolve(process.cwd(), 'backend', 'prisma', dbPath);
  const databaseIsEmpty = !fs.existsSync(resolved) || fs.statSync(resolved).size === 0;
  const env = { ...process.env, DATABASE_URL: config.databaseUrl };
  execSync('npx prisma db push --schema=backend/prisma/schema.prisma --accept-data-loss --skip-generate', {
    stdio: 'inherit', env,
  });
  if (databaseIsEmpty) {
    execSync('npx tsx backend/prisma/seed.ts', { stdio: 'inherit', env });
  }
}

void runServer('combined', async (app) => {
  ensureDatabase();
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API-маршрут не найден' }));
  if (!config.production) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
      root: path.resolve(process.cwd(), 'frontend'),
    });
    app.use(vite.middlewares);
    return () => vite.close();
  }
  const distPath = path.join(process.cwd(), 'frontend', 'dist');
  app.use(express.static(distPath));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
});
