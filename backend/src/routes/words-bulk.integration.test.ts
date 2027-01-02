import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

test('bulk word changes roll back all chunks when a later chunk fails', async (t) => {
  const [{ createApp }, { prisma }, { createUserSession, USER_SESSION_COOKIE }] = await Promise.all([
    import('../app'),
    import('../db'),
    import('../services/telegramAuth'),
  ]);
  const server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS bulk_chunk_failure');
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$disconnect();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const admin = await prisma.telegramUser.create({ data: { telegramId: `bulk-admin-${Date.now()}`, isAdmin: true } });
  const token = await createUserSession(admin.id);
  const original = await prisma.category.create({ data: { name: `Bulk original ${Date.now()}` } });
  const target = await prisma.category.create({ data: { name: `Bulk target ${Date.now()}` } });
  const first = await prisma.word.create({ data: { de: 'bulk first', ru: 'первое', categoryId: original.id } });
  const last = await prisma.word.create({ data: { de: 'bulk last', ru: 'последнее', categoryId: original.id } });
  // Only two words need to exist: the filler IDs force them into different 500-ID chunks.
  const ids = [first.id, ...Array.from({ length: 499 }, (_, i) => `missing-bulk-${i}`), last.id];
  const send = (path: string, data: object) => fetch(`${base}/api/words/bulk/${path}`, {
    method: 'POST',
    headers: { Origin: base, Cookie: `${USER_SESSION_COOKIE}=${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ids, ...data }),
  });
  const failOnLast = async (operation: 'UPDATE' | 'DELETE') => {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER bulk_chunk_failure BEFORE ${operation} ON "Word"
       WHEN OLD."id" = '${last.id}'
       BEGIN SELECT RAISE(ABORT, 'fail on later chunk'); END`,
    );
  };
  const clearFailure = () => prisma.$executeRawUnsafe('DROP TRIGGER bulk_chunk_failure');

  await failOnLast('UPDATE');
  assert.equal((await send('category', { categoryId: target.id })).status, 500);
  assert.equal((await prisma.word.findUniqueOrThrow({ where: { id: first.id } })).categoryId, original.id);
  await clearFailure();
  assert.equal((await send('category', { categoryId: target.id })).status, 200);
  assert.equal((await prisma.word.findUniqueOrThrow({ where: { id: first.id } })).categoryId, target.id);

  await failOnLast('UPDATE');
  assert.equal((await send('part-of-speech', { partOfSpeech: 'noun' })).status, 500);
  assert.equal((await prisma.word.findUniqueOrThrow({ where: { id: first.id } })).partOfSpeech, null);
  await clearFailure();
  assert.equal((await send('part-of-speech', { partOfSpeech: 'noun' })).status, 200);
  assert.equal((await prisma.word.findUniqueOrThrow({ where: { id: last.id } })).partOfSpeech, 'noun');

  await failOnLast('DELETE');
  assert.equal((await send('delete', {})).status, 500);
  assert.ok(await prisma.word.findUnique({ where: { id: first.id } }));
  assert.ok(await prisma.word.findUnique({ where: { id: last.id } }));
  await clearFailure();
  assert.equal((await send('delete', {})).status, 200);
  assert.equal(await prisma.word.count({ where: { id: { in: [first.id, last.id] } } }), 0);
});
