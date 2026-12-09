import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decryptSqliteBackup, encryptSqliteBackup, parseSqliteBackupKey } from './sqliteBackupCrypto';
import { obsoleteSqliteBackupNames } from './telegramAuthCleanup';

test('SQLite backup retention removes plaintext backups and keeps only the seven newest encrypted files', () => {
  const names = [
    'backup-2026-01-01.db',
    'backup-2026-01-02.db',
    'backup-2026-01-01.db.enc',
    'backup-2026-01-02.db.enc',
    'backup-2026-01-03.db.enc',
    'backup-2026-01-04.db.enc',
    'backup-2026-01-05.db.enc',
    'backup-2026-01-06.db.enc',
    'backup-2026-01-07.db.enc',
    'backup-2026-01-08.db.enc',
    'backup-latest.db',
    'unrelated.db',
  ];

  assert.deepEqual(obsoleteSqliteBackupNames(names), [
    'backup-2026-01-01.db',
    'backup-2026-01-02.db',
    'backup-2026-01-01.db.enc',
  ]);
});

test('encrypted SQLite backups can be restored and reject modified ciphertext', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'sqlite-backup-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, 'source.db');
  const encrypted = path.join(directory, 'backup.db.enc');
  const restored = path.join(directory, 'restored.db');
  const tampered = path.join(directory, 'tampered.db.enc');
  const original = Buffer.from('sqlite database snapshot');
  const key = parseSqliteBackupKey('ab'.repeat(32));

  await writeFile(source, original);
  await encryptSqliteBackup(source, encrypted, key);
  await decryptSqliteBackup(encrypted, restored, key);
  assert.deepEqual(await readFile(restored), original);

  const encryptedBytes = await readFile(encrypted);
  encryptedBytes[encryptedBytes.length - 1] ^= 0xff;
  await writeFile(tampered, encryptedBytes);
  await assert.rejects(decryptSqliteBackup(tampered, path.join(directory, 'invalid.db'), key));
});

test('SQLite backup encryption keys must be 32-byte hexadecimal values', () => {
  assert.equal(parseSqliteBackupKey('ab'.repeat(32)).length, 32);
  assert.throws(() => parseSqliteBackupKey(undefined));
  assert.throws(() => parseSqliteBackupKey('not-a-key'));
});
