import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { prisma } from '../db';
import { clearFinishedAdminAIBulkJobs, listAIBulkJobs, readAIBulkJob } from './aiBulkJobs';
import { clearFinishedAIQueueItems, enqueueAI, readAIQueue } from './aiQueue';

test('admin monitoring lists summaries and loads word results only by ID', async (t) => {
  const id = randomUUID();
  const learnerId = randomUUID();
  const result = { skippedIds: ['word-1'] };
  const data = { total: 3, completed: 3, count: 2, status: 'completed', result: JSON.stringify(result) };
  await prisma.aiBulkJob.createMany({ data: [
    { ...data, id, operation: 'word-check' },
    { ...data, id: learnerId, ownerId: 'learner-test', operation: 'picture-check' },
  ] });
  t.after(async () => { await prisma.aiBulkJob.deleteMany({ where: { id: { in: [id, learnerId] } } }); });
  const jobs = await listAIBulkJobs();
  const summary = jobs.find((job) => job.id === id);
  assert.equal(summary?.count, 2);
  assert.equal(summary?.result, undefined);
  assert.ok(!jobs.some((job) => job.id === learnerId));
  assert.deepEqual((await readAIBulkJob(id))?.result, result);
});

test('clearing admin AI history removes finished jobs but preserves active and learner jobs', async () => {
  const ids = Array.from({ length: 4 }, () => randomUUID());
  const statuses = ['failed', 'completed', 'running', 'failed'];
  try {
    for (let index = 0; index < ids.length; index++) {
      await prisma.aiBulkJob.create({
        data: {
          id: ids[index], status: statuses[index], total: 1, completed: 0,
          operation: 'listening-text', ownerId: index === 3 ? 'learner-test' : null,
        },
      });
    }
    await clearFinishedAdminAIBulkJobs();
    assert.equal(await readAIBulkJob(ids[0]), null);
    assert.equal(await readAIBulkJob(ids[1]), null);
    assert.equal((await readAIBulkJob(ids[2]))?.status, 'running');
    assert.equal((await readAIBulkJob(ids[3]))?.status, 'failed');
  } finally {
    await prisma.aiBulkJob.deleteMany({ where: { id: { in: ids } } });
  }
});

test('clearing queue history preserves requests still running', async () => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const finished = await enqueueAI('test-finished', undefined, async () => 'ok');
  assert.equal(finished, 'ok');
  const running = enqueueAI('test-running', undefined, async () => { await waiting; });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(readAIQueue().items.some((item) => item.operation === 'test-finished'));
    clearFinishedAIQueueItems();
    assert.equal(readAIQueue().items.some((item) => item.operation === 'test-finished'), false);
    assert.ok(readAIQueue().items.some((item) => item.operation === 'test-running'));
  } finally {
    release();
    await running;
    clearFinishedAIQueueItems();
  }
});
