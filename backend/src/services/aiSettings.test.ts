import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../db';
import { AI_SETTINGS_KEY, fetchGeminiModels, readAISettings, readStored, writeAISettings } from './aiSettings';
import { isEncryptedAISettingsApiKey } from './aiSettingsCrypto';

test('fetchGeminiModels reads every Gemini catalog page', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: URL[] = [];
  globalThis.fetch = (async (input) => {
    const url = new URL(input.toString());
    requestedUrls.push(url);
    const pageToken = url.searchParams.get('pageToken');
    const body = pageToken
      ? {
          models: [{ name: 'models/gemini-second', displayName: 'Second', supportedGenerationMethods: ['generateContent'] }],
        }
      : {
          models: [{ name: 'models/gemini-first', displayName: 'First', supportedGenerationMethods: ['generateContent'] }],
          nextPageToken: 'next-page',
        };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;

  try {
    const models = await fetchGeminiModels('test-api-key');

    assert.deepEqual(models.map((model) => model.name), ['gemini-first', 'gemini-second']);
    assert.equal(requestedUrls.length, 2);
    assert.equal(requestedUrls[0].searchParams.get('pageSize'), '1000');
    assert.equal(requestedUrls[0].searchParams.has('pageToken'), false);
    assert.equal(requestedUrls[1].searchParams.get('pageSize'), '1000');
    assert.equal(requestedUrls[1].searchParams.get('pageToken'), 'next-page');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI settings migrate legacy plaintext keys and persist new keys encrypted', async () => {
  const previousKey = process.env.AI_SETTINGS_ENCRYPTION_KEY;
  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
  await prisma.setting.deleteMany({ where: { key: AI_SETTINGS_KEY } });
  try {
    const legacyApiKey = 'legacy-gemini-secret-key';
    await prisma.setting.create({
      data: {
        key: AI_SETTINGS_KEY,
        value: JSON.stringify({ provider: 'gemini', apiKey: legacyApiKey, requestsPerMinute: 10, profiles: {} }),
      },
    });

    assert.equal((await readStored())?.apiKey, legacyApiKey);
    let row = await prisma.setting.findUniqueOrThrow({ where: { key: AI_SETTINGS_KEY } });
    const migratedApiKey = (JSON.parse(row.value) as { apiKey: string }).apiKey;
    assert.ok(isEncryptedAISettingsApiKey(migratedApiKey));
    assert.equal(migratedApiKey.includes(legacyApiKey), false);

    const nextApiKey = 'new-gemini-secret-key';
    const saved = await writeAISettings({
      apiKey: nextApiKey,
      profiles: { wordFill: { prompt: 'Свой текст' } },
      requestsPerMinute: 10,
    });
    assert.equal(saved.profiles.wordFill.prompt, 'Свой текст');
    assert.notEqual(saved.profiles.wordFill.prompt, saved.defaultPrompts.wordFill);
    const loaded = await readAISettings();
    assert.equal(loaded.defaultPrompts.wordFill, saved.defaultPrompts.wordFill);
    assert.equal((await readStored())?.apiKey, nextApiKey);
    row = await prisma.setting.findUniqueOrThrow({ where: { key: AI_SETTINGS_KEY } });
    assert.ok(isEncryptedAISettingsApiKey((JSON.parse(row.value) as { apiKey: string }).apiKey));

    delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
    await assert.rejects(readStored(), /AI_SETTINGS_ENCRYPTION_KEY_REQUIRED/);
  } finally {
    await prisma.setting.deleteMany({ where: { key: AI_SETTINGS_KEY } });
    if (previousKey === undefined) delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
    else process.env.AI_SETTINGS_ENCRYPTION_KEY = previousKey;
  }
});
