import express from 'express';
import apiRouter from './api';
import { apiErrorHandler } from './middleware/errorHandler';
import { requireAdmin, requireLearner } from './middleware/auth.middleware';
import { requireHermesToken } from './routes/internal.routes';
import { invalidateWordIdCache } from './services/wordIdCache';

/**
 * Single source of truth for building the Express app, shared by both entry
 * points (server.ts for dev / single-process and index.ts for the Docker image),
 * so middleware, body limits, mount paths and the error handler can't drift apart.
 */
export function createApp(trustProxy = 0, isReady = () => true) {
  const app = express();
  if (trustProxy > 0) app.set('trust proxy', trustProxy);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', message: 'Backend is running!' });
  });
  // Gate requests before authentication, body parsing and the SPA fallback.
  app.use((_req, res, next) => {
    if (isReady()) return next();
    res.set('Cache-Control', 'no-store').status(503).json({
      status: 'not_ready', error: 'Сервер пока не готов к работе',
    });
  });
  app.get('/api/ready', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ready' });
  });

  // Large payloads are confined to the routes that accept bulk imports or
  // base64-encoded pictures; unrelated API requests keep Express's small limit.
  app.use('/api/internal/telegram/confirm', express.json({ limit: '1kb' }));
  app.use('/api/words/import', requireAdmin, express.json({ limit: '6mb' }));
  app.use('/api/words/bulk', requireAdmin, express.json({ limit: '1mb' }));
  app.use('/api/words/duplicates/merge', requireAdmin, express.json({ limit: '1mb' }));
  app.use('/api/words/ai', requireAdmin, express.json({ limit: '1mb' }));
  app.use('/api/internal/word-import', requireHermesToken, express.json({ limit: '6mb' }));
  app.use('/api/pictures', requireLearner, express.json({ limit: '6mb' }));
  // SRS sync sends a complete snapshot when a device's revision is stale;
  // allow large dictionaries without raising the limit for other API routes.
  app.use('/api/learner-auth/progress/srs', requireLearner, express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', (req, res, next) => {
    res.once('finish', () => {
      if (req.method !== 'GET' && res.statusCode < 400 &&
          (/^\/api\/words(?:\/|$)/.test(req.originalUrl) || req.originalUrl.startsWith('/api/internal/word-import'))) {
        invalidateWordIdCache();
      }
    });
    next();
  });

  app.use('/api', apiRouter);
  app.use('/api', apiErrorHandler);

  return app;
}
