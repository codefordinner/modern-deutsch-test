import { prisma } from '../db';

export function createWordIdCache(load: () => Promise<Iterable<string>>, ttlMs = 60_000) {
  let cachedIds: Set<string> | undefined;
  let cachedAt = 0;
  let generation = 0;
  let pending: { generation: number; promise: Promise<Set<string>> } | undefined;

  return {
    async get(): Promise<ReadonlySet<string>> {
      if (cachedIds && Date.now() - cachedAt < ttlMs) return cachedIds;
      const currentGeneration = generation;
      if (pending?.generation !== currentGeneration) {
        const request = load()
        .then((ids) => {
          const result = new Set(ids);
          if (generation === currentGeneration) {
            cachedIds = result;
            cachedAt = Date.now();
          }
          return result;
        })
        .finally(() => {
          if (pending?.generation === currentGeneration) pending = undefined;
        });
        pending = { generation: currentGeneration, promise: request };
      }
      const result = await pending.promise;
      return generation === currentGeneration ? result : this.get();
    },
    invalidate(): void {
      generation += 1;
      cachedIds = undefined;
      cachedAt = 0;
      pending = undefined;
    },
  };
}

const wordIdCache = createWordIdCache(async () => (await prisma.word.findMany({ select: { id: true } })).map(({ id }) => id));
export const getWordIds = wordIdCache.get;
export const invalidateWordIdCache = wordIdCache.invalidate;
