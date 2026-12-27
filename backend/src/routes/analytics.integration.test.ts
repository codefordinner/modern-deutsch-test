import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('analytics events require Telegram auth and are attributed to the learner account', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE }] = await Promise.all([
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

  const anonymousEvent = await fetch(`${base}/api/analytics/event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ eventType: 'visit' }),
  });
  assert.equal(anonymousEvent.status, 401);

  const user = await prisma.telegramUser.create({ data: { telegramId: `analytics-${Date.now()}`, isAdmin: true } });
  const sessionToken = await createUserSession(user.id);
  const eventResponse = await fetch(`${base}/api/analytics/event`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `${USER_SESSION_COOKIE}=${sessionToken}`,
    },
    body: JSON.stringify({ eventType: 'quiz_answer', trainerType: 'pronouns', isCorrect: true }),
  });
  assert.equal(eventResponse.status, 200);

  const event = await prisma.analyticsEvent.findFirst({
    where: { learnerId: user.id, eventType: 'quiz_answer' },
  });
  assert.equal(event?.trainerType, 'pronouns');
  assert.equal(event?.isCorrect, true);
  assert.equal(event?.visitorId, null);

  await prisma.analyticsEvent.create({
    data: {
      eventType: 'quiz_answer',
      isCorrect: false,
      learnerId: user.id,
      timestamp: new Date('2020-05-12T12:00:00.000Z'),
    },
  });
  const sevenDayResponse = await fetch(`${base}/api/analytics/progress?range=7`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(sevenDayResponse.status, 200);
  const sevenDayHistory = await sevenDayResponse.json() as { days: Array<{ date: string; answers: number }> };
  assert.equal(sevenDayHistory.days.length, 7);
  assert.ok(sevenDayHistory.days.every((day) => !day.date.startsWith('2020-')));

  const thirtyDayResponse = await fetch(`${base}/api/analytics/progress?range=30`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(thirtyDayResponse.status, 200);
  const thirtyDayHistory = await thirtyDayResponse.json() as { days: Array<{ date: string }> };
  assert.equal(thirtyDayHistory.days.length, 30);

  const allTimeResponse = await fetch(`${base}/api/analytics/progress?range=all`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(allTimeResponse.status, 200);
  const allTimeHistory = await allTimeResponse.json() as { days: Array<{ date: string; answers: number }> };
  assert.ok(allTimeHistory.days.some((month) => month.date === '2020-05-01' && month.answers === 1));

  await prisma.analyticsEvent.create({
    data: { eventType: 'visit', visitorId: 'legacy-visitor', ipAddress: '127.0.0.1' },
  });
  const statsResponse = await fetch(`${base}/api/analytics/stats?days=7`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(statsResponse.status, 200);
  const stats = await statsResponse.json() as {
    totals: { registeredLearners: number; activeLearners: number; visits: number; answers: number };
  };
  assert.ok(stats.totals.registeredLearners >= 1);
  assert.equal(stats.totals.activeLearners, 1);
  assert.equal(stats.totals.visits, 0);
  assert.equal(stats.totals.answers, 1);
});
