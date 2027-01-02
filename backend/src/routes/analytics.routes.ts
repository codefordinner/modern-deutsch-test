import { Router, Request, Response } from 'express';
import { prisma } from '../db';
import { requireAdmin, requireLearner } from '../middleware/auth.middleware';
import { findCurrentUser } from '../services/telegramAuth';
import { adminStats, learnerHistory, MAX_EVENTS, statsPeriod } from '../services/analytics';
import { config } from '../config';
import { rateLimit } from 'express-rate-limit';
import { ANALYTICS_TRAINER_TYPES } from '@sprachfunke/shared';

const router = Router();
const analyticsLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: 'Слишком много событий. Попробуйте позже.' }),
});
const EVENT_TYPES = new Set(['visit', 'tab_switch', 'quiz_answer']);
const TRAINER_TYPES = new Set<string>(ANALYTICS_TRAINER_TYPES);
const timeZone = config.statsTimeZone;

// Personal answer history for the learner's progress screen.
router.get('/progress', requireLearner, async (req: Request, res: Response) => {
  try {
    const learner = res.locals.learner as { id: string };
    const requestedRange = String(req.query.range ?? '30');
    const range = requestedRange === '7' ? 7 : requestedRange === 'all' ? 'all' : 30;
    const period = statsPeriod(range, timeZone, new Date());
    const events = await prisma.analyticsEvent.findMany({
      where: { eventType: 'quiz_answer', learnerId: learner.id, timestamp: period.timestamps },
      select: { timestamp: true, isCorrect: true },
    });
    res.json({ days: learnerHistory(period, events) });
  } catch (error) {
    console.error('[analytics] learner progress failed:', error);
    res.status(500).json({ error: 'Не удалось загрузить статистику прогресса' });
  }
});

router.post('/event', analyticsLimiter, async (req: Request, res: Response) => {
  try {
    const learner = await findCurrentUser(req);
    if (!learner) return res.status(401).json({ error: 'Требуется войти через Telegram.' });
    const { eventType, trainerType, isCorrect } = req.body ?? {};
    if (typeof eventType !== 'string' || !EVENT_TYPES.has(eventType)) return res.status(400).json({ error: 'Неизвестный тип события' });
    if (trainerType !== undefined && trainerType !== null && (typeof trainerType !== 'string' || !TRAINER_TYPES.has(trainerType))) {
      return res.status(400).json({ error: 'Неизвестный тренажёр' });
    }
    if (isCorrect !== undefined && typeof isCorrect !== 'boolean') return res.status(400).json({ error: 'Некорректный результат ответа' });
    await prisma.analyticsEvent.create({
      data: {
        eventType,
        trainerType: trainerType || null,
        isCorrect: isCorrect !== undefined ? Boolean(isCorrect) : null,
        learnerId: learner.id,
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
      },
    });
    res.json({ status: 'ok' });
  } catch {
    res.status(500).json({ error: 'Не удалось записать событие' });
  }
});

const ALLOWED_RANGES = [7, 30, 90, 365];
const DEFAULT_RANGE = 30;
const statsCache = new Map<number, { today: string; expiresAt: number; value: ReturnType<typeof adminStats> }>();
const STATS_CACHE_MS = 2 * 60 * 1000;
let statsCacheRevision = 0;

const parseDays = (value: unknown): number => {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return ALLOWED_RANGES.includes(n) ? n : DEFAULT_RANGE;
};

router.get('/stats', requireAdmin, async (req: Request, res: Response) => {
  try {
    const days = parseDays(req.query.days);
    const period = statsPeriod(days, timeZone, new Date());
    const cached = statsCache.get(days);
    if (cached && cached.today === period.today && cached.expiresAt > Date.now()) return res.json(cached.value);
    const revision = statsCacheRevision;
    const [events, learnerCount, newLearners] = await Promise.all([
      prisma.analyticsEvent.findMany({
        where: {
          eventType: { in: [...EVENT_TYPES] },
          learnerId: { not: null },
          timestamp: period.timestamps,
        },
        select: { eventType: true, trainerType: true, isCorrect: true, learnerId: true, userAgent: true, timestamp: true },
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
        take: MAX_EVENTS + 1,
      }),
      prisma.telegramUser.count(),
      prisma.telegramUser.count({ where: { createdAt: period.timestamps } }),
    ]);

    const value = adminStats(period, events, learnerCount, newLearners);
    if (revision === statsCacheRevision) {
      statsCache.set(days, { today: period.today, expiresAt: Date.now() + STATS_CACHE_MS, value });
    }
    res.json(value);
  } catch (error) {
    console.error('[analytics] stats failed:', error);
    res.status(500).json({ error: 'Не удалось загрузить статистику' });
  }
});

router.delete('/visits', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const result = await prisma.analyticsEvent.deleteMany({ where: { eventType: 'visit' } });
    statsCacheRevision += 1;
    statsCache.clear();
    res.json({ deleted: result.count });
  } catch (error) {
    console.error('[analytics] visit cleanup failed:', error);
    res.status(500).json({ error: 'Не удалось очистить статистику посещений' });
  }
});

export default router;
