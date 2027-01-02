import { afterEach, describe, expect, it, vi } from 'vitest';
import { advanceApiSession, ApiError, getErrorMessage, request, UserFacingError } from './request';

describe('request gateway errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows only explicitly user-facing application errors', () => {
    expect(getErrorMessage(new UserFacingError('Проверка ещё выполняется'))).toBe('Проверка ещё выполняется');
    expect(getErrorMessage(new Error('internal detail'), 'Общая ошибка')).toBe('Общая ошибка');
  });

  it('does not expire a new session when an aborted request finishes reading a 401', async () => {
    const controller = new AbortController();
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', async () => ({
      ok: false,
      status: 401,
      json: async () => {
        controller.abort();
        return { error: 'Сеанс завершён.' };
      },
    }));

    await expect(request('/pictures/history/completed-ids', { auth: true, signal: controller.signal }))
      .rejects.toBeDefined();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('still expires the session on an active authenticated 401', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 401 }));
    await expect(request('/words', { auth: true })).rejects.toMatchObject({ status: 401 });
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'api:unauthorized' }));
  });

  it('ignores a late 401 from a previous session even without an abort signal', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 401 }));
    const oldRequest = request('/analytics/progress', { auth: true });
    advanceApiSession();
    await expect(oldRequest).rejects.toMatchObject({ status: 401 });
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it.each([502, 504])('uses a general server message for HTTP %i responses', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>gateway error</html>', {
      status,
      headers: { 'Content-Type': 'text/html' },
    })));

    await expect(request('/words')).rejects.toMatchObject({
      name: 'ApiError',
      status,
      message: 'Сервер или прокси временно не отвечает. Попробуйте обновить страницу позже.',
    } satisfies Partial<ApiError>);
  });

  it('accepts a JSON null response when explicitly allowed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('null', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(request('/pictures/ai-jobs/latest', { allowNull: true })).resolves.toBeNull();
    await expect(request('/pictures/ai-jobs/latest')).rejects.toMatchObject({
      message: 'Сервер вернул некорректный ответ',
    });
  });

  it('drops keepalive when the body exceeds the browser limit', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response('{"ok":true}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));
    vi.stubGlobal('fetch', fetchMock);

    await request('/learner-auth/progress/srs', { method: 'POST', body: { data: 'x'.repeat(70_000) }, keepalive: true });
    expect((fetchMock.mock.calls[0][1] as RequestInit).keepalive).toBe(false);

    await request('/learner-auth/progress/srs', { method: 'POST', body: { data: 'small' }, keepalive: true });
    expect((fetchMock.mock.calls[1][1] as RequestInit).keepalive).toBe(true);
  });

  it('stops waiting when a request exceeds its configured timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })));

    const pendingRequest = request('/learner-auth/telegram/challenge', { timeoutMs: 15_000 });
    const assertion = expect(pendingRequest).rejects.toMatchObject({
      name: 'ApiError',
      status: 408,
      message: 'Сервер долго не отвечает. Проверьте соединение и повторите попытку.',
    } satisfies Partial<ApiError>);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });
});
