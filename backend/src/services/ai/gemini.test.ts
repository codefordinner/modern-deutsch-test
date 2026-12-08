import assert from 'node:assert/strict';
import test from 'node:test';
import { AIServiceError, normalizeAIError } from '../aiErrorLog';
import { readGeminiText } from './gemini';

test('reads text from a valid Gemini candidate', async () => {
  const response = new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: 'Antwort' }] }, finishReason: 'STOP' }],
  }));
  assert.equal(await readGeminiText(response), 'Antwort');
});

test('normalizes malformed and blocked Gemini responses', async () => {
  await assert.rejects(
    readGeminiText(new Response('{broken')),
    (error: unknown) => error instanceof AIServiceError && error.code === 'INVALID_AI_RESPONSE',
  );
  await assert.rejects(
    readGeminiText(new Response(JSON.stringify({
      candidates: [{ finishReason: 'SAFETY' }],
    }))),
    (error: unknown) => error instanceof AIServiceError && error.code === 'AI_RESPONSE_BLOCKED',
  );
  await assert.rejects(
    readGeminiText(new Response(JSON.stringify({
      promptFeedback: { blockReason: 'SAFETY' },
    }))),
    (error: unknown) => error instanceof AIServiceError && error.code === 'AI_RESPONSE_BLOCKED',
  );
  await assert.rejects(
    readGeminiText(new Response(JSON.stringify({
      candidates: [{ finishReason: 'MAX_TOKENS' }],
    }))),
    (error: unknown) => error instanceof AIServiceError && error.code === 'AI_RESPONSE_TRUNCATED',
  );
});

test('normalizes fetch/network failures separately from timeouts', () => {
  const unavailable = normalizeAIError(Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNRESET'), { code: 'ECONNRESET' }),
  }));
  assert.ok(unavailable instanceof AIServiceError);
  assert.equal(unavailable.code, 'GEMINI_UNAVAILABLE');

  // An unrelated TypeError with the same message is too ambiguous to classify.
  assert.ok(!(normalizeAIError(new TypeError('fetch failed')) instanceof AIServiceError));
});
