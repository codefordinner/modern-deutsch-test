import { syncLearnerSrs } from '../api/srs';
import { getErrorMessage } from '../api/request';
import type { SrsSyncData } from '../types';
import { getProgress, startProgressSession, updateProgress } from './progressStore';
import { emptySyncData, mergeSyncData, sanitizeSyncData, SRS_TRAINERS } from './srsSyncData';
import { applySyncedStudyPrefs, applySyncedDailyProgress, getDailyProgress, resetAccountStudyPrefs } from './studyPrefs';
import {
  clearAccountTrainerSettings,
  clearLocalAccountSettings,
  getAccountTrainerSettings,
  hasAccountTrainerSettings,
  setAccountTrainerSettings,
} from './trainerSettingsStore';

// Syncs progress through Telegram accounts. Pure merge logic lives in @sprachfunke/shared;
// this file handles server requests and the status store for the UI.
//
// What is synced: SRS boxes, the score of every trainer (app_scores), "answers today", the daily
// goal and the selected categories.
//
// Flow: every answer / reset schedules a debounced push; the app also pulls on start and when the
// tab becomes visible again (and flushes a pending push when it is hidden).
// One round trip = send local, get merged.

const PUSH_DELAY_MS = 2500;
const PUSH_MAX_WAIT_MS = 20_000;

export function getNextSyncDelay(scheduledAt: number, now: number): number {
  return Math.min(PUSH_DELAY_MS, Math.max(0, PUSH_MAX_WAIT_MS - (now - scheduledAt)));
}

function readLocal(): SrsSyncData {
  return {
    ...getProgress(),
    daily: getDailyProgress(),
    settings: getAccountTrainerSettings() ?? emptySyncData().settings,
    onboardingSeen: learnerOnboardingSeen,
  };
}

/** Keep uploads small: the server already owns everything before this cursor. */
function changedSince(data: SrsSyncData, since: number): SrsSyncData {
  if (!since) return data;
  const result = emptySyncData();
  for (const trainer of SRS_TRAINERS) {
    result.resetAt[trainer] = data.resetAt[trainer] > since ? data.resetAt[trainer] : 0;
    for (const [key, record] of Object.entries(data.srs[trainer])) {
      if (Date.parse(record.lastReviewed) > since) result.srs[trainer][key] = record;
    }
  }
  result.resetAt.listening = data.resetAt.listening > since ? data.resetAt.listening : 0;
  result.scores = Object.fromEntries(Object.entries(data.scores).map(([key, score]) => [
    key, score.updatedAt > since ? score : emptySyncData().scores[key as keyof typeof data.scores],
  ])) as SrsSyncData['scores'];
  result.settings = data.settings.updatedAt > since || data.settings.trainerPrefsUpdatedAt > since
    ? data.settings : emptySyncData().settings;
  result.daily = data.daily;
  result.onboardingSeen = data.onboardingSeen;
  // Answer IDs are merged as a set; upload the whole (bounded) map so no
  // answer completed on another device is lost during concurrent exchanges.
  result.listening = data.listening;
  return result;
}

/**
 * The first request after a reload must include the complete server snapshot.
 * The cursor only tracks the last exchange, so it cannot prove that the current
 * in-memory account settings have already been hydrated in this page instance.
 */
export function shouldRequestFullAccountSnapshot(firstExchange: boolean, accountSettingsLoaded: boolean): boolean {
  return firstExchange || !accountSettingsLoaded;
}

function applyMerged(data: SrsSyncData, userId: string) {
  const { srs, scores, resetAt, listening, daily, settings } = data;
  learnerOnboardingSeen = data.onboardingSeen;
  updateProgress({ srs, scores, resetAt, listening }, true);
  applySyncedDailyProgress(daily.day, daily.count, daily.updatedAt);
  setAccountTrainerSettings(settings, userId);
  clearLocalAccountSettings();
  applySyncedStudyPrefs(settings.dailyGoal, settings.trainerPrefs.srs.dueOnly);
}

// ---- Status store (for the settings modal) ----

export type SyncStatus =
  | { state: 'off' }
  | { state: 'syncing'; lastSyncedAt: number | null }
  | { state: 'ok'; lastSyncedAt: number }
  | { state: 'error'; message: string; lastSyncedAt: number | null };

let status: SyncStatus = { state: 'off' };
const listeners = new Set<() => void>();

function setStatus(next: SyncStatus) {
  status = next;
  listeners.forEach((listener) => listener());
}

export const getSyncStatus = (): SyncStatus => status;
export function subscribeSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const lastSyncedOf = (s: SyncStatus): number | null => (s.state === 'off' ? null : s.lastSyncedAt);

// ---- Sync loop ----

let running = false;
let rerun = false;
const syncWaiters: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let syncScheduledAt: number | undefined;
let learnerUserId: string | null = null;
let learnerUserGeneration = 0;
let syncCursor = 0;
let syncRevision = -1;
let learnerOnboardingSeen = false;

export function hasSeenLearnerOnboarding(): boolean {
  return learnerOnboardingSeen;
}

export function markLearnerOnboardingSeen(): void {
  learnerOnboardingSeen = true;
  scheduleSync();
}

export function setLearnerSyncUser(userId: string | null): void {
  if (learnerUserId === userId) return;
  learnerUserGeneration += 1;
  learnerUserId = userId;
  clearTimeout(timer);
  timer = undefined;
  syncScheduledAt = undefined;
  syncCursor = 0;
  syncRevision = -1;
  learnerOnboardingSeen = false;
  clearAccountTrainerSettings();
  resetAccountStudyPrefs();
  startProgressSession(userId);
  setStatus({ state: 'off' });
}

export const getSyncGeneration = () => learnerUserGeneration;

/** One or more round trips with the server; safe to call at any time (calls made meanwhile are coalesced). */
export async function syncNow(options: { keepalive?: boolean } = {}): Promise<void> {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  syncScheduledAt = undefined;
  if (running) {
    rerun = true;
    await new Promise<void>((resolve) => syncWaiters.push(resolve));
    return;
  }
  running = true;
  try {
    do {
      rerun = false;
      const accountUserId = learnerUserId;
      const accountGeneration = learnerUserGeneration;
      if (!accountUserId) {
        setStatus({ state: 'off' });
        break;
      }

      setStatus({ state: 'syncing', lastSyncedAt: lastSyncedOf(status) });
      const fullSnapshot = shouldRequestFullAccountSnapshot(syncRevision < 0, hasAccountTrainerSettings());
      const sinceRevision = fullSnapshot ? -1 : syncRevision;
      const sent = changedSince(readLocal(), fullSnapshot ? 0 : syncCursor);
      try {
        const requestStartedAt = Date.now();
        const response = await syncLearnerSrs(sent, accountUserId, sinceRevision, options.keepalive);
        // Never commit a response from a session that was replaced while the request was in flight.
        // The generation also catches A -> B -> A, where comparing user IDs alone is insufficient.
        if (learnerUserGeneration !== accountGeneration) {
          rerun = true;
          continue;
        }
        const fromServer = sanitizeSyncData(response.data);
        // Answers given while the request was in flight must survive: merge with the CURRENT local data.
        const merged = mergeSyncData(fromServer, readLocal());
        const removedWordIds = new Set(response.removedWordIds ?? []);
        if (removedWordIds.size) {
          for (const trainer of SRS_TRAINERS) {
            for (const key of Object.keys(merged.srs[trainer])) {
              const separator = key.indexOf(':');
              if (separator > 0 && removedWordIds.has(key.slice(0, separator))) {
                delete merged.srs[trainer][key];
              }
            }
          }
        }
        applyMerged(merged, accountUserId);
        // Include edits made in the same millisecond as the request started.
        syncCursor = requestStartedAt - 1;
        syncRevision = response.revision;
        setStatus({ state: 'ok', lastSyncedAt: Date.now() });
      } catch (error) {
        if (learnerUserGeneration !== accountGeneration) {
          rerun = true;
          continue;
        }
        setStatus({
          state: 'error',
          message: getErrorMessage(error, 'Не удалось синхронизировать прогресс'),
          lastSyncedAt: lastSyncedOf(status),
        });
        break; // retry on the next trigger instead of hammering a failing server
      }
    } while (rerun);
  } finally {
    running = false;
    syncWaiters.splice(0).forEach((resolve) => resolve());
  }
}

/** Pushes local changes soon (debounced). A no-op without a Telegram account. */
export function scheduleSync(): void {
  if (!learnerUserId) return;
  const now = Date.now();
  syncScheduledAt ??= now;
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void syncNow();
  }, getNextSyncDelay(syncScheduledAt, now));
}

/** Sends a push that is still waiting for its debounce right away (the tab is being hidden or closed). */
export function flushPendingSync(): void {
  if (timer !== undefined) void syncNow({ keepalive: true });
}

/** Marks learner settings as changed, then schedules the normal debounced exchange. */
export function markSyncSettingsChanged(): void {
  scheduleSync();
}
