import { prisma } from '../db';
import { config } from '../config';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { encryptSqliteBackup, parseSqliteBackupKey } from './sqliteBackupCrypto';

const SQLITE_BACKUP_RETENTION_COUNT = 7;
const SQLITE_BACKUP_FILENAME = /^backup-\d{4}-\d{2}-\d{2}\.db\.enc$/;
const LEGACY_SQLITE_BACKUP_FILENAME = /^backup-\d{4}-\d{2}-\d{2}\.db$/;

export function obsoleteSqliteBackupNames(names: string[]): string[] {
  const datedNames = names.filter((name) => SQLITE_BACKUP_FILENAME.test(name)).sort((a, b) => b.localeCompare(a));
  const legacyPlaintextNames = names.filter((name) => LEGACY_SQLITE_BACKUP_FILENAME.test(name));
  return [...legacyPlaintextNames, ...datedNames
    .slice(SQLITE_BACKUP_RETENTION_COUNT)];
}

/** Optional local SQLite maintenance. Daily backups are encrypted and retain only the seven newest dates. */
export async function backupSqlite(): Promise<void> {
  const backupDir = config.sqliteBackupDir;
  if (!backupDir) return;
  const key = parseSqliteBackupKey(config.sqliteBackupEncryptionKey);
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
