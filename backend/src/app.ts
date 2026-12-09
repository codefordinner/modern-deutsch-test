import express from 'express';
import cors from 'cors';
import apiRouter from './api';
import { apiErrorHandler } from './middleware/errorHandler';

/**
 * Single source of truth for building the Express app, shared by both entry
 * points (server.ts for dev / single-process and index.ts for the Docker image),
 * so middleware, body limits, mount paths and the error handler can't drift apart.
 */
export function createApp() {
  const app = express();

  // TRUST_PROXY is configured by the caller BEFORE createApp, because each entry
  // point has a different default (0 for server.ts, 1 behind nginx in index.ts).
  app.use(cors());
  // Large payloads are confined to the routes that accept bulk imports or
  // base64-encoded pictures; unrelated API requests keep Express's small limit.
  app.use('/api/internal/telegram/confirm', express.json({ limit: '1kb' }));
  app.use('/api/words/import', express.json({ limit: '6mb' }));
  app.use('/api/internal/word-import', express.json({ limit: '6mb' }));
  app.use('/api/pictures', express.json({ limit: '6mb' }));
  // SRS sync sends a complete snapshot when a device's revision is stale;
  // allow large dictionaries without raising the limit for other API routes.
  app.use('/api/learner-auth/progress/srs', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', message: 'Backend is running!' });
  });

  app.use('/api', apiRouter);
  app.use('/api', apiErrorHandler);

  return app;
}
