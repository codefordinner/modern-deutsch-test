import { Router, Request, Response } from 'express';
import { requireAdmin } from '../middleware/auth.middleware';
import {
  MAX_BOX_WEIGHT,
  sanitizePromotionThreshold,
  readSrsWeights,
  resetSrsWeights,
  sanitizeWeights,
  writeSrsWeights,
} from '../services/srsSettings';
import {
  isAudioVoice,
  readAudioSettings,
  readAudioVoice,
  resetAudioSettings,
  resetAudioVoice,
  sanitizeAudioSettings,
  writeAudioSettings,
  writeAudioVoice,
} from '../services/audioSettings';
import { checkAISettings, fetchGeminiModels, generateWordFill, readAISettings, resetAIProfile, writeAISettings } from '../services/aiSettings';
import { clearAIErrorLogs, countAIErrorLogs, readAIErrorLogs, recordAIError } from '../services/aiErrorLog';
import { readAIQueue, retryAI, subscribeAIQueue } from '../services/aiQueue';
import { startAIBulkJob, readAIBulkJob } from '../services/aiBulkJobs';
import rateLimit from 'express-rate-limit';

const router = Router();

const wordFillLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Слишком много запросов к ИИ. Подождите минуту.' },
});

router.get('/ai', requireAdmin, async (_req, res) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json(await readAISettings()); }
  catch { res.status(500).json({ error: 'Не удалось загрузить настройки ИИ' }); }
});

router.get('/ai/models', requireAdmin, async (_req, res) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json({ models: await fetchGeminiModels() }); }
  catch (error) {
    // The catalog request has no prompt and is not an AI generation operation;
    // keep it out of the persistent prompt/response diagnostics.
    if (error instanceof Error && error.message === 'MISSING_API_KEY') return res.status(400).json({ error: 'Сначала сохраните ключ Gemini' });
    if (error instanceof Error && error.message === 'INVALID_API_KEY') return res.status(400).json({ error: 'Ключ Gemini недействителен или не имеет доступа' });
    return res.status(502).json({ error: 'Не удалось получить список моделей Gemini' });
  }
});

router.put('/ai', requireAdmin, async (req, res) => {
  try { res.json(await writeAISettings({ profiles: req.body?.profiles ?? {}, apiKey: req.body?.apiKey, requestsPerMinute: req.body?.requestsPerMinute })); }
  catch (error) {
    if (error instanceof Error && error.message === 'INVALID_API_KEY') return res.status(400).json({ error: 'Ключ Gemini должен содержать не менее 10 символов' });
    if (error instanceof Error && error.message === 'INVALID_PROMPT') return res.status(400).json({ error: 'Промпт не должен быть пустым и не может быть длиннее 10 000 символов' });
    if (error instanceof Error && error.message === 'INVALID_PROFILE') return res.status(400).json({ error: 'Неизвестный профиль ИИ' });
    res.status(500).json({ error: 'Не удалось сохранить настройки ИИ' });
  }
});

router.post('/ai/check', requireAdmin, async (_req, res) => {
  try { res.json(await checkAISettings()); }
  catch { res.status(500).json({ error: 'Не удалось проверить настройки ИИ' }); }
});

router.delete('/ai/profile/:profileId', requireAdmin, async (req, res) => {
  try { res.json(await resetAIProfile(req.params.profileId)); }
  catch (error) {
    if (error instanceof Error && error.message === 'INVALID_PROFILE') return res.status(400).json({ error: 'Неизвестный профиль ИИ' });
    res.status(500).json({ error: 'Не удалось сбросить промпт' });
  }
});

router.get('/ai/logs', requireAdmin, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [logs, counts] = await Promise.all([
      readAIErrorLogs(Number(req.query.limit) || 200),
      countAIErrorLogs(),
    ]);
    res.json({ logs, counts });
  } catch {
    res.status(500).json({ error: 'Не удалось загрузить журнал ошибок ИИ' });
  }
});

router.get('/ai/queue', requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const send = (items = readAIQueue().items) => res.write(`data: ${JSON.stringify({ ...readAIQueue(), items })}\n\n`);
  send();
  const unsubscribe = subscribeAIQueue((items) => send(items));
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
  req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
});

router.get('/ai/queue/state', requireAdmin, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(readAIQueue());
});

router.post('/ai/queue/:id/retry', requireAdmin, (req, res) => {
  const item = retryAI(req.params.id);
  if (!item) return res.status(404).json({ error: 'Задача уже выполняется, не завершилась с ошибкой или больше недоступна' });
  return res.status(202).json({ item });
});

router.delete('/ai/logs', requireAdmin, async (_req, res) => {
  try {
    await clearAIErrorLogs();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Не удалось очистить журнал ошибок ИИ' });
  }
});

router.post('/ai/word-fill', requireAdmin, wordFillLimiter, (req, res) => {
  const words = req.body?.words;
  const categories = Array.isArray(req.body?.categories) ? req.body.categories.filter((c: unknown): c is string => typeof c === 'string' && Boolean(c.trim())) : [];
  const defaultCategory = typeof req.body?.defaultCategory === 'string' ? req.body.defaultCategory.trim() : undefined;
  if (typeof words !== 'string' || !words.trim()) return res.status(400).json({ error: 'Введите список слов' });
  const job = startAIBulkJob(1, async (currentJob) => {
    const result = await generateWordFill({ words, categories, defaultCategory });
    currentJob.result = result;
    return result.count;
  }, async (error) => {
    await recordAIError({ operation: 'word-fill', profileId: 'wordFill', error }).catch(() => undefined);
  });
  return res.status(202).json(job);
});

router.get('/ai/word-fill/jobs/:jobId', requireAdmin, async (req, res) => {
  const job = await readAIBulkJob(req.params.jobId);
  if (!job || job.result === undefined && job.status !== 'failed') return res.status(404).json({ error: 'Задача заполнения не найдена' });
  return res.json(job);
});

// Audio settings are Piper configuration owned by the admin; the public audio
// endpoint applies them server-side, so learners never need to read them.
router.get('/audio-voice', requireAdmin, async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await readAudioVoice());
  } catch {
    res.status(500).json({ error: 'Не удалось загрузить настройку голоса' });
  }
});

router.get('/audio-settings', requireAdmin, async (_req, res) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json(await readAudioSettings()); }
  catch { res.status(500).json({ error: 'Не удалось загрузить настройки озвучки' }); }
});

router.put('/audio-settings', requireAdmin, async (req, res) => {
  const settings = sanitizeAudioSettings(req.body?.settings);
  if (!settings) return res.status(400).json({ error: 'Некорректные параметры озвучки' });
  try { await writeAudioSettings(settings); res.json({ settings, isDefault: false }); }
  catch { res.status(500).json({ error: 'Не удалось сохранить настройки озвучки' }); }
});

router.delete('/audio-settings', requireAdmin, async (_req, res) => {
  try { await resetAudioSettings(); res.json(await readAudioSettings()); }
  catch { res.status(500).json({ error: 'Не удалось сбросить настройки озвучки' }); }
});

router.put('/audio-voice', requireAdmin, async (req, res) => {
  const voice = req.body?.voice;
  if (!isAudioVoice(voice)) return res.status(400).json({ error: 'Выбран неизвестный голос' });
  try {
    await writeAudioVoice(voice);
    res.json({ voice, isDefault: false });
  } catch {
    res.status(500).json({ error: 'Не удалось сохранить настройку голоса' });
  }
});

router.delete('/audio-voice', requireAdmin, async (_req, res) => {
  try {
    await resetAudioVoice();
    res.json(await readAudioVoice());
  } catch {
    res.status(500).json({ error: 'Не удалось сбросить настройку голоса' });
  }
});

/** Public: every learner's browser reads the box weights to pick the next card. */
router.get('/srs-weights', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await readSrsWeights());
  } catch (error) {
    res.status(500).json({ error: 'Не удалось загрузить настройки SRS' });
  }
});

router.put('/srs-weights', requireAdmin, async (req: Request, res: Response) => {
  try {
    const weights = sanitizeWeights(req.body?.weights);
    const promotionThreshold = sanitizePromotionThreshold(req.body?.promotionThreshold);
    if (!weights || promotionThreshold === null) {
      return res.status(400).json({
        error: `Нужно ровно 5 чисел от 0 до ${MAX_BOX_WEIGHT}, хотя бы одно больше нуля; порог — целое число от 1 до 10`,
      });
    }
    await writeSrsWeights(weights, promotionThreshold);
    res.json({ weights, promotionThreshold, isDefault: false });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось сохранить настройки SRS' });
  }
});

/** Back to the built-in defaults. */
router.delete('/srs-weights', requireAdmin, async (_req: Request, res: Response) => {
  try {
    await resetSrsWeights();
    res.json(await readSrsWeights());
  } catch (error) {
    res.status(500).json({ error: 'Не удалось сбросить настройки SRS' });
  }
});

export default router;
