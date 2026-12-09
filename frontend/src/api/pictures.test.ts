import { afterEach, describe, expect, it, vi } from 'vitest';
import { generatePictureDescription } from './pictures';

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
});
