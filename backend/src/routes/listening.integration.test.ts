import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { MAX_PASSAGE_LENGTH, MAX_SEGMENT_LENGTH, splitListeningText } from '../services/listening';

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

test('short sentences and maximum-length audio fit the request budget on cold and warm caches', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE }] = await Promise.all([
    import('../app'), import('../db'), import('../services/telegramAuth'),
  ]);
  const synthesized: string[] = [];
  const piper = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { text } = JSON.parse(body);
    // One PCM sample identifies the exact fragment in the returned recording.
    const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000', 'hex');
    wav.writeUInt16LE(synthesized.push(text), 44);
    res.end(wav);
  });
  const server = createServer(createApp());
  const previousUrl = process.env.PIPER_URL;
  t.after(async () => {
    if (previousUrl === undefined) delete process.env.PIPER_URL;
    else process.env.PIPER_URL = previousUrl;
    server.close();
    piper.close();
    await prisma.$disconnect();
  });
  async function listen(app: typeof server) {
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
    const address = app.address();
    assert.ok(address && typeof address === 'object');
    return `http://127.0.0.1:${address.port}`;
  }
  process.env.PIPER_URL = await listen(piper);
  const base = `${await listen(server)}/api/listening`;
  const learner = await prisma.telegramUser.create({ data: { telegramId: `audio-${Date.now()}` } });
  const headers = { cookie: `${USER_SESSION_COOKIE}=${await createUserSession(learner.id)}` };
  const short = Array.from({ length: 61 }, (_, i) => `Satz ${i}.`).join(' ');
  const longest = Array.from({ length: 99 }, (_, i) => String(i).padEnd(99, 'a') + '.').join(' ') + '!!';
  assert.equal(longest.length, MAX_PASSAGE_LENGTH);
  for (const text of [short, longest]) {
    const passage = await prisma.listeningPassage.create({ data: {
      title: 'Test', level: 'A1', text, isActive: true,
      questions: { create: { prompt: 'Was?', options: '["a","b","c","d"]', answer: 0, position: 0 } },
    } });
    const url = `${base}/${passage.id}`;
    assert.equal((await fetch(`${url}/audio/0`)).status, 401);
    const { segments } = await fetch(url, { headers }).then((res) => res.json()) as { segments: string[] };
    assert.equal(segments.join(' '), text);
    const fragments = splitListeningText(text);
    assert.ok(fragments.every((part) => part.length <= MAX_SEGMENT_LENGTH));
    const before = synthesized.length;
    for (const cache of ['cold', 'warm']) {
      const heard: string[] = [];
      for (const index of segments.keys()) {
        const response = await fetch(`${url}/audio/${index}`, { headers });
        assert.equal(response.status, 200, `${cache} cache, segment ${index + 1}`);
        const recording = Buffer.from(await response.arrayBuffer());
        assert.equal(recording.readUInt32LE(40), recording.length - 44);
        for (let offset = 44; offset < recording.length; offset += 2)
          heard.push(synthesized[recording.readUInt16LE(offset) - 1]);
      }
      assert.deepEqual(heard, fragments);
      assert.equal(heard.join(' '), text);
      assert.equal(synthesized.length - before, new Set(fragments).size);
    }
    assert.ok(segments.length <= 25);
  }
});
