import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptySyncData } from './srsSyncData';
import {
  clearAccountTrainerSettings,
  getAccountTrainerSettings,
  setAccountTrainerSettings,
} from './trainerSettingsStore';
import { getStudyPrefs, resetAccountStudyPrefs, setStudyPrefs } from './studyPrefs';

describe('daily progress', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps an admin reset across reloads and starts the next answer at one', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 10, 12));
    const day = '2026-03-10';
    const resetAt = Date.now();
    let stored = JSON.stringify({ day, count: 12, updatedAt: resetAt - 1 });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'app_learner_profile_id' ? 'a' : key === 'app_daily_progress' ? stored : null,
      setItem: (_key: string, value: string) => { stored = value; },
    });
    vi.resetModules();
    const prefs = await import('./studyPrefs');
    (await import('./progressStore')).startProgressSession('a');
    expect(prefs.getDailyCount()).toBe(12);
    prefs.applySyncedDailyProgress('', 0, resetAt);
    expect(prefs.getDailyCount()).toBe(0);

    vi.resetModules();
    const reloaded = await import('./studyPrefs');
    (await import('./progressStore')).startProgressSession('a');
    reloaded.applySyncedDailyProgress(day, 12, resetAt - 1);
    expect(reloaded.getDailyProgress()).toEqual({ day: '', count: 0, updatedAt: resetAt });
    reloaded.incrementDailyCount();
    expect(reloaded.getDailyProgress()).toEqual({ day, count: 1, updatedAt: resetAt + 1 });
    reloaded.applySyncedDailyProgress('', 0, resetAt);
    expect(reloaded.getDailyCount()).toBe(1);
  });

  it('keeps midnight rollover and account replacement separate from admin resets', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59));
    const prefs = await import('./studyPrefs');
    (await import('./progressStore')).startProgressSession('a');
    prefs.incrementDailyCount();
    prefs.applySyncedDailyProgress('', 0, 0);
    expect(prefs.getDailyCount()).toBe(1);
    vi.setSystemTime(new Date(2026, 2, 11));
    expect(prefs.getDailyProgress()).toEqual({ day: '2026-03-11', count: 0, updatedAt: 0 });
    const resetAt = Date.now();
    prefs.applySyncedDailyProgress('', 0, resetAt);
    vi.setSystemTime(new Date(2026, 2, 12));
    expect(prefs.getDailyProgress()).toEqual({ day: '', count: 0, updatedAt: resetAt });
    prefs.applySyncedDailyProgress('2026-03-12', 3, 0, true);
    expect(prefs.getDailyCount()).toBe(3);
  });
});

describe('study preferences', () => {
  afterEach(() => {
    resetAccountStudyPrefs();
    clearAccountTrainerSettings();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('updates only the timestamp group for preferences that changed', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const settings = emptySyncData().settings;
    settings.updatedAt = 100;
    settings.trainerPrefsUpdatedAt = 100;
    setAccountTrainerSettings(settings, 'learner-1');

    setStudyPrefs({ dailyGoal: 42 });
    const afterGoalChange = getAccountTrainerSettings();
    expect(afterGoalChange?.updatedAt).toBeGreaterThan(100);
    expect(afterGoalChange?.trainerPrefsUpdatedAt).toBe(100);

    setStudyPrefs({ dueOnly: true });
    const afterDueOnlyChange = getAccountTrainerSettings();
    expect(afterDueOnlyChange?.updatedAt).toBe(afterGoalChange?.updatedAt);
    expect(afterDueOnlyChange?.trainerPrefsUpdatedAt).toBeGreaterThan(100);
    expect(getStudyPrefs()).toEqual({ dailyGoal: 42, dueOnly: true });
  });

  it('does not notify persistence or advance timestamps for unchanged values', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const settings = emptySyncData().settings;
    settings.updatedAt = 100;
    settings.trainerPrefsUpdatedAt = 100;
    setAccountTrainerSettings(settings, 'learner-1');

    setStudyPrefs({ dueOnly: false, dailyGoal: 20 });

    expect(getAccountTrainerSettings()).toMatchObject({
      updatedAt: 100,
      trainerPrefsUpdatedAt: 100,
    });
    expect(window.dispatchEvent).toHaveBeenCalledTimes(1);
  });
});
