import assert from 'node:assert/strict';
import test from 'node:test';
import { createWordIdCache } from './wordIdCache';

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
