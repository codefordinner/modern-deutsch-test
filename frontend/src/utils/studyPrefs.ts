import { useEffect, useSyncExternalStore } from 'react';
import { isDailyReset, mergeDaily, sanitizeDaily } from '@sprachfunke/shared';
import type { SyncDaily } from '../types';
import { localDayKey } from './srs';
import {
  hasAccountTrainerSettings,
  updateAccountDailyGoal,
  updateAccountDueOnly,
} from './trainerSettingsStore';

// Account-owned study preferences plus the local "answers today" counter.
// Components follow changes through useSyncExternalStore.
//
//  - dueOnly:   in SRS mode ask only cards whose review date has come (see srsDue.ts);
//  - dailyGoal: how many answers per day the learner aims for (0 = no goal).

export interface StudyPrefs {
  dueOnly: boolean;
  dailyGoal: number;
}

export const DEFAULT_STUDY_PREFS: StudyPrefs = { dueOnly: false, dailyGoal: 20 };
export const MAX_DAILY_GOAL = 1000;

const DAILY_KEY = 'app_daily_progress';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeGoal(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(MAX_DAILY_GOAL, Math.max(0, n)) : DEFAULT_STUDY_PREFS.dailyGoal;
}

let prefs: StudyPrefs = DEFAULT_STUDY_PREFS;

export const getStudyPrefs = (): StudyPrefs => prefs;

export function setStudyPrefs(partial: Partial<StudyPrefs>): void {
  const dueOnly = partial.dueOnly ?? prefs.dueOnly;
  const dailyGoal = partial.dailyGoal === undefined ? prefs.dailyGoal : sanitizeGoal(partial.dailyGoal);
  const dueOnlyChanged = dueOnly !== prefs.dueOnly;
  const dailyGoalChanged = dailyGoal !== prefs.dailyGoal;
  if (!dueOnlyChanged && !dailyGoalChanged) return;

  prefs = { dueOnly, dailyGoal };
  if (hasAccountTrainerSettings()) {
    if (dueOnlyChanged) updateAccountDueOnly(dueOnly);
    if (dailyGoalChanged) updateAccountDailyGoal(dailyGoal);
    window.dispatchEvent(new Event('learner-account-setting-changed'));
  }
  notify();
}

/** Applies settings received from another device without touching the daily counter. */
export function applySyncedStudyPrefs(dailyGoal: number, dueOnly: boolean): void {
  prefs = { dailyGoal: sanitizeGoal(dailyGoal), dueOnly };
  notify();
}

export function resetAccountStudyPrefs(): void {
  prefs = { ...DEFAULT_STUDY_PREFS };
  notify();
}

export function useStudyPrefs(): [StudyPrefs, typeof setStudyPrefs] {
  const current = useSyncExternalStore(subscribe, getStudyPrefs, getStudyPrefs);
  return [current, setStudyPrefs];
}

// ---- Answers today ----------------------------------------------------------------

function loadDaily(): SyncDaily {
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (raw) return sanitizeDaily(JSON.parse(raw));
  } catch {
    // fall through to a fresh day
  }
  return { day: localDayKey(new Date()), count: 0, updatedAt: 0 };
}

let daily = loadDaily();

function persistDaily(): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(daily));
  } catch {
    // Non-blocking
  }
}

/** Answers given today (the counter starts over at local midnight). */
export function getDailyCount(): number {
  const today = localDayKey(new Date());
  return daily.day === today ? daily.count : 0;
}

/** Keep an explicit reset until the first new answer, even across local midnight. */
function dailyForDay(day: string): SyncDaily {
  return daily.day === day || isDailyReset(daily) ? { ...daily } : { day, count: 0, updatedAt: 0 };
}

export function getDailyProgress(): SyncDaily {
  return dailyForDay(localDayKey(new Date()));
}

export function incrementDailyCount(): void {
  const now = new Date();
  const day = localDayKey(now);
  const current = dailyForDay(day);
  // A new answer must sort after the reset even if the device clock lags behind.
  daily = { day, count: current.count + 1, updatedAt: Math.max(now.getTime(), current.updatedAt + 1) };
  persistDaily();
  notify();
}

/** Account switches replace the cache; normal sync uses the server's merge rules. */
export function applySyncedDailyProgress(day: string, count: number, updatedAt = 0, replace = false): void {
  const incoming = { day, count, updatedAt };
  const today = localDayKey(new Date());
  if (!replace && day !== today && !isDailyReset(incoming)) return;
  const next = replace ? incoming : mergeDaily(dailyForDay(today), incoming);
  if (!replace && next.day === daily.day && next.count === daily.count && next.updatedAt === daily.updatedAt) return;
  daily = next;
  persistDaily();
  notify();
}

export function useDailyCount(): number {
  const count = useSyncExternalStore(subscribe, getDailyCount, getDailyCount);
  // External stores do not receive an event at local midnight by themselves.
  // Schedule one notification at the next boundary without mutating getSnapshot.
  useEffect(() => {
    const now = new Date();
    const next = new Date(now);
    next.setHours(24, 0, 0, 10);
    const timer = window.setTimeout(notify, Math.max(1, next.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [count]);
  return count;
}
