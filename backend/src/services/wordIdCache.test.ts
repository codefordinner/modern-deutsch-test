import assert from 'node:assert/strict';
import test from 'node:test';
import { createWordIdCache } from './wordIdCache';
import { setTimeout as delay } from 'node:timers/promises';

test('caches word IDs and reloads them after invalidation', async () => {
  let calls = 0;
  let ids = ['one'];
  const cache = createWordIdCache(async () => {
    calls += 1;
    return ids;
  });

  assert.deepEqual([...await cache.get()], ['one']);
  assert.deepEqual([...await cache.get()], ['one']);
  assert.equal(calls, 1);
  ids = ['two'];
  cache.invalidate();
  assert.deepEqual([...await cache.get()], ['two']);
  assert.equal(calls, 2);
});

test('an in-flight load cannot overwrite IDs after invalidation', async () => {
  let releaseFirst!: (ids: string[]) => void;
  let calls = 0;
  const cache = createWordIdCache(() => {
    calls += 1;
    if (calls === 1) return new Promise((resolve) => { releaseFirst = resolve; });
    return Promise.resolve(['fresh']);
  });

  const staleRequest = cache.get();
  await Promise.resolve();
  cache.invalidate();
  assert.deepEqual([...await cache.get()], ['fresh']);
  releaseFirst(['stale']);
  assert.deepEqual([...await staleRequest], ['fresh']);
  assert.deepEqual([...await cache.get()], ['fresh']);
  assert.equal(calls, 2);
});

test('detached callers share one retry when the cache is invalidated during a load', async () => {
  let calls = 0;
  const { get: getWordIds, invalidate } = createWordIdCache(async () => {
    calls += 1;
    return calls === 1 ? ['kept', 'deleted'] : ['kept'];
  });

  const first = getWordIds();
  const second = getWordIds();
  invalidate();

  for (const ids of await Promise.all([first, second])) {
    assert.deepEqual([...ids], ['kept']);
  }
  assert.deepEqual([...await getWordIds()], ['kept']);
  assert.equal(calls, 2);
});

test('reloads IDs after the cache TTL expires', async () => {
  let calls = 0;
  const cache = createWordIdCache(async () => [`load-${++calls}`], 5);

  assert.deepEqual([...await cache.get()], ['load-1']);
  await delay(10);
  assert.deepEqual([...await cache.get()], ['load-2']);
  assert.equal(calls, 2);
});
