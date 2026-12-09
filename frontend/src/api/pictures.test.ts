import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  generatePictureDescription,
  getPictureHistory,
  getPictureHistoryDetail,
  markPictureHistoryViewed,
  testPicturePrompt,
  waitForPictureAIJob,
} from './pictures';

describe('generatePictureDescription', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('polls the background job and returns its updated picture', async () => {
    vi.useFakeTimers();
    const picture = { id: 'picture-1', title: 'Ein Park', description: 'Парк', imageUrl: '/image', isActive: true, createdAt: '' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"jobId":"job-1"}', { status: 202 }))
      .mockResolvedValueOnce(new Response('{"id":"job-1","status":"running"}', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'job-1', status: 'completed', result: picture }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = generatePictureDescription('picture-1');
    const assertion = expect(result).resolves.toEqual(picture);
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.advanceTimersByTimeAsync(1_500);

    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/pictures/picture-1/ai-description');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/pictures/admin/ai-jobs/job-1');
  });

  it('shows the background job error instead of a proxy timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('{"jobId":"job-1"}', { status: 202 }))
      .mockResolvedValueOnce(new Response('{"id":"job-1","status":"failed","error":"AI_TIMEOUT"}', { status: 200 })));

    const result = generatePictureDescription('picture-1');
    const assertion = expect(result).rejects.toMatchObject({
      message: 'ИИ не ответил вовремя. Попробуйте ещё раз.',
      status: 502,
    });
    await vi.advanceTimersByTimeAsync(1_500);

    await assertion;
  });

  it('polls the prompt test job and returns its result', async () => {
    vi.useFakeTimers();
    const result = { report: 'Проверка завершена' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"jobId":"prompt-job"}', { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: 'prompt-job',
        status: 'completed',
        result: { type: 'prompt-test', value: result },
      }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const promise = testPicturePrompt('picture-1', 'Der Mann geht.');
    const assertion = expect(promise).resolves.toEqual(result);
    await vi.advanceTimersByTimeAsync(1_500);

    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/pictures/prompt-test');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/pictures/admin/ai-jobs/prompt-job');
  });

  it('uses the authenticated history API endpoints', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"items":[],"unreadCount":0,"nextCursor":null}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"id":"history-1"}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"success":true,"unreadCount":0}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await getPictureHistory('next page', true);
    await getPictureHistoryDetail('history/1');
    await markPictureHistoryViewed('history/1');

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ['/api/pictures/history?limit=20&cursor=next%20page&unread=true', 'GET'],
      ['/api/pictures/history/history%2F1', 'GET'],
      ['/api/pictures/history/history%2F1/viewed', 'POST'],
    ]);
  });

  it('reports background job states while polling with increasing delays', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{"id":"job-1","status":"queued"}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"id":"job-1","status":"running"}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"id":"job-1","status":"completed"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onStatus = vi.fn();

    const result = waitForPictureAIJob('job-1', { onStatus });
    const assertion = expect(result).resolves.toMatchObject({ status: 'completed' });
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.advanceTimersByTimeAsync(3_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;

    expect(onStatus.mock.calls).toEqual([['queued'], ['running'], ['completed']]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('can stop polling during a backoff wait', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn());
    const controller = new AbortController();
    const result = waitForPictureAIJob('job-1', { signal: controller.signal });
    const assertion = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();

    await assertion;
    expect(fetch).not.toHaveBeenCalled();
  });
});
