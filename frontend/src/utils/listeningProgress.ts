import { scheduleSync } from './srsSync';
import { getProgress, updateProgress } from './progressStore';
import type { ListeningProgress } from './listening';

export function readListeningProgress(): Record<string, ListeningProgress> {
  return getProgress().listening;
}

export function updateListeningProgress(id: string, patch: { listened?: boolean; answeredIds?: string[]; correctIds?: string[] }): void {
  const previous = readListeningProgress();
  const entry = previous[id];
  const next = {
    ...previous,
    [id]: {
      ...entry,
      listened: Boolean(entry?.listened || patch.listened),
      answeredIds: [...new Set([...(entry?.answeredIds ?? []), ...(patch.answeredIds ?? [])])],
      correctIds: [...new Set([...(entry?.correctIds ?? []), ...(patch.correctIds ?? [])])],
      updatedAt: Math.max(Date.now(), (entry?.resetAt ?? 0) + 1, (entry?.updatedAt ?? 0) + 1),
    },
  };
  updateProgress({ listening: next });
  scheduleSync();
}

/** Leave a timestamped tombstone so another device cannot restore old answers. */
export function resetListeningProgress(id: string): void {
  const previous = readListeningProgress();
  const timestamp = Math.max(Date.now(), (previous[id]?.resetAt ?? 0) + 1, (previous[id]?.updatedAt ?? 0) + 1);
  const next = { ...previous, [id]: { listened: false, answeredIds: [], correctIds: [], resetAt: timestamp, updatedAt: timestamp } };
  updateProgress({ listening: next });
  scheduleSync();
}
