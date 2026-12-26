import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_SETTINGS_KEY, writeAISettings } from '../aiSettings';
import { prisma } from '../../db';
import { detectRequiredCases } from './words';

test('detectRequiredCases accepts a mocked Gemini response', async () => {
  const previousEncryptionKey = process.env.AI_SETTINGS_ENCRYPTION_KEY;
  const originalFetch = globalThis.fetch;
  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'cd'.repeat(32);
  try {
    await prisma.setting.deleteMany({ where: { key: AI_SETTINGS_KEY } });
    await writeAISettings({
      apiKey: 'test-gemini-api-key',
      requestsPerMinute: 60,
      profiles: { requiredCase: { model: 'gemini-test', prompt: 'classify', batchSize: 10 } },
    });
    globalThis.fetch = (async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '[{"id":"w1","requiredCase":"akkusativ"}]' }] } }],
    }), { status: 200 })) as typeof fetch;

    assert.deepEqual(await detectRequiredCases([{ id: 'w1', de: 'sehen', ru: 'видеть' }]), [
      { id: 'w1', requiredCase: 'akkusativ' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    await prisma.setting.deleteMany({ where: { key: AI_SETTINGS_KEY } });
    if (previousEncryptionKey === undefined) delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
    else process.env.AI_SETTINGS_ENCRYPTION_KEY = previousEncryptionKey;
  }
});
