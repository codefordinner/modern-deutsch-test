import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../../config';
import { AI_SETTINGS_KEY, writeAISettings } from '../aiSettings';
import { prisma } from '../../db';
import { detectRequiredCases } from './words';

test('detectRequiredCases accepts a mocked Gemini response', async (t) => {
  t.mock.property(config, 'aiSettingsEncryptionKey', 'cd'.repeat(32));
  const originalFetch = globalThis.fetch;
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
  }
});
