import { Router, Request, Response } from 'express';
import { prisma } from '../db';
import { requireAdmin, requireLearner } from '../middleware/auth.middleware';
import { findCurrentUser } from '../services/telegramAuth';
import { rateLimit } from 'express-rate-limit';
import {
  checkPictureAnswer,
  formatPictureAnswer,
  generatePictureMetadata,
  assertAIProfileConfigured,
  AI_PROFILE_PICTURE_CHECK,
  AI_PROFILE_PICTURE_FORMAT,
  MAX_PICTURE_ANSWER_LENGTH,
} from '../services/aiSettings';
import { registerAiUsage, releaseAiUsage } from '../services/aiUsage';
import { AIServiceError, recordAIError } from '../services/aiErrorLog';
import { claimLearnerJob, persistAIBulkJob, readAIBulkJob, readLatestLearnerJob, releaseLearnerJob, startAIBulkJob } from '../services/aiBulkJobs';
import type { AIBulkJob } from '../services/aiBulkJobs';
import { savePictureDescriptionHistory } from '../services/pictureDescriptionHistory';

const router = Router();
const IMAGE_PATTERN = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_URL_LENGTH = 5 * 1024 * 1024;
const activePictureDescriptions = new Set<string>();
const pictureCheckLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (_req, res) => `learner:${String(res.locals.learner.id)}`,
  message: { error: 'Слишком много проверок описания. Подождите минуту.' },
});
const pictureFormatLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (_req, res) => `learner:${String(res.locals.learner.id)}`,
  message: { error: 'Слишком много обработок диктовки. Подождите минуту.' },
});
const HISTORY_PAGE_SIZE = 20;

function historyCursor(value: unknown): { createdAt: Date; id: string } | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { createdAt?: unknown; id?: unknown };
    const createdAt = typeof parsed.createdAt === 'string' ? new Date(parsed.createdAt) : null;
    return createdAt && !Number.isNaN(createdAt.getTime()) && typeof parsed.id === 'string'
      ? { createdAt, id: parsed.id }
      : null;
  } catch { return null; }
}

function encodeHistoryCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id })).toString('base64url');
}

function isValidCheckResult(value: unknown): value is import('../services/aiSettings').PictureCheckResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Record<string, unknown>;
  const categories = result.categories as Record<string, unknown> | null;
  const validSegments = Array.isArray(result.segments) && result.segments.every((segment) => {
    if (!segment || typeof segment !== 'object') return false;
    const item = segment as Record<string, unknown>;
    return typeof item.text === 'string' && item.text.length <= MAX_PICTURE_ANSWER_LENGTH
      && ['neutral', 'good', 'style', 'error', 'lie'].includes(String(item.severity))
      && (item.note === undefined || (typeof item.note === 'string' && item.note.length <= 500))
      && (item.correction === undefined || (typeof item.correction === 'string' && item.correction.length <= 500));
  });
  const validCategories = !!categories && ['content', 'grammar', 'vocabulary', 'fluency'].every((key) =>
    Number.isInteger(categories[key]) && Number(categories[key]) >= 0 && Number(categories[key]) <= 25);
  return Number.isInteger(result.score) && Number(result.score) >= 0 && Number(result.score) <= 100
    && result.maxScore === 100
    && typeof result.report === 'string' && result.report.length <= 5000
    && typeof result.correctedText === 'string' && result.correctedText.length <= MAX_PICTURE_ANSWER_LENGTH
    && ['A1', 'A2', 'B1', 'B2', 'C1'].includes(String(result.level))
    && validSegments
    && Array.isArray(result.usefulExpressions)
    && result.usefulExpressions.length <= 5
    && result.usefulExpressions.every((item) => typeof item === 'string' && item.length <= 300)
    && validCategories
    && Number(result.score) === ['content', 'grammar', 'vocabulary', 'fluency']
      .reduce((sum, key) => sum + Number(categories![key]), 0);
}

const pictureAIErrorMessages: Record<string, [number, string]> = {
  MISSING_API_KEY: [503, 'Проверка ИИ пока не настроена'],
  MISSING_MODEL: [503, 'Для проверки не выбрана модель Gemini'],
  INVALID_API_KEY: [503, 'Ключ Gemini недействителен'],
  EMPTY_ANSWER: [400, 'Введите описание перед отправкой'],
  ANSWER_TOO_LONG: [400, 'Описание не должно быть длиннее 10 000 символов'],
  AI_TIMEOUT: [504, 'ИИ не ответил вовремя. Попробуйте ещё раз.'],
  AI_QUEUE_TIMEOUT: [503, 'Очередь ИИ перегружена. Попробуйте отправить ответ позже.'],
  AI_RATE_LIMITED: [503, 'Gemini временно ограничил запросы. Попробуйте позже.'],
  AI_RESPONSE_BLOCKED: [502, 'Gemini не смог проверить этот текст. Попробуйте переформулировать ответ.'],
  AI_RESPONSE_TRUNCATED: [502, 'Ответ Gemini получился неполным. Попробуйте ещё раз.'],
  GEMINI_REQUEST_FAILED: [502, 'Gemini отклонил запрос. Проверьте настройки ИИ.'],
  INVALID_AI_RESPONSE: [502, 'ИИ вернул некорректный результат проверки'],
  GEMINI_UNAVAILABLE: [502, 'Gemini временно недоступен'],
};

function sendPictureAIError(res: Response, error: unknown, fallback: string) {
  const code = error instanceof AIServiceError ? error.code : error instanceof Error ? error.message : '';
  const result = pictureAIErrorMessages[code];
  return res.status(result?.[0] ?? 500).json({ error: result?.[1] ?? fallback });
}

const META_SELECT = {
  id: true,
  title: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;
const serializePicture = (
  picture: {
    id: string;
    title: string | null;
    description: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  includeDescription: boolean,
) => ({
  id: picture.id,
  title: picture.title,
  ...(includeDescription ? { description: picture.description } : {}),
  isActive: picture.isActive,
  createdAt: picture.createdAt,
  updatedAt: picture.updatedAt,
  imageUrl: `/api/pictures/${picture.id}/image?v=${picture.updatedAt.getTime()}`,
});

router.get('/history', requireLearner, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const learnerId = res.locals.learner.id as string;
  const limitValue = Number(req.query.limit ?? HISTORY_PAGE_SIZE);
  const limit = Number.isFinite(limitValue) ? Math.max(1, Math.min(HISTORY_PAGE_SIZE, Math.floor(limitValue))) : HISTORY_PAGE_SIZE;
  const cursor = req.query.cursor === undefined ? null : historyCursor(req.query.cursor);
  if (req.query.cursor !== undefined && !cursor) return res.status(400).json({ error: 'Некорректная страница истории' });
  const unreadOnly = req.query.unread === 'true';
  try {
    const where = {
      learnerId,
      ...(unreadOnly ? { viewedAt: null } : {}),
      ...(cursor ? { OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ] } : {}),
    };
    const [rows, unreadCount] = await Promise.all([
      prisma.pictureDescriptionHistory.findMany({
        where, take: limit + 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, pictureTitle: true, answer: true, score: true, createdAt: true, viewedAt: true },
      }),
      prisma.pictureDescriptionHistory.count({ where: { learnerId, viewedAt: null } }),
    ]);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return res.json({
      items,
      unreadCount,
      nextCursor: hasMore && items.length ? encodeHistoryCursor(items[items.length - 1]) : null,
    });
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить историю проверок' });
  }
});

router.get('/history/completed-ids', requireLearner, async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const rows = await prisma.pictureDescriptionHistory.findMany({
      where: { learnerId: res.locals.learner.id, pictureId: { not: null } },
      select: { pictureId: true },
      distinct: ['pictureId'],
    });
    return res.json(rows.flatMap((row) => row.pictureId ? [row.pictureId] : []));
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить прогресс по картинкам' });
  }
});

router.get('/history/:id', requireLearner, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const row = await prisma.pictureDescriptionHistory.findFirst({
      where: { id: req.params.id as string, learnerId: res.locals.learner.id },
    });
    if (!row) return res.status(404).json({ error: 'Запись истории не найдена' });
    let result: unknown;
    try { result = JSON.parse(row.result); } catch { return res.status(500).json({ error: 'Не удалось прочитать результат проверки' }); }
    let imageUrl: string | null = null;
    if (row.pictureId && row.pictureUpdatedAt) {
      const picture = await prisma.picture.findUnique({
        where: { id: row.pictureId }, select: { updatedAt: true, isActive: true },
      });
      if (picture?.isActive && picture.updatedAt.getTime() === row.pictureUpdatedAt.getTime())
        imageUrl = `/api/pictures/${row.pictureId}/image?v=${picture.updatedAt.getTime()}`;
    }
    return res.json({
      id: row.id, pictureTitle: row.pictureTitle, pictureUpdatedAt: row.pictureUpdatedAt,
      imageUrl, answer: row.answer, result, score: row.score, createdAt: row.createdAt, viewedAt: row.viewedAt,
    });
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить запись истории' });
  }
});

router.post('/history/:id/viewed', requireLearner, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const changed = await prisma.pictureDescriptionHistory.updateMany({
      where: { id: req.params.id as string, learnerId: res.locals.learner.id, viewedAt: null },
      data: { viewedAt: new Date() },
    });
    if (!changed.count) {
      const own = await prisma.pictureDescriptionHistory.findFirst({
        where: { id: req.params.id as string, learnerId: res.locals.learner.id }, select: { id: true },
      });
      if (!own) return res.status(404).json({ error: 'Запись истории не найдена' });
    }
    const unreadCount = await prisma.pictureDescriptionHistory.count({
      where: { learnerId: res.locals.learner.id, viewedAt: null },
    });
    return res.json({ success: true, unreadCount });
  } catch {
    return res.status(500).json({ error: 'Не удалось отметить запись просмотренной' });
  }
});

router.delete('/history', requireLearner, async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await prisma.pictureDescriptionHistory.deleteMany({ where: { learnerId: res.locals.learner.id } });
    return res.json({ success: true, unreadCount: 0 });
  } catch {
    return res.status(500).json({ error: 'Не удалось очистить историю проверок' });
  }
});

router.get('/', requireLearner, async (_req: Request, res: Response) => {
  try {
    const pictures = await prisma.picture.findMany({
      where: { isActive: true },
      select: META_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    res.setHeader('Cache-Control', 'no-cache');
    res.json(pictures.map((picture) => serializePicture(picture, false)));
  } catch {
    res.status(500).json({ error: 'Не удалось загрузить картинки' });
  }
});

router.get('/ai-jobs/latest', requireLearner, async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(await readLatestLearnerJob(res.locals.learner.id));
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить результат проверки' });
  }
});

router.get('/ai-jobs/:jobId', requireLearner, async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const job = await readAIBulkJob(req.params.jobId as string);
    if (!job || job.ownerId !== res.locals.learner.id) return res.status(404).json({ error: 'Задача не найдена' });
    return res.json(job);
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить результат проверки' });
  }
});

router.get('/admin', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const pictures = await prisma.picture.findMany({ select: META_SELECT, orderBy: { createdAt: 'desc' } });
    res.setHeader('Cache-Control', 'no-store');
    res.json(pictures.map((picture) => serializePicture(picture, true)));
  } catch {
    res.status(500).json({ error: 'Не удалось загрузить картинки' });
  }
});

router.get('/admin/ai-jobs/:jobId', requireAdmin, async (req: Request, res: Response) => {
  const job = await readAIBulkJob(req.params.jobId as string);
  if (!job || !['picture-description', 'prompt-test'].includes(job.operation ?? ''))
    return res.status(404).json({ error: 'Задание ИИ не найдено' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(job);
});

router.get('/:id/image', requireLearner, async (req: Request, res: Response) => {
  try {
    const picture = await prisma.picture.findUnique({
      where: { id: req.params.id as string },
      select: { dataUrl: true, isActive: true },
    });
    const user = picture?.isActive ? null : await findCurrentUser(req);
    if (!picture || (!picture.isActive && !user?.isAdmin))
      return res.status(404).json({ error: 'Картинка не найдена' });
    const match = /^data:image\/(jpeg|jpg|png|webp|gif);base64,/.exec(picture.dataUrl.slice(0, 80));
    if (!match) return res.status(404).json({ error: 'Картинка не найдена' });
    return res
      .set({
        'Content-Type': `image/${match[1] === 'jpg' ? 'jpeg' : match[1]}`,
        'Cache-Control': picture.isActive ? 'private, max-age=300' : 'private, no-cache',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(Buffer.from(picture.dataUrl.slice(match[0].length), 'base64'));
  } catch {
    return res.status(500).json({ error: 'Не удалось загрузить картинку' });
  }
});

router.post('/', requireAdmin, async (req: Request, res: Response) => {
  const { title, description, dataUrl, isActive } = req.body as {
    title?: unknown;
    description?: unknown;
    dataUrl?: unknown;
    isActive?: unknown;
  };
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_DATA_URL_LENGTH || !IMAGE_PATTERN.test(dataUrl)) {
    return res
      .status(400)
      .json({ error: 'Загрузите корректное изображение JPEG, PNG, WebP или GIF размером до 5 МБ' });
  }
  try {
    const created = await prisma.picture.create({
      data: {
        dataUrl,
        title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : null,
        description:
          typeof description === 'string' && description.trim() ? description.trim().slice(0, 5000) : null,
        isActive: isActive !== false,
      },
      select: META_SELECT,
    });
    return res.status(201).json(serializePicture(created, true));
  } catch {
    return res.status(500).json({ error: 'Не удалось сохранить картинку' });
  }
});

router.put('/:id', requireAdmin, async (req: Request, res: Response) => {
  const { title, description, dataUrl, isActive } = req.body as {
    title?: unknown;
    description?: unknown;
    dataUrl?: unknown;
    isActive?: unknown;
  };
  if (
    dataUrl !== undefined &&
    (typeof dataUrl !== 'string' || dataUrl.length > MAX_DATA_URL_LENGTH || !IMAGE_PATTERN.test(dataUrl))
  ) {
    return res.status(400).json({ error: 'Некорректное изображение' });
  }
  try {
    const updated = await prisma.picture.update({
      where: { id: req.params.id as string },
      data: {
        ...(dataUrl !== undefined ? { dataUrl } : {}),
        ...(title !== undefined
          ? { title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : null }
          : {}),
        ...(description !== undefined
          ? {
              description:
                typeof description === 'string' && description.trim()
                  ? description.trim().slice(0, 5000)
                  : null,
            }
          : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
      },
      select: META_SELECT,
    });
    return res.json(serializePicture(updated, true));
  } catch {
    return res.status(500).json({ error: 'Не удалось обновить картинку' });
  }
});

router.post('/:id/ai-description', requireAdmin, async (req: Request, res: Response) => {
  if (activePictureDescriptions.has(req.params.id as string))
    return res.status(409).json({ error: 'Эта картинка уже обрабатывается. Дождитесь завершения.' });
  activePictureDescriptions.add(req.params.id as string);
  try {
    const picture = await prisma.picture.findUnique({ where: { id: req.params.id as string } });
    if (!picture) {
      activePictureDescriptions.delete(req.params.id as string);
      return res.status(404).json({ error: 'Картинка не найдена' });
    }
    const job = startAIBulkJob(1, async (state) => {
      try {
        const metadata = await generatePictureMetadata(picture.dataUrl);
        const updated = await prisma.picture.update({
          where: { id: picture.id },
          data: metadata,
          select: META_SELECT,
        });
        state.result = serializePicture(updated, true);
        state.completed = 1;
        await persistAIBulkJob(state);
        return 1;
      } finally {
        activePictureDescriptions.delete(picture.id);
      }
    }, async (error) => {
      await recordAIError({ operation: 'picture-description', profileId: 'pictureDescription', error }).catch(
        () => undefined,
      );
      activePictureDescriptions.delete(picture.id);
    }, undefined, undefined, 'picture-description', picture.id);
    return res.status(202).json({ jobId: job.id });
  } catch {
    activePictureDescriptions.delete(req.params.id as string);
    return res.status(500).json({ error: 'Не удалось запустить заполнение через ИИ' });
  }
});

router.post('/:id/format-answer', requireLearner, pictureFormatLimiter, async (req: Request, res: Response) => {
  const learnerId = res.locals.learner.id as string;
  let reservationDay: string | undefined;
  let claimed = false;
  try {
    const picture = await prisma.picture.findFirst({
      where: { id: req.params.id as string, isActive: true },
      select: { id: true },
    });
    if (!picture) return res.status(404).json({ error: 'Картинка не найдена' });
    if (typeof req.body?.answer !== 'string' || !req.body.answer.trim())
      return res.status(400).json({ error: 'Введите описание перед обработкой' });
    if (req.body.answer.length > MAX_PICTURE_ANSWER_LENGTH)
      return res.status(400).json({ error: 'Описание не должно быть длиннее 10 000 символов' });
    await assertAIProfileConfigured(AI_PROFILE_PICTURE_FORMAT);
    claimed = claimLearnerJob(learnerId);
    if (!claimed) return res.status(409).json({ error: 'Дождитесь завершения предыдущей проверки.' });
    const pictureId = picture.id;
    const answer = req.body.answer as string;
    let taskJobId: string | undefined;
    let taskJob: AIBulkJob | undefined;
    const job = startAIBulkJob(1, async (currentJob) => {
      taskJob = currentJob;
      taskJobId = currentJob.id;
      const usage = await registerAiUsage(learnerId, currentJob.id);
      if (!usage.allowed) throw new AIServiceError('AI_DAILY_CAP_REACHED');
      reservationDay = usage.day;
      currentJob.quotaDay = usage.day;
      const formatted = await formatPictureAnswer(answer);
      currentJob.result = { type: 'format', answer: formatted, pictureId };
      currentJob.completed = 1;
      await persistAIBulkJob(currentJob);
      return 1;
    }, async (error) => {
      if (reservationDay && taskJobId) {
        try {
          await releaseAiUsage(learnerId, reservationDay, taskJobId);
          reservationDay = undefined;
          if (taskJob) taskJob.quotaDay = undefined;
        } catch (releaseError) { console.error('[ai] could not release learner quota reservation:', releaseError); }
      }
      await recordAIError({ operation: 'picture-format', profileId: 'pictureAnswerFormat', error }).catch(() => undefined);
    }, learnerId, undefined, 'picture-format', pictureId);
    claimed = false;
    return res.status(202).json({ jobId: job.id });
  } catch (error) {
    if (claimed) releaseLearnerJob(learnerId);
    if (error instanceof AIServiceError && error.code === 'AI_DAILY_CAP_REACHED')
      return res.status(429).json({ error: 'Дневной лимит проверок ИИ исчерпан. Попробуйте завтра.' });
    await recordAIError({ operation: 'picture-format', profileId: AI_PROFILE_PICTURE_FORMAT, error }).catch(() => undefined);
    return sendPictureAIError(res, error, 'Не удалось обработать диктовку');
  }
});

router.post('/:id/check-answer', requireLearner, pictureCheckLimiter, async (req: Request, res: Response) => {
  const learnerId = res.locals.learner.id as string;
  let reservationDay: string | undefined;
  let claimed = false;
  try {
    const picture = await prisma.picture.findFirst({ where: { id: req.params.id as string, isActive: true } });
    if (!picture) return res.status(404).json({ error: 'Картинка не найдена' });
    if (typeof req.body?.answer !== 'string' || !req.body.answer.trim())
      return res.status(400).json({ error: 'Введите описание перед отправкой' });
    if (req.body.answer.length > MAX_PICTURE_ANSWER_LENGTH)
      return res.status(400).json({ error: 'Описание не должно быть длиннее 10 000 символов' });
    const severity = req.body?.severity;
    if (
      severity !== undefined &&
      (typeof severity !== 'number' || !Number.isFinite(severity) || severity < 1 || severity > 5)
    ) {
      return res.status(400).json({ error: 'Некорректная жёсткость проверки' });
    }
    // Spending guard: this endpoint bills Gemini, so cap total daily usage regardless of IP.
    await assertAIProfileConfigured(AI_PROFILE_PICTURE_CHECK);
    claimed = claimLearnerJob(learnerId);
    if (!claimed) return res.status(409).json({ error: 'Дождитесь завершения предыдущей проверки.' });
    const pictureId = picture.id;
    const pictureTitle = picture.title?.trim() || 'Картинка без названия';
    const pictureUpdatedAt = picture.updatedAt;
    const input = {
      imageDataUrl: picture.dataUrl,
      reference: picture.description || '',
      answer: req.body.answer as string,
      severity: severity as number | undefined,
    };
    let taskJobId: string | undefined;
    let taskJob: AIBulkJob | undefined;
    const job = startAIBulkJob(1, async (currentJob) => {
      taskJob = currentJob;
      taskJobId = currentJob.id;
      const usage = await registerAiUsage(learnerId, currentJob.id);
      if (!usage.allowed) throw new AIServiceError('AI_DAILY_CAP_REACHED');
      reservationDay = usage.day;
      currentJob.quotaDay = usage.day;
      const result = await checkPictureAnswer(input);
      if (!isValidCheckResult(result)) throw new AIServiceError('INVALID_AI_RESPONSE');
      const history = await savePictureDescriptionHistory({
        learnerId,
        jobId: currentJob.id,
        pictureId,
        pictureTitle,
        pictureUpdatedAt,
        answer: input.answer,
        result,
      });
      currentJob.result = { type: 'check', value: result, answer: input.answer, pictureId, historyId: history.id };
      currentJob.completed = 1;
      return 1;
    }, async (error) => {
      if (reservationDay && taskJobId) {
        try {
          await releaseAiUsage(learnerId, reservationDay, taskJobId);
          reservationDay = undefined;
          if (taskJob) taskJob.quotaDay = undefined;
        } catch (releaseError) { console.error('[ai] could not release learner quota reservation:', releaseError); }
      }
      await recordAIError({ operation: 'picture-check', profileId: AI_PROFILE_PICTURE_CHECK, error }).catch(() => undefined);
    }, learnerId, undefined, 'picture-check', pictureId);
    claimed = false;
    return res.status(202).json({ jobId: job.id });
  } catch (error) {
    if (claimed) releaseLearnerJob(learnerId);
    if (error instanceof AIServiceError && error.code === 'AI_DAILY_CAP_REACHED')
      return res.status(429).json({ error: 'Дневной лимит проверок ИИ исчерпан. Попробуйте завтра.' });
    await recordAIError({ operation: 'picture-check', profileId: AI_PROFILE_PICTURE_CHECK, error }).catch(() => undefined);
    return sendPictureAIError(res, error, 'Не удалось проверить описание');
  }
});

router.post('/prompt-test', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { pictureId, answer, severity } = req.body ?? {};
    if (typeof pictureId !== 'string' || !pictureId.trim())
      return res.status(400).json({ error: 'Выберите картинку для теста' });
    if (typeof answer !== 'string')
      return res.status(400).json({ error: 'Введите описание перед отправкой' });
    if (answer.length > MAX_PICTURE_ANSWER_LENGTH)
      return res.status(400).json({ error: 'Описание не должно быть длиннее 10 000 символов' });
    if (
      severity !== undefined &&
      (typeof severity !== 'number' || !Number.isFinite(severity) || severity < 1 || severity > 5)
    ) {
      return res.status(400).json({ error: 'Некорректная жёсткость проверки' });
    }
    const picture = await prisma.picture.findUnique({ where: { id: pictureId } });
    if (!picture) return res.status(404).json({ error: 'Картинка не найдена' });
    const input = {
      imageDataUrl: picture.dataUrl,
      reference: picture.description || '',
      answer,
      severity,
    };
    const job = startAIBulkJob(1, async (state) => {
      state.result = { type: 'prompt-test', value: await checkPictureAnswer(input) };
      state.completed = 1;
      await persistAIBulkJob(state);
      return 1;
    }, (error) => recordAIError({ operation: 'prompt-test', profileId: 'pictureAnswerCheck', error }),
    undefined, undefined, 'prompt-test', picture.id);
    return res.status(202).json({ jobId: job.id });
  } catch (error) {
    await recordAIError({ operation: 'prompt-test', profileId: 'pictureAnswerCheck', error }).catch(
      () => undefined,
    );
    const messages: Record<string, [number, string]> = {
      MISSING_API_KEY: [503, 'Сначала настройте API-ключ Gemini'],
      MISSING_MODEL: [503, 'Для проверки не выбрана модель Gemini'],
      INVALID_API_KEY: [503, 'Ключ Gemini недействителен'],
      AI_TIMEOUT: [504, 'ИИ не ответил вовремя. Попробуйте ещё раз.'],
      AI_QUEUE_TIMEOUT: [503, 'Очередь ИИ перегружена. Попробуйте позже.'],
      AI_RATE_LIMITED: [503, 'Gemini временно ограничил запросы. Попробуйте позже.'],
      AI_RESPONSE_BLOCKED: [502, 'Gemini заблокировал ответ проверки.'],
      AI_RESPONSE_TRUNCATED: [502, 'Ответ Gemini получился неполным.'],
      GEMINI_UNAVAILABLE: [502, 'Gemini временно недоступен'],
      GEMINI_REQUEST_FAILED: [502, 'Gemini отклонил запрос. Проверьте настройки ИИ.'],
      INVALID_AI_RESPONSE: [502, 'Gemini вернул некорректный результат проверки'],
    };
    const result = error instanceof Error ? messages[error.message] : undefined;
    return res.status(result?.[0] ?? 500).json({ error: result?.[1] ?? 'Не удалось протестировать промпт' });
  }
});

router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    await prisma.picture.delete({ where: { id: req.params.id as string } });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Не удалось удалить картинку' });
  }
});

export default router;
