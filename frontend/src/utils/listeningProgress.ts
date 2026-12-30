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

export function updateListeningProgress(id: string, patch: { listened?: boolean; answeredIds?: string[] }): void {
  const previous = readListeningProgress();
  const entry = previous[id];
  const next = {
    ...previous,
    [id]: {
      listened: Boolean(entry?.listened || patch.listened),
      answeredIds: [...new Set([...(entry?.answeredIds ?? []), ...(patch.answeredIds ?? [])])],
    },
  };
  current = next;
  try { localStorage.setItem(LISTENING_KEY, JSON.stringify(next)); }
  catch { /* Keep progress in memory if browser storage is blocked. */ }
  window.dispatchEvent(new Event(SRS_SYNCED_EVENT));
  scheduleSync();
}
