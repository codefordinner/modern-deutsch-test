import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createApp } from '../app';

test('only liveness is available before startup completes and while draining', async (t) => {
  let ready = false;
  const server = createServer(createApp(0, () => ready));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server[Symbol.asyncDispose]());
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (path: string) => fetch(`http://127.0.0.1:${address.port}/api/${path}`);

  assert.equal((await get('health')).status, 200);
  assert.equal((await get('learner-auth/config')).status, 503);
  const pending = await get('ready');
  assert.equal(pending.status, 503);
  assert.equal(pending.headers.get('cache-control'), 'no-store');
  ready = true;
  assert.equal((await get('ready')).status, 200);
  assert.equal((await get('learner-auth/config')).status, 200);
  ready = false;
  assert.equal((await get('ready')).status, 503);
  assert.equal((await get('words')).status, 503);
});
