import { sameJson } from '../api/queryStore';
import type { SrsSyncData, SrsTrainer } from '../types';
import { emptySyncData, mergeSyncData, sanitizeSyncData, SRS_TRAINERS } from './srsSyncData';

type Progress = Pick<SrsSyncData, 'scores' | 'srs' | 'resetAt' | 'listening' | 'daily'>;
const OWNER_KEY = 'app_learner_profile_id';
const keys = {
  scores: 'app_scores',
  resetAt: 'app_srs_reset_at',
  listening: 'app_listening_progress',
  daily: 'app_daily_progress',
} as const;
const cardKey = (trainer: SrsTrainer) => `${trainer}_srs_state`;

let owner: string | null = null;
let cacheWriteFailed = false;
let progress: Progress = emptySyncData();
const listeners = new Set<() => void>();

export const getProgress = () => progress;
export const hasCacheWriteFailure = () => cacheWriteFailed;
export function subscribeProgress(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** Only recover a cache whose owner is known. Never relabel a partially cleared cache. */
function restore(userId: string): Progress {
  try {
    if (localStorage.getItem(OWNER_KEY) !== userId) {
      localStorage.removeItem(OWNER_KEY);
      for (const key of Object.values(keys)) localStorage.removeItem(key);
      for (const trainer of SRS_TRAINERS) localStorage.removeItem(cardKey(trainer));
      localStorage.setItem(OWNER_KEY, userId);
      return emptySyncData();
    }
    const data = sanitizeSyncData({
      ...Object.fromEntries(Object.entries(keys).map(([field, key]) => [field, read(key)])),
      srs: Object.fromEntries(SRS_TRAINERS.map((trainer) => [trainer, read(cardKey(trainer))])),
    });
    // Apply cached resets before a restored snapshot can be uploaded.
    return mergeSyncData(data, emptySyncData());
  } catch {
    return emptySyncData();
  }
}

export function startProgressSession(userId: string | null) {
  owner = userId;
  cacheWriteFailed = false;
  progress = userId ? restore(userId) : emptySyncData();
  listeners.forEach((notify) => notify());
}

function cacheChange(key: string, before: unknown, value: unknown, fromServer: boolean) {
  // Local edits use immutable updates. Server merges can recreate identical maps.
  if (before === value || (fromServer && sameJson(before, value))) return;
  try {
    if (localStorage.getItem(OWNER_KEY) === owner) {
      localStorage.setItem(key, JSON.stringify(value));
      return;
    }
  } catch {
    // A failed cache write must never block the next server exchange.
  }
  if (!fromServer) cacheWriteFailed = true;
}

/** Commit synchronously: a pagehide or a server reply can arrive before React effects. */
export function updateProgress(patch: Partial<Progress>, fromServer = false) {
  if (!owner) return;
  const previous = progress;
  progress = { ...previous, ...patch };
  for (const field of Object.keys(keys) as (keyof typeof keys)[]) {
    cacheChange(keys[field], previous[field], progress[field], fromServer);
  }
  if (patch.srs) {
    for (const trainer of SRS_TRAINERS) {
      cacheChange(cardKey(trainer), previous.srs[trainer], progress.srs[trainer], fromServer);
    }
  }
  listeners.forEach((notify) => notify());
}
