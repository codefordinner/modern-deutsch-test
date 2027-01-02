import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('analytics events require Telegram auth and are attributed to the learner account', async (t) => {
  const previousZone = process.env.STATS_TIMEZONE;
  process.env.STATS_TIMEZONE = 'UTC';
  t.after(() => {
    if (previousZone === undefined) delete process.env.STATS_TIMEZONE;
    else process.env.STATS_TIMEZONE = previousZone;
  });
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
  const firstDay = (range: number) => {
    const date = new Date();
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - range + 1);
    return date;
  };
  const learner = await prisma.telegramUser.create({ data: { telegramId: `analytics-learner-${Date.now()}` } });
  const beforeWeek = new Date(firstDay(7).getTime() - 1);
  await prisma.analyticsEvent.createMany({
    data: [
      { eventType: 'quiz_answer', learnerId: user.id, timestamp: firstDay(7), isCorrect: true },
      { eventType: 'quiz_answer', learnerId: user.id, timestamp: beforeWeek, isCorrect: false },
      { eventType: 'quiz_answer', learnerId: user.id, timestamp: new Date(firstDay(30).getTime() - 1), isCorrect: false },
      { eventType: 'tab_switch', learnerId: learner.id, timestamp: beforeWeek },
    ],
  });
  const sevenDayResponse = await fetch(`${base}/api/analytics/progress?range=7`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(sevenDayResponse.status, 200);
  const sevenDayHistory = await sevenDayResponse.json() as { days: Array<{ date: string; answers: number }> };
  assert.equal(sevenDayHistory.days.length, 7);
  assert.equal(sevenDayHistory.days[0].date, firstDay(7).toISOString().slice(0, 10));
  assert.equal(sevenDayHistory.days.reduce((sum, day) => sum + day.answers, 0), 2);

  const thirtyDayResponse = await fetch(`${base}/api/analytics/progress?range=30`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(thirtyDayResponse.status, 200);
  const thirtyDayHistory = await thirtyDayResponse.json() as { days: Array<{ date: string; answers: number }> };
  assert.equal(thirtyDayHistory.days.length, 30);
  assert.equal(thirtyDayHistory.days[0].date, firstDay(30).toISOString().slice(0, 10));
  assert.equal(thirtyDayHistory.days.reduce((sum, day) => sum + day.answers, 0), 3);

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
  assert.equal(stats.totals.answers, 2);

  await prisma.analyticsEvent.create({
    data: { eventType: 'visit', learnerId: user.id },
  });
  await prisma.analyticsEvent.create({
    data: { eventType: 'tab_switch', learnerId: user.id, trainerType: 'words' },
  });
  const cachedSevenDayResponse = await fetch(`${base}/api/analytics/stats?days=7`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal((await cachedSevenDayResponse.json() as { totals: { visits: number } }).totals.visits, 0);
  const thirtyDayStatsResponse = await fetch(`${base}/api/analytics/stats?days=30`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal((await thirtyDayStatsResponse.json() as { totals: { visits: number } }).totals.visits, 1);

  const anonymousDelete = await fetch(`${base}/api/analytics/visits`, { method: 'DELETE' });
  assert.equal(anonymousDelete.status, 403);
  const learnerToken = await createUserSession(learner.id);
  const learnerDelete = await fetch(`${base}/api/analytics/visits`, {
    method: 'DELETE',
    headers: { cookie: `${USER_SESSION_COOKIE}=${learnerToken}` },
  });
  assert.equal(learnerDelete.status, 403);
  const crossOriginDelete = await fetch(`${base}/api/analytics/visits`, {
    method: 'DELETE',
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}`, origin: 'https://other.example' },
  });
  assert.equal(crossOriginDelete.status, 403);

  const deleteResponse = await fetch(`${base}/api/analytics/visits`, {
    method: 'DELETE',
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  assert.equal(deleteResponse.status, 200);
  assert.equal((await deleteResponse.json() as { deleted: number }).deleted, 2);
  assert.equal(await prisma.analyticsEvent.count({ where: { eventType: 'visit' } }), 0);
  assert.equal(await prisma.analyticsEvent.count({ where: { eventType: 'quiz_answer', learnerId: user.id } }), 5);
  assert.equal(await prisma.analyticsEvent.count({ where: { eventType: 'tab_switch', learnerId: user.id } }), 1);

  for (const days of [7, 30]) {
    const refreshed = await fetch(`${base}/api/analytics/stats?days=${days}`, {
      headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
    });
    const refreshedStats = await refreshed.json() as { totals: { visits: number; answers: number } };
    assert.equal(refreshedStats.totals.visits, 0);
    assert.equal(refreshedStats.totals.answers, days === 7 ? 2 : 3);
  }
  const progressAfterDelete = await fetch(`${base}/api/analytics/progress?range=all`, {
    headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
  });
  const progress = await progressAfterDelete.json() as { days: Array<{ answers: number }> };
  assert.equal(progress.days.reduce((sum, day) => sum + day.answers, 0), 5);

  const midnight = firstDay(1);
  midnight.setUTCDate(midnight.getUTCDate() + 1);
  t.mock.timers.enable({ apis: ['Date'], now: midnight.getTime() - 1 });
  const lastStatsDate = async () => {
    const response = await fetch(`${base}/api/analytics/stats?days=90`, {
      headers: { cookie: `${USER_SESSION_COOKIE}=${sessionToken}` },
    });
    assert.equal(response.status, 200);
    const { daily } = await response.json() as { daily: Array<{ date: string }> };
    return daily.at(-1)?.date;
  };
  assert.equal(await lastStatsDate(), firstDay(1).toISOString().slice(0, 10));
  t.mock.timers.tick(1);
  assert.equal(await lastStatsDate(), midnight.toISOString().slice(0, 10));
});
