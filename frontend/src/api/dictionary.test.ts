import { afterEach, expect, it, vi } from 'vitest';
import { getAllWords } from './dictionary';

afterEach(() => vi.unstubAllGlobals());

it('passes cancellation to the dictionary request and stops before the next page', async () => {
  const controller = new AbortController();
  const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
    expect(options.signal).toBe(controller.signal);
    controller.abort();
    return Response.json({ words: [{ id: 'one' }], total: 2 });
  });
  vi.stubGlobal('fetch', fetchMock);
  await expect(getAllWords({}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
