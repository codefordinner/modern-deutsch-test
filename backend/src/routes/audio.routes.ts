import { Router, Request, Response } from 'express';
import { requireAdmin, requireLearner } from '../middleware/auth.middleware';
import { rateLimit } from 'express-rate-limit';
import { audioCacheStats, clearAudioCache, fillMissingAudioCache, generateAudioPreview, getAudioRegenerationJob, getOrCreateAudioWithKey, resolveAudioCacheKey, MAX_AUDIO_TEXT_LENGTH, startAudioRegeneration } from '../services/audio';
import { isAudioKind, sanitizeAudioSettings } from '../services/audioSettings';

const router = Router();
const audioLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Слишком много запросов озвучки. Подождите минуту.' },
});

// The public endpoint is cheap for a real learner (a word or short phrase) but an
// unlimited length lets anyone synthesize arbitrary 10k-char strings and bloat the
// SQLite cache. Keep the public ceiling short; the admin preview keeps its own,
// larger limit (MAX_AUDIO_TEXT_LENGTH).
const MAX_PUBLIC_AUDIO_TEXT_LENGTH = 200;

const redirectToCurrentAudioKey = async (req: Request, res: Response, next: () => void) => {
  const text = typeof req.query.text === 'string' ? req.query.text : '';
  const kind = req.query.kind === 'sentence' ? 'sentence' : 'word';
  try {
    const cacheKey = await resolveAudioCacheKey(text, kind);
    if (req.query.k !== cacheKey) {
      const params = new URLSearchParams({ text, kind, k: cacheKey });
      res.setHeader('Cache-Control', 'no-cache');
      res.redirect(302, `${req.baseUrl}${req.path}?${params.toString()}`);
      return;
    }
    res.locals.audioCacheKey = cacheKey;
    next();
  } catch (error) {
    console.error('[audio] cache key resolution failed:', error);
    res.status(502).json({ error: 'Не удалось сгенерировать озвучку' });
  }
};

router.get('/admin/stats', requireAdmin, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await audioCacheStats()); } catch { res.status(500).json({ error: 'Не удалось прочитать кэш озвучки' }); }
});

router.delete('/admin/cache', requireAdmin, async (req, res) => {
  if (!isAudioKind(req.query.kind)) return res.status(400).json({ error: 'Неизвестный тип озвучки' });
  try { return res.json({ count: await clearAudioCache(req.query.kind) }); }
  catch (error) {
    if (error instanceof Error && error.message === 'AUDIO_JOB_RUNNING') return res.status(409).json({ error: 'Дождитесь завершения генерации озвучки' });
    return res.status(500).json({ error: 'Не удалось очистить кэш озвучки' });
  }
});

router.get('/admin/regenerate-words', requireAdmin, async (req, res) => {
  if (!isAudioKind(req.query.kind)) return res.status(400).json({ error: 'Неизвестный тип озвучки' });
  res.set('Cache-Control', 'no-store');
  try { return res.json({ job: await getAudioRegenerationJob(req.query.kind) }); } catch { return res.status(500).json({ error: 'Не удалось прочитать состояние генерации' }); }
});

router.post('/admin/regenerate-words', requireAdmin, async (req, res) => {
  if (!isAudioKind(req.body?.kind)) return res.status(400).json({ error: 'Неизвестный тип озвучки' });
  try { return res.status(202).json(await startAudioRegeneration(req.body.kind)); } catch { return res.status(502).json({ error: 'Не удалось запустить генерацию озвучки' }); }
});

router.post('/admin/fill-missing', requireAdmin, async (req, res) => {
  if (!isAudioKind(req.body?.kind)) return res.status(400).json({ error: 'Неизвестный тип озвучки' });
  try { return res.status(202).json(await fillMissingAudioCache(req.body.kind)); } catch { return res.status(502).json({ error: 'Не удалось дополнить кэш озвучки' }); }
});

router.post('/admin/preview', requireAdmin, async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const settings = sanitizeAudioSettings(req.body?.settings);
  if (!text.trim() || text.length > MAX_AUDIO_TEXT_LENGTH || !settings) {
    return res.status(400).json({ error: 'Некорректный текст или параметры озвучки' });
  }
  try {
    res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }).send(await generateAudioPreview(text, settings));
  } catch (error) {
    console.error('[audio] preview failed:', error);
    res.status(502).json({ error: 'Не удалось прослушать тестовую озвучку' });
  }
});

// Keep this catch-all route after the admin routes: Express treats `/` as a
// prefix inside a router, so putting it first would intercept `/admin/stats`.
router.get('/', requireLearner, redirectToCurrentAudioKey, audioLimiter, async (req: Request, res: Response) => {
  const text = typeof req.query.text === 'string' ? req.query.text : '';
  const kind = req.query.kind === 'sentence' ? 'sentence' : 'word';
  if (!text.trim() || text.length > MAX_PUBLIC_AUDIO_TEXT_LENGTH) {
    return res.status(400).json({ error: 'Текст для озвучки должен быть не длиннее 200 символов' });
  }
  try {
    const result = await getOrCreateAudioWithKey(text, kind);
    // Audio still requires a learner session; do not allow shared caches to
    // serve it to another client, even though its content-addressed URL is stable.
    res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, max-age=3600, immutable', ETag: `"${result.cacheKey}"` }).send(result.audio);
  } catch (error) {
    console.error('[audio] generation failed:', error);
    res.status(502).json({ error: 'Не удалось сгенерировать озвучку' });
  }
});

export default router;
