/** Dispatched on `window` when an authenticated API request returns 401. */
export const UNAUTHORIZED_EVENT = 'api:unauthorized';

// Uncached requests may still be reading a response when the user logs in again.
let sessionGeneration = 0;
export function advanceApiSession() {
  sessionGeneration++;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** An application-generated message that is safe and intended to show to the user. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

export function getErrorMessage(error: unknown, fallback = 'Что-то пошло не так'): string {
  return error instanceof ApiError || error instanceof UserFacingError ? error.message : fallback;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  responseType?: 'json' | 'blob';
  allowNull?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  keepalive?: boolean;
}

export async function request<T>(path: string, {
  method = 'GET',
  body,
  auth = false,
  responseType = 'json',
  allowNull = false,
  timeoutMs,
  signal,
  keepalive = false,
}: RequestOptions = {}): Promise<T> {
  const generation = sessionGeneration;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const serialized = body === undefined ? undefined : JSON.stringify(body);
  // Browsers reject keepalive bodies over ~64 KiB; fall back to a normal request rather than failing.
  const keepaliveAllowed = keepalive && (serialized?.length ?? 0) <= 60_000;

  let res: Response;
  const controller = timeoutMs ? new AbortController() : undefined;
  const timeoutId = controller && timeoutMs
    ? globalThis.setTimeout(() => controller.abort(), timeoutMs)
    : undefined;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: serialized,
      signal: controller && signal ? AbortSignal.any([controller.signal, signal]) : controller?.signal ?? signal,
      keepalive: keepaliveAllowed,
    });
  } catch {
    if (controller?.signal.aborted) {
      throw new ApiError('Сервер долго не отвечает. Проверьте соединение и повторите попытку.', 408);
    }
    throw new ApiError('Нет соединения с сервером', 0);
  } finally {
    if (timeoutId !== undefined) globalThis.clearTimeout(timeoutId);
  }

  let data: unknown = null;
  try {
    data = !res.ok || responseType === 'json' ? await res.json() : await res.blob();
  } catch {
    // Reverse proxies can return an HTML 502/504 page instead of the JSON
    // error produced by our API. Never expose that page to the application.
    if (!res.ok && (res.status === 502 || res.status === 504)) {
      throw new ApiError('Сервер или прокси временно не отвечает. Попробуйте обновить страницу позже.', res.status);
    }
  }

  if (!res.ok) {
    if (res.status === 401 && auth && !signal?.aborted && generation === sessionGeneration) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const serverMessage = (data as { error?: unknown } | null)?.error;
    throw new ApiError(
      typeof serverMessage === 'string' && serverMessage ? serverMessage : `Ошибка сервера (${res.status})`,
      res.status
    );
  }

  if (data === null && !allowNull) throw new ApiError('Сервер вернул некорректный ответ', res.status);
  return data as T;
}
