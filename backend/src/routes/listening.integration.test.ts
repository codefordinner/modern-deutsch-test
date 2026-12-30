import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('listening drafts and answer keys are admin-only; learners get server-checked answers', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE }] = await Promise.all([
    import('../app'), import('../db'), import('../services/telegramAuth'),
  ]);
  const server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$disconnect();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api/listening`;
  const learner = await prisma.telegramUser.create({ data: { telegramId: `listening-learner-${Date.now()}` } });
  const admin = await prisma.telegramUser.create({ data: { telegramId: `listening-admin-${Date.now()}`, isAdmin: true } });
  const learnerCookie = `${USER_SESSION_COOKIE}=${await createUserSession(learner.id)}`;
  const adminCookie = `${USER_SESSION_COOKIE}=${await createUserSession(admin.id)}`;
  const request = (url: string, cookie?: string, method = 'GET', body?: unknown) =>
    fetch(`${base}${url}`, { method, headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });

  assert.equal((await request('/')).status, 401);
  assert.equal((await request('/admin', learnerCookie)).status, 403);
  assert.equal((await request('/', learnerCookie, 'POST', {})).status, 403);
  const draft = {
    title: 'Ein neuer Text', level: 'A2', text: 'Heute geht Anna nach Hause.', isActive: false,
    questions: [{ prompt: 'Куда идёт Анна?', options: ['Домой', 'На работу', 'В школу', 'В парк'], answer: 0 }],
  };
  const created = await request('/', adminCookie, 'POST', draft);
  assert.equal(created.status, 201);
  const passage = await created.json() as { id: string; questions: Array<{ id: string; answer: number }> };
  assert.equal((await request('/', learnerCookie).then((response) => response.json()) as unknown[]).length, 0);
  const published = await request(`/${passage.id}`, adminCookie, 'PUT', {
    ...draft, isActive: true, questions: [{ ...draft.questions[0], id: passage.questions[0].id }],
  });
  assert.equal(published.status, 200);
  const student = await request(`/${passage.id}`, learnerCookie);
  assert.equal(student.status, 200);
  const content = await student.json() as { questions: Array<Record<string, unknown>>; segments: string[] };
  assert.equal(content.questions[0].answer, undefined);
  assert.deepEqual(content.segments, [draft.text]);
  assert.equal((await request(`/${passage.id}/check`, learnerCookie, 'POST', {
    answers: [{ id: passage.questions[0].id, answer: 0 }],
  }).then((response) => response.json()) as { results: Array<{ correct: boolean }> }).results[0].correct, true);
  assert.equal((await request(`/${passage.id}/check`, learnerCookie, 'POST', {
    answers: [{ id: 'foreign', answer: 0 }],
  })).status, 400);
});
