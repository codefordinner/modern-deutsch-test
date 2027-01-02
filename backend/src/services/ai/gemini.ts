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
  queueWaitMs?: number;
}

const geminiTiming = new WeakMap<Response, {
  durationMs: number;
  queueWaitMs: number;
  model?: string;
  prompt?: string;
  logContent?: boolean;
}>();
export function getGeminiTiming(response: Response): {
  durationMs: number;
  queueWaitMs: number;
  model?: string;
  prompt?: string;
  logContent?: boolean;
} {
  return geminiTiming.get(response) ?? { durationMs: 0, queueWaitMs: 0 };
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
  maxOutputTokens?: number;
  thinkingBudget?: number;
  /** Avoid persisting learner-provided content in diagnostic logs. */
  logContent?: boolean;
}): Promise<Response> {
  const { profile, apiKey, parts, schema, json, timeout, operation, profileId, prompt } = input;
  const diagnosticPrompt = input.logContent === false ? undefined : prompt;
  let response: Response;
  const queuedAt = Date.now();
  try {
    response = await enqueueAI(
      operation,
      profileId,
      async (signal) => {
        const requestStartedAt = Date.now();
        try {
          const result = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(profile.model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts }],
              ...(schema || json || input.maxOutputTokens || input.thinkingBudget
                ? {
                    generationConfig: {
                      ...(schema || json ? { responseMimeType: 'application/json' } : {}),
                      ...(schema ? { responseSchema: schema } : {}),
                      ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
                      ...(input.thinkingBudget ? { thinkingConfig: { thinkingBudget: input.thinkingBudget } } : {}),
                    },
                  }
                : {}),
            }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
          },
          );
          geminiTiming.set(result, {
            durationMs: Date.now() - requestStartedAt,
            queueWaitMs: requestStartedAt - queuedAt,
            model: profile.model,
            prompt: diagnosticPrompt,
            logContent: input.logContent,
          });
          return result;
        } catch (error) {
          const normalized = normalizeAIError(error, { model: profile.model, prompt: diagnosticPrompt });
          if (normalized && typeof normalized === 'object') {
            (normalized as { durationMs?: number }).durationMs = Date.now() - requestStartedAt;
            (normalized as { queueWaitMs?: number }).queueWaitMs ??= requestStartedAt - queuedAt;
          }
          throw normalized;
        }
      },
      profile.model,
      { prompt: diagnosticPrompt, logContent: input.logContent },
    );
  } catch (error) {
    throw normalizeAIError(error, { model: profile.model, prompt: diagnosticPrompt });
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
        ...(input.logContent === false ? {} : {
          prompt,
          response: await response.clone().text().catch(() => undefined),
        }),
      },
    );
  }
  return response;
}

export async function readGeminiText(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '');
  const timing = getGeminiTiming(response);
  const invalid = (code: string, cause?: unknown) => {
    const error = new AIServiceError(code, {
      model: timing.model,
      prompt: timing.prompt,
      ...(timing.logContent === false ? {} : { response: raw }),
      queueWaitMs: timing.queueWaitMs,
      cause,
    });
    error.durationMs = timing.durationMs;
    return error;
  };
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
    throw invalid('INVALID_AI_RESPONSE', cause);
  }
  if (!body || typeof body !== 'object') {
    throw invalid('INVALID_AI_RESPONSE');
  }
  const candidate = Array.isArray(body.candidates) ? body.candidates[0] : undefined;
  if (
    body.promptFeedback?.blockReason ||
    candidate?.finishReason === 'SAFETY' ||
    candidate?.finishReason === 'RECITATION'
  ) {
    throw invalid('AI_RESPONSE_BLOCKED');
  }
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw invalid('AI_RESPONSE_TRUNCATED');
  }
  const text = candidate?.content?.parts?.find((part) => typeof part.text === 'string')?.text;
  if (typeof text !== 'string') throw invalid('INVALID_AI_RESPONSE');
  return text;
}
