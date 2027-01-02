import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryStore, sameJson } from './queryStore';

const key = 'mastery:completed-pictures';
type FetchIds = (signal: AbortSignal) => Promise<string[]>;

// Model a response that ignores cancellation and settles after the next microtask.
const lateResponse = () => new Promise<string[]>((resolve) => setTimeout(() => resolve(['late']), 0));

describe('sameJson', () => {
  it('compares nested fields regardless of object key order, preserving array order and shape', () => {
    const page = { words: [{ id: '1', categories: ['a', 'b'] }], total: 1 };
    expect(sameJson(page, { total: 1, words: [{ categories: ['a', 'b'], id: '1' }] })).toBe(true);
    expect(sameJson(page, { ...page, words: [{ id: '1', categories: ['b', 'a'] }] })).toBe(false);
    expect(sameJson(page, { ...page, words: [] })).toBe(false);
    expect(sameJson({ a: null }, { b: null })).toBe(false);
    expect(sameJson({}, [])).toBe(false);
    expect(sameJson(null, {})).toBe(false);
  });
});

describe('session query store', () => {
  afterEach(() => vi.useRealTimers());

  it('discards personal data and a late response when the session ends', async () => {
    const first = new QueryStore();
    const fetcher = vi.fn<FetchIds>(lateResponse).mockResolvedValueOnce(['first']);
    first.subscribe(key, fetcher, vi.fn());
    await first.refetch(key);
    expect(first.read(key).data).toEqual(['first']);
    const oldRequest = first.refetch(key);
    first.dispose();
    expect(fetcher.mock.calls[1][0].aborted).toBe(true);
    expect(first.read(key).data).toBeUndefined();

    const second = new QueryStore();
    expect(second.read(key).data).toBeUndefined();
    second.subscribe(key, async () => ['second'], vi.fn());
    await second.refetch(key);
    await oldRequest;
    await first.refetch(key);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(second.read(key).data).toEqual(['second']);
    expect(first.read(key).data).toBeUndefined();
    second.dispose();
  });

  it('shares requests and only aborts after the last subscriber leaves', async () => {
    const cache = new QueryStore();
    const fetcher = vi.fn<FetchIds>(lateResponse);
    const leave = cache.subscribe(key, fetcher, vi.fn());
    const request = cache.refetch(key);
    const leaveAgain = cache.subscribe(key, fetcher, vi.fn());
    expect(cache.refetch(key)).toBe(request);
    expect(fetcher).toHaveBeenCalledTimes(1);
    leave();
    await Promise.resolve();
    expect(fetcher.mock.calls[0][0].aborted).toBe(false);
    leaveAgain();
    await Promise.resolve();
    expect(fetcher.mock.calls[0][0].aborted).toBe(true);
    await request;
    expect(cache.read(key).data).toBeUndefined();
    cache.dispose();
  });

  it('supersedes stale requests on invalidation and preserves equal data by reference', async () => {
    const cache = new QueryStore();
    const fetcher = vi.fn<FetchIds>()
      .mockImplementationOnce(async () => { await lateResponse(); throw new Error('late'); })
      .mockResolvedValueOnce(['updated'])
      .mockResolvedValueOnce(['updated']);
    cache.subscribe(key, fetcher, vi.fn());
    const request = cache.refetch(key);
    cache.invalidate('mastery:');
    expect(fetcher.mock.calls[0][0].aborted).toBe(true);
    await cache.refetch(key);
    const updated = cache.read(key).data;
    await request;
    expect(cache.read(key).error).toBeUndefined();
    await cache.refetch(key);
    expect(updated).toEqual(['updated']);
    expect(cache.read(key).data).toBe(updated);
    expect(cache.read(key).error).toBeUndefined();
    cache.dispose();
  });

  it('retains the previous result while revalidating and retries a failed refresh', async () => {
    const cache = new QueryStore();
    const fetcher = vi.fn<FetchIds>().mockResolvedValueOnce(['first'])
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(['updated']);
    const leave = cache.subscribe(key, fetcher, vi.fn());
    await cache.refetch(key);
    leave();
    cache.invalidate('mastery:');
    expect(fetcher).toHaveBeenCalledTimes(1);
    cache.subscribe(key, fetcher, vi.fn());
    expect(cache.read(key)).toMatchObject({ data: ['first'], isFetching: true });
    await cache.refetch(key);
    expect(cache.read(key).error).toBeInstanceOf(Error);
    await cache.refetch(key);
    expect(cache.read(key)).toEqual({ data: ['updated'], isFetching: false, error: undefined });
    cache.dispose();
  });

  it('evicts inactive entries but keeps data while it is in use', async () => {
    vi.useFakeTimers();
    const cache = new QueryStore();
    const fetcher = vi.fn(async () => ['cached']);
    const leave = cache.subscribe(key, fetcher, vi.fn());
    await cache.refetch(key);
    leave();
    await vi.advanceTimersByTimeAsync(1_000);
    const leaveAgain = cache.subscribe(key, fetcher, vi.fn());
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(cache.read(key).data).toEqual(['cached']);
    leaveAgain();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(cache.read(key).data).toBeUndefined();
  });
});
