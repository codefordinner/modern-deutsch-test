import { prisma } from '../db';

export function createWordIdCache(load: () => Promise<Iterable<string>>) {
  let cachedIds: Set<string> | undefined;
  let pending: Promise<Set<string>> | undefined;

  return {
    async get(): Promise<ReadonlySet<string>> {
      if (cachedIds) return cachedIds;
      pending ??= load()
        .then((ids) => {
          cachedIds = new Set(ids);
          return cachedIds;
        })
        .finally(() => { pending = undefined; });
      return pending;
    },
    invalidate(): void {
      cachedIds = undefined;
      pending = undefined;
    },
  };
}

const wordIdCache = createWordIdCache(async () => (await prisma.word.findMany({ select: { id: true } })).map(({ id }) => id));
export const getWordIds = wordIdCache.get;
export const invalidateWordIdCache = wordIdCache.invalidate;
