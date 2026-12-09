import { prisma } from '../db';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { encryptSqliteBackup, parseSqliteBackupKey } from './sqliteBackupCrypto';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ANALYTICS_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const AI_LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const SQLITE_BACKUP_RETENTION_COUNT = 7;
const SQLITE_BACKUP_FILENAME = /^backup-\d{4}-\d{2}-\d{2}\.db\.enc$/;
const LEGACY_SQLITE_BACKUP_FILENAME = /^backup-\d{4}-\d{2}-\d{2}\.db$/;

export function obsoleteSqliteBackupNames(names: string[]): string[] {
  const datedNames = names.filter((name) => SQLITE_BACKUP_FILENAME.test(name)).sort((a, b) => b.localeCompare(a));
  const legacyPlaintextNames = names.filter((name) => LEGACY_SQLITE_BACKUP_FILENAME.test(name));
  return [...legacyPlaintextNames, ...datedNames
    .slice(SQLITE_BACKUP_RETENTION_COUNT)];
}

export async function cleanupExpiredTelegramAuth(): Promise<void> {
  const now = new Date();
  const analyticsBefore = new Date(now.getTime() - ANALYTICS_RETENTION_MS);
  const aiLogsBefore = new Date(now.getTime() - AI_LOG_RETENTION_MS);
  await Promise.all([
    prisma.userSession.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }] } }),
    prisma.telegramChallenge.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.analyticsEvent.deleteMany({ where: { timestamp: { lt: analyticsBefore } } }),
    prisma.aiErrorLog.deleteMany({ where: { createdAt: { lt: aiLogsBefore } } }),
  ]);
}

/** Optional local SQLite maintenance. Daily backups are encrypted and retain only the seven newest dates. */
async function backupSqlite(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL ?? '';
  const backupDir = process.env.SQLITE_BACKUP_DIR;
  if (!dbUrl.startsWith('file:') || !backupDir) return;
  const key = parseSqliteBackupKey(process.env.SQLITE_BACKUP_ENCRYPTION_KEY);
  const targetDir = path.resolve(backupDir);
  await fs.mkdir(targetDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const target = path.join(targetDir, `backup-${date}.db.enc`);
  const suffix = randomBytes(8).toString('hex');
  const plaintextTemp = path.join(targetDir, `.backup-${date}-${suffix}.plain.tmp.db`);
  const encryptedTemp = path.join(targetDir, `.backup-${date}-${suffix}.enc.tmp`);
  try {
    const tempHandle = await fs.open(plaintextTemp, 'wx', 0o600);
    await tempHandle.close();
    await prisma.$executeRawUnsafe('VACUUM INTO ?', plaintextTemp);
    await encryptSqliteBackup(plaintextTemp, encryptedTemp, key);
    await fs.rename(encryptedTemp, target);
  } finally {
    await Promise.all([
      fs.rm(plaintextTemp, { force: true }),
      fs.rm(encryptedTemp, { force: true }),
    ]);
  }
  await Promise.all(
    obsoleteSqliteBackupNames(await fs.readdir(targetDir)).map((name) =>
      fs.rm(path.join(targetDir, name), { force: true }),
    ),
  );
  console.log(`[db] Encrypted SQLite backup created: ${target}`);
}

/** Starts periodic cleanup without keeping the Node process alive on its own. */
export function startTelegramAuthCleanup(): void {
  void cleanupExpiredTelegramAuth().catch((error) =>
    console.error('[telegram-auth] expired record cleanup failed:', error),
  );
  void backupSqlite().catch((error) => console.error('[db] SQLite backup failed:', error));
  const timer = setInterval(() => {
    void cleanupExpiredTelegramAuth().catch((error) =>
      console.error('[telegram-auth] expired record cleanup failed:', error),
    );
  }, CLEANUP_INTERVAL_MS);
  timer.unref();
  const backupTimer = setInterval(() => {
    void backupSqlite().catch((error) => console.error('[db] SQLite backup failed:', error));
  }, BACKUP_INTERVAL_MS);
  backupTimer.unref();
}
