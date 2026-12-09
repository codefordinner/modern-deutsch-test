import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchGeminiModels } from './aiSettings';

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
