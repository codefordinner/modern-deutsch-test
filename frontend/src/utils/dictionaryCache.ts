interface CacheStorageLike {
  keys: () => Promise<string[]>;
  delete: (cacheName: string) => Promise<boolean>;
}

const API_CACHE_PREFIX = 'api-';

export async function clearDictionaryCache(
  cacheStorage: CacheStorageLike | undefined = typeof caches === 'undefined' ? undefined : caches,
): Promise<void> {
  if (!cacheStorage) return;

  try {
    const cacheNames = await cacheStorage.keys();
    await Promise.allSettled(
      cacheNames
        .filter((name) => name.startsWith(API_CACHE_PREFIX))
        .map((name) => cacheStorage.delete(name)),
    );
  } catch {
    // Logout must still complete if CacheStorage is unavailable.
  }
}
