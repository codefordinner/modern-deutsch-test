import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('trainer resources and paid picture AI require a learner session; quota is per learner', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE }, { registerAiUsage, releaseAiUsage }] =
    await Promise.all([
      import('../app'),
      import('../db'),
      import('../services/telegramAuth'),
      import('../services/aiUsage'),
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

  for (const path of ['/words', '/categories', '/audio?text=Hallo', '/pictures']) {
    const response = await fetch(`${base}/api${path}`);
    assert.equal(response.status, 401, `${path} must require a learner session`);
  }
  const check = await fetch(`${base}/api/pictures/example/check-answer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answer: 'Hallo' }),
  });
  assert.equal(check.status, 401);

  const first = await prisma.telegramUser.create({ data: { telegramId: `quota-a-${Date.now()}` } });
  const second = await prisma.telegramUser.create({ data: { telegramId: `quota-b-${Date.now()}` } });
  const firstToken = await createUserSession(first.id);
  const authedCategories = await fetch(`${base}/api/categories`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${firstToken}` },
  });
  assert.equal(authedCategories.status, 200);
  assert.equal((await registerAiUsage(first.id)).allowed, true);
  assert.equal((await registerAiUsage(first.id)).allowed, true);
  assert.equal((await registerAiUsage(second.id)).allowed, true);
  const [firstCount, secondCount] = await Promise.all([
    prisma.aiDailyUsage.findFirst({ where: { userId: first.id } }),
    prisma.aiDailyUsage.findFirst({ where: { userId: second.id } }),
  ]);
  assert.equal(firstCount?.count, 2);
  assert.equal(secondCount?.count, 1);
  const reservation = await registerAiUsage(first.id);
  assert.equal(reservation.allowed, true);
  assert.ok(reservation.day);
  await releaseAiUsage(first.id, reservation.day!);
  const afterRelease = await prisma.aiDailyUsage.findFirst({ where: { userId: first.id } });
  assert.equal(afterRelease?.count, 2);
});
