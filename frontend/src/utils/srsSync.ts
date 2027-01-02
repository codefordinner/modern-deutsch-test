import { syncLearnerSrs } from '../api/srs';
import { getErrorMessage } from '../api/request';
import type { SrsSyncData, SrsTrainer } from '../types';
import { emptySyncData, mergeSyncData, sanitizeSyncData, SRS_TRAINERS } from './srsSyncData';
import { applySyncedStudyPrefs, applySyncedDailyProgress, getDailyProgress } from './studyPrefs';
import {
  clearAccountTrainerSettings,
  clearLocalAccountSettings,
  getAccountTrainerSettings,
  hasAccountTrainerSettings,
  setAccountTrainerSettings,
} from './trainerSettingsStore';

// Syncs progress through Telegram accounts. Pure merge logic lives in @sprachfunke/shared;
// this file handles local cache I/O, server requests and the status store for the UI.
//
// What is synced: SRS boxes, the score of every trainer (app_scores), "answers today", the daily
// goal and the selected categories.
//
// Flow: every answer / reset schedules a debounced push; the app also pulls on start and when the
// tab becomes visible again (and flushes a pending push when it is hidden).
// One round trip = send local, get merged.

/** Fired on `window` after progress from the server was written into localStorage. */
export const SRS_SYNCED_EVENT = 'srs-synced';

/** localStorage: `{ words: ms, verbs: ms, articles: ms }` — when each trainer was last reset here or elsewhere. */
export const RESET_AT_KEY = 'app_srs_reset_at';

const SCORES_KEY = 'app_scores';
export const LISTENING_KEY = 'app_listening_progress';
const LEARNER_PROFILE_ID_KEY = 'app_learner_profile_id';
const SYNC_CURSOR_KEY = 'app_srs_sync_cursor';
const SYNC_REVISION_KEY = 'app_srs_sync_revision';
const PUSH_DELAY_MS = 2500;
const PUSH_MAX_WAIT_MS = 20_000;

export function getNextSyncDelay(scheduledAt: number, now: number): number {
  return Math.min(PUSH_DELAY_MS, Math.max(0, PUSH_MAX_WAIT_MS - (now - scheduledAt)));
}

const stateKeyOf = (trainer: SrsTrainer) => `${trainer}_srs_state`;

/** 'words' → 'words'; anything that is not a synced trainer → null. */
export function toSrsTrainer(storagePrefix: string): SrsTrainer | null {
  return (SRS_TRAINERS as readonly string[]).includes(storagePrefix) ? (storagePrefix as SrsTrainer) : null;
}

function readJSON(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function readLocal(): SrsSyncData {
  const srs: Record<string, unknown> = {};
  for (const trainer of SRS_TRAINERS) srs[trainer] = readJSON(stateKeyOf(trainer));
  const accountSettings = getAccountTrainerSettings();
  const defaultSettings = emptySyncData().settings;
  // Trainer settings come only from the authenticated account snapshot.
  return mergeSyncData(sanitizeSyncData({
    srs,
    resetAt: readJSON(RESET_AT_KEY),
    scores: readJSON(SCORES_KEY),
    daily: getDailyProgress(),
    settings: accountSettings ?? defaultSettings,
    onboardingSeen: learnerOnboardingSeen,
    listening: readJSON(LISTENING_KEY),
  }), emptySyncData());
}

function readSyncCursor(): number {
  const value = readJSON(SYNC_CURSOR_KEY);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function readSyncRevision(): number {
  const value = readJSON(SYNC_REVISION_KEY);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : -1;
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
export function shouldRequestFullAccountSnapshot(replaceLocal: boolean, accountSettingsLoaded: boolean): boolean {
  return replaceLocal || !accountSettingsLoaded;
}

/** Writes the merged data into localStorage; returns whether any progress or score actually changed. */
function writeLocal(data: SrsSyncData, previous: SrsSyncData, force = false): boolean {
  let changed = false;
  learnerOnboardingSeen = data.onboardingSeen;
  if (force || JSON.stringify(data.listening) !== JSON.stringify(previous.listening)) {
    try {
      localStorage.setItem(LISTENING_KEY, JSON.stringify(data.listening));
      changed = true;
    } catch { /* The server retains the progress when browser storage is unavailable. */ }
  }
  for (const trainer of SRS_TRAINERS) {
    if (!force && JSON.stringify(data.srs[trainer]) === JSON.stringify(previous.srs[trainer])) continue;
    changed = true;
    try {
      if (Object.keys(data.srs[trainer]).length === 0) localStorage.removeItem(stateKeyOf(trainer));
      else localStorage.setItem(stateKeyOf(trainer), JSON.stringify(data.srs[trainer]));
    } catch {
      // Storage unavailable: the progress just stays on the server until the next time.
    }
  }

  if (force || JSON.stringify(data.scores) !== JSON.stringify(previous.scores)) {
    try {
      const stored = readJSON(SCORES_KEY);
      const base = typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? stored : {};
      localStorage.setItem(SCORES_KEY, JSON.stringify({ ...base, ...data.scores }));
      changed = true;
    } catch {
      // ignore: the score just stays on the server
    }
  }

  if (force || data.daily.day !== previous.daily.day || data.daily.count !== previous.daily.count || data.daily.updatedAt !== previous.daily.updatedAt) {
    applySyncedDailyProgress(data.daily.day, data.daily.count, data.daily.updatedAt, force);
  }

  try {
    localStorage.setItem(RESET_AT_KEY, JSON.stringify(data.resetAt));
  } catch {
    // Progress remains available on the server when browser storage is unavailable.
  }
  if (learnerUserId) {
    setAccountTrainerSettings(data.settings, learnerUserId);
    clearLocalAccountSettings();
    // Categories and trainer mode values are owned by the Telegram profile now.
    changed = true;
    applySyncedStudyPrefs(data.settings.dailyGoal, data.settings.trainerPrefs.srs.dueOnly);
  }
  return changed;
}

/** Remembers a reset of a trainer so that it is not undone by the next sync. */
export function markSrsReset(trainer: SrsTrainer): void {
  const resetAt = sanitizeSyncData({ resetAt: readJSON(RESET_AT_KEY) }).resetAt;
  resetAt[trainer] = Date.now();
  try {
    localStorage.setItem(RESET_AT_KEY, JSON.stringify(resetAt));
  } catch {
    // ignore
  }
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
let forceReplaceForUserId: string | null = null;
let learnerOnboardingSeen = false;

export function hasSeenLearnerOnboarding(): boolean {
  return learnerOnboardingSeen;
}

export function markLearnerOnboardingSeen(): void {
  learnerOnboardingSeen = true;
  scheduleSync();
}

export function setLearnerSyncUser(userId: string | null): void {
  if (learnerUserId !== userId) learnerUserGeneration += 1;
  learnerUserId = userId;
}

/** Clears a previous account's local cache before newly authenticated trainers render. */
export function prepareLearnerSyncUser(userId: string): void {
  const storedUserId = getStoredLearnerId();
  if (storedUserId && storedUserId !== userId) {
    clearAccountTrainerSettings(storedUserId);
    clearLocalSyncedData();
    applySyncedDailyProgress('', 0, 0, true);
    window.dispatchEvent(new Event(SRS_SYNCED_EVENT));
    forceReplaceForUserId = userId;
  }
}

function getStoredLearnerId(): string | null {
  try {
    return localStorage.getItem(LEARNER_PROFILE_ID_KEY);
  } catch {
    return null;
  }
}

function setStoredLearnerId(userId: string): void {
  try {
    localStorage.setItem(LEARNER_PROFILE_ID_KEY, userId);
  } catch {
    // Progress stays on the server; storage may be unavailable.
  }
}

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
      const storedLearnerId = accountUserId ? getStoredLearnerId() : null;
      const replaceLocal = Boolean(accountUserId && (
        (storedLearnerId && storedLearnerId !== accountUserId)
        || forceReplaceForUserId === accountUserId
      ));
      // Never upload a previous account's browser cache into a different account.
      // On a fresh page load, request the full response: the sync cursor is not
      // sufficient to hydrate account settings that exist only in memory.
      const fullSnapshot = shouldRequestFullAccountSnapshot(replaceLocal, hasAccountTrainerSettings());
      const since = fullSnapshot ? 0 : readSyncCursor();
      const sinceRevision = fullSnapshot ? -1 : readSyncRevision();
      const sent = replaceLocal ? emptySyncData() : fullSnapshot ? readLocal() : changedSince(readLocal(), since);
      try {
        const requestStartedAt = Date.now();
        const response = await syncLearnerSrs(sent, sinceRevision, options.keepalive);
        // Never commit a response from a session that was replaced while the request was in flight.
        // The generation also catches A -> B -> A, where comparing user IDs alone is insufficient.
        if (learnerUserGeneration !== accountGeneration) {
          rerun = true;
          continue;
        }
        const fromServer = sanitizeSyncData(response.data);
        setStoredLearnerId(accountUserId);

        // Answers given while the request was in flight must survive: merge with the CURRENT local data.
        const current = replaceLocal ? emptySyncData() : readLocal();
        const merged = mergeSyncData(fromServer, current);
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
        if (replaceLocal) clearLocalSyncedData();
        const localChanged = writeLocal(merged, replaceLocal ? emptySyncData() : current, replaceLocal);
        if (localChanged || replaceLocal) window.dispatchEvent(new Event(SRS_SYNCED_EVENT));
        if (replaceLocal && forceReplaceForUserId === accountUserId) forceReplaceForUserId = null;
        try {
          localStorage.setItem(SYNC_CURSOR_KEY, String(requestStartedAt));
          localStorage.setItem(SYNC_REVISION_KEY, String(response.revision));
        } catch { /* non-blocking */ }
        // A delta response is intentionally smaller than the merged local map;
        // never compare them as full snapshots (that would recreate the old
        // 2.5s + 3-round traffic pattern).
        if (learnerUserId !== accountUserId) rerun = true;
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

function clearLocalSyncedData(): void {
  try {
    for (const trainer of SRS_TRAINERS) localStorage.removeItem(stateKeyOf(trainer));
    localStorage.removeItem(SCORES_KEY);
    localStorage.removeItem(LISTENING_KEY);
    localStorage.removeItem(RESET_AT_KEY);
    localStorage.removeItem('app_daily_progress');
    localStorage.removeItem(SYNC_CURSOR_KEY);
    localStorage.removeItem(SYNC_REVISION_KEY);
  } catch {
    // The account snapshot remains available on the server.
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
