import { prisma } from '../db';
import { markAIErrorLogged, wasAIErrorLogged } from './aiErrorState';

export type AIErrorOperation =
  | 'models'
  | 'settings-check'
  | 'picture-description'
  | 'picture-format'
  | 'picture-check'
  | 'word-fill'
  | 'category-redistribution'
  | 'required-case'
  | 'word-check'
  | 'prompt-test';

export class AIServiceError extends Error {
  readonly code: string;
  readonly providerStatus?: number;
  readonly model?: string;
  readonly prompt?: string;
  readonly response?: string;
  logged = false;
  durationMs?: number;
  queueWaitMs?: number;

  constructor(code: string, options: { providerStatus?: number; model?: string; prompt?: string; response?: string; cause?: unknown; queueWaitMs?: number } = {}) {
    super(code);
    this.name = 'AIServiceError';
    this.code = code;
    this.providerStatus = options.providerStatus;
    this.model = options.model;
    this.prompt = options.prompt;
    this.response = options.response;
    this.queueWaitMs = options.queueWaitMs;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export function normalizeAIError(error: unknown, context: { model?: string; prompt?: string } = {}): unknown {
  if (error instanceof AIServiceError) return error;
  if (!(error instanceof Error)) return error;
  const timedOut = error.name === 'TimeoutError'
    || /operation was aborted due to timeout|abort(ed)? due to timeout/i.test(error.message);
  if (timedOut) return new AIServiceError('AI_TIMEOUT', { ...context, cause: error });
  const causeCode = (error as Error & { cause?: { code?: unknown } }).cause?.code;
  const networkCode = typeof causeCode === 'string' && /^(?:ECONNRESET|ETIMEDOUT|ENOTFOUND|UND_ERR_[A-Z0-9_]+)$/.test(causeCode)
    ? causeCode
    : undefined;
  if (error instanceof TypeError && /fetch failed/i.test(error.message) && networkCode) {
    return new AIServiceError('GEMINI_UNAVAILABLE', {
      ...context,
      cause: Object.assign(new Error(networkCode), { cause: error }),
    });
  }
  return error;
}

const redact = (value: string): string => value
  .replace(/(x-goog-api-key|api[_-]?key|key)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 1000);

/** Keep provider exchanges readable, but never persist credentials or inline image bytes. */
const redactTrace = (value: string | undefined): string | null => {
  if (value === undefined) return null;
  return value
    .replace(/(x-goog-api-key|api[_-]?key|key)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[^\s"'}]+/gi, 'data:image/[REDACTED]')
    .slice(0, 50_000);
};

export async function recordAIError(input: {
  operation: string;
  profileId?: string;
  error: unknown;
  durationMs?: number;
  queueWaitMs?: number;
}): Promise<void> {
  if (wasAIErrorLogged(input.error) || (input.error instanceof AIServiceError && input.error.logged)) return;
  const details = input.error as { prompt?: string; response?: string; queueWaitMs?: number } | null;
  const logged = await recordAIRequest({ ...input, prompt: details?.prompt, response: details?.response, success: false });
  if (logged && input.error && typeof input.error === 'object') {
    markAIErrorLogged(input.error);
    if (input.error instanceof AIServiceError) input.error.logged = true;
  }
}

/** Records every provider call, including successful calls. */
export async function recordAIRequest(input: {
  operation: string;
  profileId?: string;
  model?: string;
  responseStatus?: number;
  durationMs?: number;
  queueWaitMs?: number;
  error?: unknown;
  prompt?: string;
  response?: string;
  success: boolean;
}): Promise<boolean> {
  try {
    const error = input.error;
    const aiError = error instanceof AIServiceError ? error : null;
    const message = aiError
      ? `${aiError.code}${(aiError.cause as { message?: string } | undefined)?.message ? `: ${(aiError.cause as { message: string }).message}` : ''}`
      : error instanceof Error ? error.message : String(error);
    let model = input.model ?? aiError?.model ?? (error as { model?: string } | null)?.model ?? null;
    if (!model && input.profileId) {
      const settings = await prisma.setting.findUnique({ where: { key: 'aiSettings' }, select: { value: true } }).catch(() => null);
      try {
        const profiles = settings ? (JSON.parse(settings.value) as { profiles?: Record<string, { model?: unknown }> }).profiles : undefined;
        const candidate = profiles?.[input.profileId]?.model;
        if (typeof candidate === 'string' && candidate) model = candidate;
      } catch { /* Keep the error log usable even if settings are malformed. */ }
    }
    await prisma.aiErrorLog.create({
      data: {
         operation: input.operation,
        profileId: input.profileId ?? null,
        model,
          errorCode: input.success ? 'AI_OK' : aiError?.code ?? (message || 'UNKNOWN_ERROR'),
          providerStatus: input.responseStatus ?? aiError?.providerStatus ?? null,
          message: redact(input.success ? 'Запрос выполнен' : message || 'Unknown error'),
      prompt: redactTrace(input.prompt ?? aiError?.prompt ?? (error as { prompt?: string } | null)?.prompt),
          response: redactTrace(input.response ?? aiError?.response ?? (error as { response?: string } | null)?.response),
          durationMs: input.durationMs === undefined ? (aiError?.durationMs ?? (error as { durationMs?: number } | null)?.durationMs ?? null) : Math.max(0, Math.round(input.durationMs)),
          queueWaitMs: input.queueWaitMs === undefined ? (aiError?.queueWaitMs ?? (error as { queueWaitMs?: number } | null)?.queueWaitMs ?? null) : Math.max(0, Math.round(input.queueWaitMs)),
      },
    });
    return true;
  } catch (loggingError) {
    // Never hide the original AI failure. This is especially important for
    // background jobs, where there is no request catch block left to report it.
    console.error('[ai] could not write AI error log:', loggingError);
    return false;
  }
}

export async function readAIErrorLogs(limit = 200) {
  return prisma.aiErrorLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(500, Math.round(limit))),
    select: {
      id: true,
      operation: true,
      profileId: true,
      model: true,
      errorCode: true,
      providerStatus: true,
      message: true,
      durationMs: true,
      queueWaitMs: true,
      createdAt: true,
    },
  });
}

export async function readAIErrorLog(id: string) {
  return prisma.aiErrorLog.findUnique({
    where: { id },
    select: {
      id: true, operation: true, profileId: true, model: true, errorCode: true,
      providerStatus: true, message: true, prompt: true, response: true,
      durationMs: true, queueWaitMs: true, createdAt: true,
    },
  });
}

/** Counts are calculated over the whole table, not only the visible page. */
export async function countAIErrorLogs() {
  const [completed, errors] = await Promise.all([
    prisma.aiErrorLog.count({ where: { errorCode: 'AI_OK' } }),
    prisma.aiErrorLog.count({ where: { errorCode: { not: 'AI_OK' } } }),
  ]);
  return { completed, errors };
}

export async function clearAIErrorLogs(): Promise<void> {
  await prisma.aiErrorLog.deleteMany();
}
