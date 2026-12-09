import { describe, expect, it, vi } from 'vitest';
import { clearDictionaryCache } from './dictionaryCache';

describe('clearDictionaryCache', () => {
  it('removes only API caches', async () => {
    const deleteCache = vi.fn(async () => true);
    const cacheStorage = {
      keys: vi.fn(async () => ['api-v1', 'shell-v1', 'assets-v1', 'api-v2']),
      delete: deleteCache,
    };

    await clearDictionaryCache(cacheStorage);

    expect(deleteCache).toHaveBeenCalledTimes(2);
    expect(deleteCache).toHaveBeenCalledWith('api-v1');
    expect(deleteCache).toHaveBeenCalledWith('api-v2');
  });

  it('does not throw when cache cleanup fails', async () => {
    const cacheStorage = {
      keys: vi.fn(async () => ['api-v1', 'api-v2']),
      delete: vi.fn(async (name: string) => {
        if (name === 'api-v1') throw new Error('Storage unavailable');
        return true;
      }),
    };

    await expect(clearDictionaryCache(cacheStorage)).resolves.toBeUndefined();
    expect(cacheStorage.delete).toHaveBeenCalledTimes(2);
  });
});
