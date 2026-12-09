import assert from 'node:assert/strict';
import test from 'node:test';
import { emptySyncData } from './srsSync';
import { syncLearnerProgress, type ProgressRecord } from './learnerProgress';

function createStore(initial: { data: string; revision: number } | null) {
  let row: ({ userId: string } & ProgressRecord) | null = initial
    ? { userId: 'learner', ...initial, dailyGoal: 20, dailyDay: null, dailyCount: 0 }
    : null;
  return {
    learnerProgress: {
      findUnique: async () => row ? { ...row } : null,
      create: async ({ data }: { data: { userId: string; data: string; revision: number; dailyGoal: number; dailyDay: string | null; dailyCount: number } }) => {
        row = { ...data };
      },
      updateMany: async ({ where, data }: {
        where: { userId: string; revision: number };
        data: { data?: string; revision: number | { increment: number }; dailyGoal?: number; dailyDay?: string | null; dailyCount?: number };
      }) => {
        if (!row || row.userId !== where.userId || row.revision !== where.revision) return { count: 0 };
        row = {
          ...row,
          ...(data.data === undefined ? {} : { data: data.data }),
          revision: typeof data.revision === 'number' ? data.revision : row.revision + data.revision.increment,
          ...(data.dailyGoal === undefined ? {} : { dailyGoal: data.dailyGoal }),
          ...(data.dailyDay === undefined ? {} : { dailyDay: data.dailyDay }),
          ...(data.dailyCount === undefined ? {} : { dailyCount: data.dailyCount }),
        };
        return { count: 1 };
      },
    },
    get row() { return row; },
  };
}

test('returns server changes by revision even when their client timestamp is old', async () => {
  const serverData = emptySyncData();
  serverData.srs.words['word:ru_to_de:base'] = {
    box: 3, streak: 2, mistakes: 1,
    lastReviewed: '2020-01-01T10:00:00.000Z',
    nextReview: '2020-01-04T10:00:00.000Z',
  };
  const store = createStore({ data: JSON.stringify(serverData), revision: 8 });

  const result = await syncLearnerProgress(store, 'learner', emptySyncData(), 7);

  assert.equal(result.revision, 8);
  assert.ok(result.data.srs.words['word:ru_to_de:base']);
});

test('does not increment revision or send a full snapshot when nothing changed', async () => {
  const data = emptySyncData();
  data.srs.words['word:ru_to_de:base'] = {
    box: 1, streak: 0, mistakes: 0,
    lastReviewed: '2026-06-01T10:00:00.000Z',
    nextReview: '2026-06-02T10:00:00.000Z',
  };
  const store = createStore({ data: JSON.stringify(data), revision: 8 });

  const result = await syncLearnerProgress(store, 'learner', data, 8);

  assert.equal(result.revision, 8);
  assert.deepEqual(result.data.srs.words, {});
  assert.equal(store.row?.revision, 8);
});

test('reports deleted word ids so clients can prune their local SRS caches', async () => {
  const data = emptySyncData();
  data.srs.words['deleted:ru_to_de:base'] = {
    box: 1, streak: 0, mistakes: 0,
    lastReviewed: '2026-06-01T10:00:00.000Z',
    nextReview: '2026-06-02T10:00:00.000Z',
  };
  const store = createStore({ data: JSON.stringify(data), revision: 8 });

  const result = await syncLearnerProgress(store, 'learner', emptySyncData(), 8, new Set(['active']));

  assert.deepEqual(result.removedWordIds, ['deleted']);
  assert.deepEqual(result.data.srs.words, {});
  assert.equal(result.revision, 9);
});
