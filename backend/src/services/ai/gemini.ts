import { AIServiceError, normalizeAIError, recordAIRequest } from '../aiErrorLog';
import { enqueueAI } from '../aiQueue';

export interface GeminiProfile {
  model: string;
  prompt: string;
}

export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface GeminiSuccessTrace {
  operation: string;
  profileId: string;
  model: string;
  prompt: string;
  responseText: string;
  responseStatus: number;
  durationMs: number;
}

export async function recordGeminiSuccess(trace: GeminiSuccessTrace): Promise<void> {
  await recordAIRequest({ ...trace, response: trace.responseText, success: true });
}

export async function callGemini(input: {
  profile: GeminiProfile;
  apiKey: string;
  parts: GeminiPart[];
  schema?: Record<string, unknown>;
  json?: boolean;
  timeout: number;
  operation: string;
  profileId: string;
  prompt: string;
}): Promise<Response> {
  const { profile, apiKey, parts, schema, json, timeout, operation, profileId, prompt } = input;
  let response: Response;
  try {
    response = await enqueueAI(
      operation,
      profileId,
      () =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(profile.model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts }],
              ...(schema || json
                ? {
                    generationConfig: {
                      responseMimeType: 'application/json',
                      ...(schema ? { responseSchema: schema } : {}),
                    },
                  }
                : {}),
            }),
            signal: AbortSignal.timeout(timeout),
          },
        ),
      profile.model,
      { prompt },
    );
  } catch (error) {
    throw normalizeAIError(error, { model: profile.model, prompt });
  }

  if (!response.ok) {
    const code =
      response.status === 401 || response.status === 403
        ? 'INVALID_API_KEY'
        : response.status === 429
          ? 'AI_RATE_LIMITED'
          : response.status === 408 || response.status === 504
            ? 'AI_TIMEOUT'
            : response.status >= 500
              ? 'GEMINI_UNAVAILABLE'
              : 'GEMINI_REQUEST_FAILED';
    throw new AIServiceError(
      code,
      {
        providerStatus: response.status,
        model: profile.model,
        prompt,
        response: await response
          .clone()
          .text()
          .catch(() => undefined),
      },
    );
  }
  return response;
}

export async function readGeminiText(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '');
  let body: {
    promptFeedback?: { blockReason?: unknown };
    candidates?: Array<{
      content?: { parts?: Array<{ text?: unknown }> };
      finishReason?: unknown;
    }>;
  } | null;
  try {
    body = JSON.parse(raw) as typeof body;
  } catch (cause) {
    throw new AIServiceError('INVALID_AI_RESPONSE', { response: raw, cause });
  }
  if (!body || typeof body !== 'object') {
    throw new AIServiceError('INVALID_AI_RESPONSE', { response: raw });
  }
  const candidate = Array.isArray(body.candidates) ? body.candidates[0] : undefined;
  if (
    body.promptFeedback?.blockReason ||
    candidate?.finishReason === 'SAFETY' ||
    candidate?.finishReason === 'RECITATION'
  ) {
    throw new AIServiceError('AI_RESPONSE_BLOCKED', { response: raw });
  }
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new AIServiceError('AI_RESPONSE_TRUNCATED', { response: raw });
  }
  const text = candidate?.content?.parts?.find((part) => typeof part.text === 'string')?.text;
  if (typeof text !== 'string') throw new AIServiceError('INVALID_AI_RESPONSE', { response: raw });
  return text;
}
