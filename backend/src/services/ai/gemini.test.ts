import assert from 'node:assert/strict';
import test from 'node:test';
import { AIServiceError, normalizeAIError } from '../aiErrorLog';
import { callGemini, readGeminiText } from './gemini';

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

test('picture-check diagnostics omit learner content on provider and response errors', async (t) => {
  const learnerAnswer = 'private learner answer';
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(learnerAnswer, { status: 429 }),
  );
  const input = {
    profile: { model: 'gemini-test', prompt: learnerAnswer },
    apiKey: 'test-key',
    parts: [{ text: learnerAnswer }],
    timeout: 1_000,
    operation: 'picture-check',
    profileId: 'pictureAnswerCheck',
    prompt: learnerAnswer,
    logContent: false,
  };
  await assert.rejects(
    callGemini(input),
    (error: unknown) => error instanceof AIServiceError
      && error.prompt === undefined
      && error.response === undefined,
  );

  fetchMock.mock.mockImplementation(async () => new Response(learnerAnswer));
  const response = await callGemini(input);
  await assert.rejects(
    readGeminiText(response),
    (error: unknown) => error instanceof AIServiceError
      && error.prompt === undefined
      && error.response === undefined,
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
