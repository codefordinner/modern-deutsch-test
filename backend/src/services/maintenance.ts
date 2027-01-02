import { config } from '../config';
import { shutdownSignal, trackBackgroundTask } from './shutdown';
import { backupSqlite } from './sqliteBackup';
import { cleanupExpiredTelegramAuth } from './telegramAuthCleanup';

const HOUR_MS = 60 * 60 * 1000;

export function scheduleMaintenance(
  name: string, intervalMs: number, run: () => Promise<void>, signal: AbortSignal,
): void {
  if (signal.aborted) return;
  let running = false;
  const tick = () => {
    if (running || signal.aborted) return;
    running = true;
    trackBackgroundTask(run()
      .catch(() => console.error(`[db] ${name} failed`))
      .finally(() => { running = false; }));
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  tick();
}

export function startMaintenance(): void {
  scheduleMaintenance('expired record cleanup', HOUR_MS, cleanupExpiredTelegramAuth, shutdownSignal);
  if (config.sqliteBackupDir) {
    scheduleMaintenance('SQLite backup', 24 * HOUR_MS, backupSqlite, shutdownSignal);
  }
}
