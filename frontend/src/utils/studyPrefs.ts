import { useEffect, useSyncExternalStore } from 'react';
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

interface DailyProgress {
  day: string;
  count: number;
  updatedAt: number;
}

function loadDaily(): DailyProgress {
  const today = localDayKey(new Date());
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyProgress>;
      if (parsed.day === today && Number.isInteger(parsed.count) && (parsed.count as number) >= 0) {
        return { day: today, count: parsed.count as number, updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0 };
      }
    }
  } catch {
    // fall through to a fresh day
  }
  return { day: today, count: 0, updatedAt: 0 };
}

let daily: DailyProgress = loadDaily();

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

/** Today's counter together with its day, for the cross-device sync. */
export function getDailyProgress(): { day: string; count: number; updatedAt: number } {
  const today = localDayKey(new Date());
  return daily.day === today ? { day: today, count: daily.count, updatedAt: daily.updatedAt ?? 0 } : { day: today, count: 0, updatedAt: 0 };
}

export function incrementDailyCount(): void {
  const today = localDayKey(new Date());
  const count = getDailyCount() + 1;
  daily = { day: today, count, updatedAt: Date.now() };
  persistDaily();
  notify();
}

/**
 * Applies "answers today" received from another device: only for the current local day and only
 * upwards (the counter never decreases), so answers given here are never lost.
 */
export function applySyncedDailyProgress(day: string, count: number, updatedAt = 0, replace = false): void {
  if (replace) {
    daily = { day, count, updatedAt };
    persistDaily();
    notify();
    return;
  }
  if (day !== localDayKey(new Date())) return;
  if (updatedAt <= (daily.updatedAt ?? 0) && count <= getDailyCount()) return;
  daily = { day, count: updatedAt > (daily.updatedAt ?? 0) ? count : Math.max(count, getDailyCount()), updatedAt: Math.max(updatedAt, daily.updatedAt ?? 0) };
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
