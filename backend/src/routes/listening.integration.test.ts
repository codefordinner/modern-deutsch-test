import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

test('listening drafts and answer keys are admin-only; learners get server-checked answers', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE },
    { runListeningGeneration }] = await Promise.all([
    import('../app'), import('../db'), import('../services/telegramAuth'),
    import('../services/listeningGeneration'),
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
  assert.equal((await request('/admin/generations', learnerCookie)).status, 403);
  assert.equal((await request('/admin/generations', learnerCookie, 'POST', {
    topic: 'Der Bahnhof', level: 'A2', count: 2,
  })).status, 403);
  assert.equal((await request('/admin/generations', adminCookie, 'POST', {
    topic: 'Der Bahnhof', level: 'A2', count: 0,
  })).status, 400);
  assert.equal((await request('/', learnerCookie, 'POST', {})).status, 403);
  const draft = {
    title: 'Ein neuer Text', level: 'A2', text: 'Heute geht Anna nach Hause.', isActive: false,
    questions: [{ prompt: 'Wohin geht Anna?', options: ['Nach Hause', 'Zur Arbeit', 'Zur Schule', 'Zum Park'], answer: 0 }],
  };
  const created = await request('/', adminCookie, 'POST', draft);
  assert.equal(created.status, 201);
  const passage = await created.json() as { id: string; questions: Array<{ id: string; answer: number }> };
  assert.equal((await request('/', learnerCookie).then((response) => response.json()) as unknown[]).length, 0);
  const published = await request(`/${passage.id}`, adminCookie, 'PUT', {
    ...draft, isActive: true, questions: [{ ...draft.questions[0], id: passage.questions[0].id }],
  });
  assert.equal(published.status, 200);
  const listed = await request('/', learnerCookie).then((response) => response.json()) as
    Array<{ questionIds: string[]; questions?: unknown; text?: string }>;
  assert.deepEqual(listed[0].questionIds, [passage.questions[0].id]);
  assert.equal(listed[0].questions, undefined);
  assert.equal(listed[0].text, undefined);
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

  const generation = await prisma.listeningGenerationJob.create({
    data: { topic: 'Der Bahnhof', level: 'A2', count: 1 },
  });
  let textCalls = 0;
  const generatedQuestions = [{
    prompt: 'Wohin geht Anna?',
    options: ['Nach Hause', 'Zum Bahnhof', 'Zur Schule', 'Zum Park'],
    answer: 0,
  }];
  const createText = async () => {
    textCalls++;
    return { title: 'Annas Weg', text: 'Anna geht nach Hause.', level: 'A2' };
  };
  const createQuestions = async () => generatedQuestions;
  await runListeningGeneration(generation.id, createText, createQuestions);
  assert.equal(textCalls, 1);
  const completed = await prisma.listeningGenerationJob.findUniqueOrThrow({ where: { id: generation.id } });
  assert.equal(completed.status, 'completed');
  assert.ok(completed.passageId);
  assert.equal(completed.questions, null);
  const saved = await prisma.listeningPassage.findUniqueOrThrow({
    where: { id: completed.passageId! }, include: { questions: true },
  });
  assert.equal(saved.isActive, false);
  assert.equal(saved.questions[0].prompt, 'Wohin geht Anna?');
  assert.equal((await request('/admin/generations', adminCookie).then((response) =>
    response.json()) as Array<{ id: string; status: string }>).find((item) =>
    item.id === generation.id)?.status, 'completed');
  assert.equal((await request('/', learnerCookie).then((response) => response.json()) as unknown[]).length, 1);

  const interrupted = await prisma.listeningGenerationJob.create({
    data: {
      topic: 'Ein Ausflug', level: 'B1', count: 1, status: 'text_ready',
      title: 'Ein Ausflug', text: 'Anna geht nach Hause.',
    },
  });
  await runListeningGeneration(interrupted.id, async () => {
    throw new Error('Text should not regenerate after restart');
  }, createQuestions);
  assert.equal((await prisma.listeningGenerationJob.findUniqueOrThrow({
    where: { id: interrupted.id },
  })).status, 'completed');

  const saving = await prisma.listeningGenerationJob.create({
    data: {
      topic: 'Gespeicherte Fragen', level: 'A2', count: 1, status: 'saving',
      title: 'Annas Weg', text: 'Anna geht nach Hause.',
      questions: JSON.stringify(generatedQuestions),
    },
  });
  await runListeningGeneration(saving.id, async () => {
    throw new Error('Text should not regenerate');
  }, async () => {
    throw new Error('Questions should not regenerate');
  });
  assert.equal((await prisma.listeningGenerationJob.findUniqueOrThrow({
    where: { id: saving.id },
  })).status, 'completed');

  const invalid = await prisma.listeningGenerationJob.create({
    data: { topic: 'Ungültige Antworten', level: 'A1', count: 1 },
  });
  await runListeningGeneration(invalid.id, createText, async () => [{
    ...generatedQuestions[0], options: ['Ja', 'Ja', 'Nein', 'Vielleicht'],
  }]);
  assert.equal((await prisma.listeningGenerationJob.findUniqueOrThrow({
    where: { id: invalid.id },
  })).status, 'failed');
  assert.equal((await prisma.listeningPassage.count({
    where: { generationJobs: { some: { id: invalid.id } } },
  })), 0);
});
