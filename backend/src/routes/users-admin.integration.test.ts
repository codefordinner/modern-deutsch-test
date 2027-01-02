import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { SCORE_TRAINERS, SRS_TRAINERS } from '@sprachfunke/shared';
import type { SyncDaily } from '../services/srsSync';

const originHeaders = (base: string) => ({ Origin: base, 'content-type': 'application/json' });

test('admin user management lists accounts, exposes progress, and blocks/revokes a learner session', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession }] = await Promise.all([
    import('../app'),
    import('../db'),
    import('../services/telegramAuth'),
  ]);
  const server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$disconnect();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const admin = await prisma.telegramUser.create({ data: { telegramId: 'users-admin', isAdmin: true } });
  const learner = await prisma.telegramUser.create({ data: { telegramId: 'users-learner', username: 'learner_test' } });
  const stale = { day: '2026-03-10', count: 12, updatedAt: Date.now() - 1000 };
  const initial = { onboardingSeen: true, daily: stale };
  await prisma.learnerProgress.create({ data: {
    userId: learner.id, data: JSON.stringify(initial), dailyDay: stale.day, dailyCount: stale.count,
  } });
  const adminToken = await createUserSession(admin.id);
  const learnerToken = await createUserSession(learner.id);
  const adminCookie = `learner_session=${adminToken}`;
  const learnerCookie = `learner_session=${learnerToken}`;

  const listed = await fetch(`${base}/api/users`, { headers: { Cookie: adminCookie } });
  assert.equal(listed.status, 200);
  assert.equal(listed.headers.get('cache-control'), 'no-store');
  const body = await listed.json() as { users: Array<{ id: string; telegramId: string; username: string | null; hasProgress: boolean }> };
  assert.ok(body.users.some((user) => user.id === learner.id && user.telegramId === learner.telegramId && user.username === 'learner_test' && user.hasProgress));
  assert.ok(body.users.some((user) => user.id === admin.id && user.username === null));

  const snapshot = await fetch(`${base}/api/users/${learner.id}/progress`, { headers: { Cookie: adminCookie } });
  assert.equal(snapshot.status, 200);
  assert.deepEqual((await snapshot.json() as { progress: { data: unknown } }).progress.data, initial);

  const reset = await fetch(`${base}/api/users/${learner.id}/progress`, {
    method: 'DELETE', headers: { Origin: base, Cookie: adminCookie },
  });
  assert.equal(reset.status, 200);
  const missingReset = await fetch(`${base}/api/users/does-not-exist/progress`, {
    method: 'DELETE', headers: { Origin: base, Cookie: adminCookie },
  });
  assert.equal(missingReset.status, 404);
  const resetProgress = await prisma.learnerProgress.findUniqueOrThrow({ where: { userId: learner.id } });
  const resetData = JSON.parse(resetProgress.data) as { resetAt: Record<string, number>; scores: Record<string, { total: number; updatedAt: number }>; settings: { dailyGoal: number; updatedAt: number; trainerPrefsUpdatedAt: number }; daily: { day: string; count: number; updatedAt: number } };
  assert.ok(resetProgress.revision > 0);
  assert.deepEqual(Object.keys(resetData.resetAt), [...SRS_TRAINERS, 'listening']);
  assert.deepEqual(Object.keys(resetData.scores), SCORE_TRAINERS);
  assert.ok(Object.values(resetData.resetAt).every((value) => value > 0));
  assert.equal(resetData.resetAt.listening, resetData.resetAt.words);
  assert.ok(Object.values(resetData.scores).every((score) => score.total === 0 && score.updatedAt > 0));
  assert.equal(resetProgress.dailyGoal, 0);
  assert.equal(resetProgress.dailyDay, null);
  assert.equal(resetProgress.dailyCount, 0);
  assert.equal(resetData.settings.dailyGoal, 0);
  assert.ok(resetData.settings.updatedAt > 0 && resetData.settings.trainerPrefsUpdatedAt > 0);
  assert.deepEqual(resetData.daily, { day: '', count: 0, updatedAt: resetData.settings.updatedAt });

  await t.test('a stale device cannot undo the daily reset or the first new answer', async () => {
    const sync = async (cookie: string, daily?: SyncDaily) => {
      const response = await fetch(`${base}/api/learner-auth/progress/srs`, {
        method: 'POST', headers: { ...originHeaders(base), Cookie: cookie },
        body: JSON.stringify({ data: { daily }, sinceRevision: -1 }),
      });
      assert.equal(response.status, 200);
      return (await response.json() as { data: { daily: SyncDaily } }).data.daily;
    };
    const secondDevice = `learner_session=${await createUserSession(learner.id)}`;
    assert.deepEqual(await sync(secondDevice, stale), resetData.daily);
    assert.deepEqual(await sync(secondDevice, stale), resetData.daily);
    const firstAnswer = { day: stale.day, count: 1, updatedAt: resetData.daily.updatedAt + 1 };
    assert.deepEqual(await sync(learnerCookie, firstAnswer), firstAnswer);
    assert.deepEqual(await sync(secondDevice, stale), firstAnswer);
    assert.deepEqual(await sync(`learner_session=${await createUserSession(learner.id)}`), firstAnswer);
  });

  const banned = await fetch(`${base}/api/users/${learner.id}/ban`, {
    method: 'PATCH', headers: { ...originHeaders(base), Cookie: adminCookie }, body: JSON.stringify({ isBanned: true }),
  });
  assert.equal(banned.status, 200);
  const denied = await fetch(`${base}/api/learner-auth/me`, { headers: { Cookie: learnerCookie } });
  assert.equal(denied.status, 401);
});
