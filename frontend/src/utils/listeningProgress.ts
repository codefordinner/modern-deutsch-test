import { LISTENING_KEY, scheduleSync, SRS_SYNCED_EVENT } from './srsSync';
import { sanitizeSyncData } from './srsSyncData';
import type { ListeningProgress } from './listening';

let current: Record<string, ListeningProgress> | null = null;

export function readListeningProgress(): Record<string, ListeningProgress> {
  try {
    const raw = localStorage.getItem(LISTENING_KEY);
    current = sanitizeSyncData({ listening: raw ? JSON.parse(raw) : {} }).listening;
  } catch {
    current ??= {};
  }
  return current;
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
  current = next;
  try { localStorage.setItem(LISTENING_KEY, JSON.stringify(next)); }
  catch { /* Keep progress in memory if browser storage is blocked. */ }
  window.dispatchEvent(new Event(SRS_SYNCED_EVENT));
  scheduleSync();
}

/** Leave a timestamped tombstone so another device cannot restore old answers. */
export function resetListeningProgress(id: string): void {
  const previous = readListeningProgress();
  const timestamp = Math.max(Date.now(), (previous[id]?.resetAt ?? 0) + 1, (previous[id]?.updatedAt ?? 0) + 1);
  const next = { ...previous, [id]: { listened: false, answeredIds: [], correctIds: [], resetAt: timestamp, updatedAt: timestamp } };
  current = next;
  try { localStorage.setItem(LISTENING_KEY, JSON.stringify(next)); }
  catch { /* Keep the reset in memory if browser storage is blocked. */ }
  window.dispatchEvent(new Event(SRS_SYNCED_EVENT));
  scheduleSync();
}
