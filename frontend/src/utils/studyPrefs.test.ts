import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptySyncData } from './srsSyncData';
import {
  clearAccountTrainerSettings,
  getAccountTrainerSettings,
  setAccountTrainerSettings,
} from './trainerSettingsStore';
import { getStudyPrefs, resetAccountStudyPrefs, setStudyPrefs } from './studyPrefs';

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
