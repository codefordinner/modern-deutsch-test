import { prisma } from '../db';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export async function cleanupExpiredTelegramAuth(): Promise<void> {
  const now = new Date();
  await Promise.all([
    prisma.userSession.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }] } }),
    prisma.telegramChallenge.deleteMany({ where: { expiresAt: { lte: now } } }),
  ]);
}

/** Starts periodic cleanup without keeping the Node process alive on its own. */
export function startTelegramAuthCleanup(): void {
  void cleanupExpiredTelegramAuth().catch((error) =>
    console.error('[telegram-auth] expired record cleanup failed:', error),
  );
  const timer = setInterval(() => {
    void cleanupExpiredTelegramAuth().catch((error) =>
      console.error('[telegram-auth] expired record cleanup failed:', error),
    );
  }, CLEANUP_INTERVAL_MS);
  timer.unref();
}
