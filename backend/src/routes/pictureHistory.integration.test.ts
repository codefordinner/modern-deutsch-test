import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('picture history is learner-owned, paginated, and marks entries viewed', async (t) => {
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

  const [learner, otherLearner] = await Promise.all([
    prisma.telegramUser.create({ data: { telegramId: `picture-history-${Date.now()}` } }),
    prisma.telegramUser.create({ data: { telegramId: `picture-history-other-${Date.now()}` } }),
  ]);
  const [session, otherSession] = await Promise.all([
    createUserSession(learner.id),
    createUserSession(otherLearner.id),
  ]);
  const picture = await prisma.picture.create({
    data: { title: 'Парк', dataUrl: 'data:image/png;base64,cGljdHVyZQ==' },
  });
  const rows = await Promise.all(Array.from({ length: 21 }, (_, index) =>
    prisma.pictureDescriptionHistory.create({
      data: {
        learnerId: learner.id,
        jobId: `picture-history-job-${learner.id}-${index}`,
        pictureId: picture.id,
        pictureTitle: `Парк ${index}`,
        pictureUpdatedAt: picture.updatedAt,
        answer: `Beschreibung ${index}`,
        result: JSON.stringify({ report: 'Проверка завершена' }),
        score: index,
        createdAt: new Date(Date.now() + index * 1000),
      },
    }),
  ));
  const foreignRow = await prisma.pictureDescriptionHistory.create({
    data: {
      learnerId: otherLearner.id,
      jobId: `picture-history-foreign-${otherLearner.id}`,
      pictureTitle: 'Чужая картинка',
      answer: 'Не показывать',
      result: '{}',
      score: 1,
    },
  });
  const cookie = `${USER_SESSION_COOKIE}=${session}`;
  const otherCookie = `${USER_SESSION_COOKIE}=${otherSession}`;

  const anonymous = await fetch(`${base}/api/pictures/history`);
  assert.equal(anonymous.status, 401);
  const anonymousCompleted = await fetch(`${base}/api/pictures/history/completed-ids`);
  assert.equal(anonymousCompleted.status, 401);
  const ownCompleted = await fetch(`${base}/api/pictures/history/completed-ids`, { headers: { cookie } });
  assert.equal(ownCompleted.status, 200);
  assert.equal(ownCompleted.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ownCompleted.json(), [picture.id]);
  const otherCompleted = await fetch(`${base}/api/pictures/history/completed-ids`, { headers: { cookie: otherCookie } });
  assert.deepEqual(await otherCompleted.json(), []);

  const firstPageAuthResponse = await fetch(`${base}/api/pictures/history`, {
    headers: { cookie },
  });
  assert.equal(firstPageAuthResponse.status, 200);
  assert.equal(firstPageAuthResponse.headers.get('cache-control'), 'no-store');
  const firstPage = await firstPageAuthResponse.json() as {
    items: Array<{ id: string }>;
    unreadCount: number;
    nextCursor: string | null;
  };
  assert.equal(firstPage.items.length, 20);
  assert.equal(firstPage.unreadCount, 21);
  assert.ok(firstPage.nextCursor);
  assert.equal(firstPage.items[0].id, rows[20].id);

  const secondPageResponse = await fetch(
    `${base}/api/pictures/history?cursor=${encodeURIComponent(firstPage.nextCursor!)}`,
    { headers: { cookie } },
  );
  const secondPage = await secondPageResponse.json() as { items: Array<{ id: string }>; nextCursor: string | null };
  assert.equal(secondPage.items.length, 1);
  assert.equal(secondPage.items[0].id, rows[0].id);
  assert.equal(secondPage.nextCursor, null);

  const foreignDetail = await fetch(`${base}/api/pictures/history/${rows[0].id}`, {
    headers: { cookie: otherCookie },
  });
  assert.equal(foreignDetail.status, 404);
  const ownDetail = await fetch(`${base}/api/pictures/history/${rows[0].id}`, {
    headers: { cookie },
  });
  assert.equal(ownDetail.status, 200);
  assert.equal(ownDetail.headers.get('cache-control'), 'no-store');

  const markForeignViewed = await fetch(`${base}/api/pictures/history/${rows[0].id}/viewed`, {
    method: 'POST',
    headers: { cookie: otherCookie, origin: base },
  });
  assert.equal(markForeignViewed.status, 404);
  const markViewed = await fetch(`${base}/api/pictures/history/${rows[0].id}/viewed`, {
    method: 'POST',
    headers: { cookie, origin: base },
  });
  assert.equal(markViewed.status, 200);
  assert.equal((await markViewed.json() as { unreadCount: number }).unreadCount, 20);
  assert.equal(await prisma.pictureDescriptionHistory.count({ where: { learnerId: otherLearner.id } }), 1);

  const unreadResponse = await fetch(`${base}/api/pictures/history?unread=true`, {
    headers: { cookie },
  });
  assert.equal((await unreadResponse.json() as { items: unknown[] }).items.length, 20);
  assert.equal(foreignRow.learnerId, otherLearner.id);
});
