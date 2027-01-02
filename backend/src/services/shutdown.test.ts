import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { configureAIRequestRateLimit, enqueueAI, readAIQueue } from './aiQueue';
import { requestShutdown } from './shutdown';

test('shutdown cancels running and rate-limited AI work and rejects new tasks', async () => {
  configureAIRequestRateLimit(1);
  let started!: () => void;
  const running = new Promise<void>((resolve) => { started = resolve; });
  const request = enqueueAI('models', undefined, async (signal) => {
    started();
    await once(signal, 'abort');
    signal.throwIfAborted();
  });
  await running;
  const waiting = enqueueAI('models', undefined, async () => assert.fail('unexpected request'));
  const queued = enqueueAI('test-batch', undefined, async () => assert.fail('unexpected batch'));
  requestShutdown();
  requestShutdown();
  const late = enqueueAI('models', undefined, async () => assert.fail('unexpected request'));
  await Promise.all([request, waiting, queued, late].map((task) => assert.rejects(task, /AI_JOB_INTERRUPTED/)));
  assert.equal(readAIQueue().active, 0);
  assert.equal(readAIQueue().waiting, 0);
});
