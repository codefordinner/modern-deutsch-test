import assert from 'node:assert/strict';
import test from 'node:test';
import { scheduleMaintenance } from './maintenance';
import { drainBackgroundTasks } from './shutdown';

test('maintenance runs immediately, skips overlapping ticks and waits for pending writes on shutdown', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const controller = new AbortController();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  scheduleMaintenance('test', 100, async () => {
    calls++;
    if (calls === 2) await pending;
  }, controller.signal);
  assert.equal(calls, 1);
  await drainBackgroundTasks();
  t.mock.timers.tick(100);
  assert.equal(calls, 2);
  t.mock.timers.tick(300);
  assert.equal(calls, 2);
  controller.abort();
  let stopped = false;
  const stopping = drainBackgroundTasks().then(() => { stopped = true; });
  await Promise.resolve();
  assert.equal(stopped, false);
  release();
  await stopping;
  t.mock.timers.tick(100);
  assert.equal(calls, 2);
});

test('a failed backup does not stop cleanup or the next backup', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const log = t.mock.method(console, 'error', () => {});
  const controller = new AbortController();
  let backups = 0;
  let cleanups = 0;
  scheduleMaintenance('backup', 200, async () => {
    if (++backups === 1) throw new Error('test failure');
  }, controller.signal);
  scheduleMaintenance('cleanup', 100, async () => { cleanups++; }, controller.signal);
  await drainBackgroundTasks();
  t.mock.timers.tick(100);
  await drainBackgroundTasks();
  assert.deepEqual([cleanups, backups], [2, 1]);
  t.mock.timers.tick(100);
  await drainBackgroundTasks();
  controller.abort();
  assert.deepEqual([cleanups, backups], [3, 2]);
  assert.equal(log.mock.callCount(), 1);
});
