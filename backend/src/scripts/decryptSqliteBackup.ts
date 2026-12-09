import { decryptSqliteBackup, parseSqliteBackupKey } from '../services/sqliteBackupCrypto';

const [sourcePath, destinationPath] = process.argv.slice(2);
async function main(): Promise<void> {
  if (!sourcePath || !destinationPath) {
    console.error('Usage: npm run backup:decrypt -- <backup.db.enc> <restored.db>');
    process.exitCode = 2;
    return;
  }

  try {
    const key = parseSqliteBackupKey(process.env.SQLITE_BACKUP_ENCRYPTION_KEY);
    await decryptSqliteBackup(sourcePath, destinationPath, key);
    console.log(`SQLite backup decrypted to: ${destinationPath}`);
  } catch (error) {
    console.error('Failed to decrypt SQLite backup:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

void main();
