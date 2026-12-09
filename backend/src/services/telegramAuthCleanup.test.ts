import test from 'node:test';
import assert from 'node:assert/strict';
import { obsoleteSqliteBackupNames } from './telegramAuthCleanup';

test('SQLite backup retention only removes dated backup files beyond the seven newest', () => {
  const names = [
    'backup-2026-01-01.db',
    'backup-2026-01-02.db',
    'backup-2026-01-03.db',
    'backup-2026-01-04.db',
    'backup-2026-01-05.db',
    'backup-2026-01-06.db',
    'backup-2026-01-07.db',
    'backup-2026-01-08.db',
    'backup-latest.db',
    'backup-2026-01-01.db.enc',
    'unrelated.db',
  ];

  assert.deepEqual(obsoleteSqliteBackupNames(names), ['backup-2026-01-01.db']);
});
