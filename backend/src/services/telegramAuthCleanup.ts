import { prisma } from '../db';

const DAY_MS = 24 * 60 * 60 * 1000;

export async function cleanupExpiredTelegramAuth(): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.userSession.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }] } }),
    prisma.telegramChallenge.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.analyticsEvent.deleteMany({ where: { timestamp: { lt: new Date(now.getTime() - 365 * DAY_MS) } } }),
    prisma.aiErrorLog.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 90 * DAY_MS) } } }),
  ]);
}
