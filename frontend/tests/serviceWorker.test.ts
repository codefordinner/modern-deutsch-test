import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type WorkerEvent = { waitUntil: (promise: Promise<unknown>) => void };
type FetchEvent = { request: { method: string; url: string; mode: string }; respondWith: ReturnType<typeof vi.fn> };

function worker() {
  const handlers = new Map<string, (event: WorkerEvent & FetchEvent) => void>();
  const removeCache = vi.fn(async () => true);
  const cacheStorage = {
    keys: vi.fn(async () => ['api-previous', 'api-__BUILD_VERSION__', 'shell-__BUILD_VERSION__', 'assets-__BUILD_VERSION__']),
    delete: removeCache,
  };
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    self: {
      location: { origin: 'https://example.test' },
      clients: { claim: async () => undefined },
      addEventListener: (type: string, handler: (event: WorkerEvent & FetchEvent) => void) => handlers.set(type, handler),
    },
    caches: cacheStorage,
    URL,
    Promise,
  });
  return { handlers, removeCache };
}

describe('service worker authenticated API handling', () => {
  it('lets dictionary and other API requests reach the server without using the cache', () => {
    const { handlers } = worker();
    for (const path of ['/api/words', '/api/categories', '/api/settings/audio-settings']) {
      const event = {
        request: { method: 'GET', url: `https://example.test${path}`, mode: 'cors' },
        respondWith: vi.fn(),
      };
      handlers.get('fetch')?.(event as unknown as WorkerEvent & FetchEvent);
      expect(event.respondWith).not.toHaveBeenCalled();
    }
  });

  it('deletes old API caches, including the cache with the current build version', async () => {
    const { handlers, removeCache } = worker();
    let task: Promise<unknown> | undefined;
    handlers.get('activate')?.({ waitUntil: (promise) => { task = promise; } } as WorkerEvent & FetchEvent);
    await task;
    expect(removeCache).toHaveBeenCalledWith('api-previous');
    expect(removeCache).toHaveBeenCalledWith('api-__BUILD_VERSION__');
    expect(removeCache).not.toHaveBeenCalledWith('shell-__BUILD_VERSION__');
  });
});
