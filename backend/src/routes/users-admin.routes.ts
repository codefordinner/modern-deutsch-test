import { Router, type Request, type Response, type NextFunction } from 'express';
import { RESET_TRAINERS } from '@sprachfunke/shared';
import { prisma } from '../db';
import { requireAdmin } from '../middleware/auth.middleware';
import { findCurrentUser } from '../services/telegramAuth';
import { emptySyncData } from '../services/srsSync';

const router = Router();
const asyncRoute = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };

router.get('/', requireAdmin, asyncRoute(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const users = await prisma.telegramUser.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
       id: true, telegramId: true, username: true, isAdmin: true, isBanned: true, createdAt: true,
      progress: { select: { updatedAt: true } },
    },
  });
  return res.json({ users: users.map(({ progress, ...user }) => ({
    ...user,
    progressUpdatedAt: progress?.updatedAt ?? null,
    hasProgress: Boolean(progress),
  })) });
}));

router.get('/:id/progress', requireAdmin, asyncRoute(async (req, res) => {
  const progress = await prisma.learnerProgress.findUnique({
    where: { userId: req.params.id as string },
    select: { data: true, revision: true, updatedAt: true },
  });
  if (!progress) return res.json({ progress: null });
  try {
    return res.json({ progress: { ...progress, data: JSON.parse(progress.data) } });
  } catch {
    return res.json({ progress: { ...progress, data: null } });
  }
}));

router.patch('/:id/admin', requireAdmin, asyncRoute(async (req, res) => {
  if (typeof req.body?.isAdmin !== 'boolean') return res.status(400).json({ error: 'Укажите новое состояние прав администратора.' });
  const target = await prisma.telegramUser.findUnique({ where: { id: req.params.id as string } });
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  const actor = await findCurrentUser(req);
  if (actor?.id === target.id && !req.body.isAdmin) return res.status(400).json({ error: 'Нельзя снять права администратора с самого себя.' });
  if (target.isAdmin && !req.body.isAdmin) {
    const admins = await prisma.telegramUser.count({ where: { isAdmin: true } });
    if (admins <= 1) return res.status(409).json({ error: 'Нельзя снять права у последнего администратора.' });
  }
  await prisma.telegramUser.update({ where: { id: target.id }, data: { isAdmin: req.body.isAdmin } });
  return res.json({ success: true });
}));

router.patch('/:id/ban', requireAdmin, asyncRoute(async (req, res) => {
  if (typeof req.body?.isBanned !== 'boolean') return res.status(400).json({ error: 'Укажите новое состояние блокировки.' });
  const target = await prisma.telegramUser.findUnique({ where: { id: req.params.id as string } });
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  const actor = await findCurrentUser(req);
  if (actor?.id === target.id && req.body.isBanned) return res.status(400).json({ error: 'Нельзя заблокировать самого себя.' });
  if (target.isAdmin && req.body.isBanned) return res.status(409).json({ error: 'Сначала снимите с пользователя права администратора.' });
  await prisma.telegramUser.update({ where: { id: target.id }, data: { isBanned: req.body.isBanned } });
  if (req.body.isBanned) {
    await prisma.userSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  return res.json({ success: true });
}));

router.delete('/:id/progress', requireAdmin, asyncRoute(async (req, res) => {
  const userId = req.params.id as string;
  const user = await prisma.telegramUser.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) return res.status(404).json({ error: 'Пользователь не найден.' });
  const resetAt = Date.now();
  const data = emptySyncData();
  data.settings.dailyGoal = 0;
  for (const trainer of RESET_TRAINERS) data.resetAt[trainer] = resetAt;
  data.settings.updatedAt = resetAt;
  data.settings.trainerPrefsUpdatedAt = resetAt;
  data.daily = { day: '', count: 0, updatedAt: resetAt };
  for (const score of Object.values(data.scores)) score.updatedAt = resetAt;
  const progress = await prisma.learnerProgress.upsert({
    where: { userId },
    create: { userId, data: JSON.stringify(data), revision: 1, dailyGoal: 0, dailyDay: null, dailyCount: 0 },
    update: { data: JSON.stringify(data), revision: { increment: 1 }, dailyGoal: 0, dailyDay: null, dailyCount: 0 },
    select: { revision: true, updatedAt: true },
  });
  return res.json({ success: true, revision: progress.revision, updatedAt: progress.updatedAt });
}));

router.delete('/:id', requireAdmin, asyncRoute(async (req, res) => {
  const target = await prisma.telegramUser.findUnique({ where: { id: req.params.id as string } });
  if (!target) return res.status(404).json({ error: 'Пользователь не найден.' });
  const actor = await findCurrentUser(req);
  if (actor?.id === target.id) return res.status(400).json({ error: 'Нельзя удалить собственный аккаунт.' });
  if (target.isAdmin) {
    const admins = await prisma.telegramUser.count({ where: { isAdmin: true } });
    if (admins <= 1) return res.status(409).json({ error: 'Нельзя удалить последнего администратора.' });
  }
  await prisma.telegramUser.delete({ where: { id: target.id } });
  return res.json({ success: true });
}));

export default router;
