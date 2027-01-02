import { describe, expect, it } from 'vitest';
import { emptySyncData, mergeSyncData, sanitizeSyncData } from './srsSyncData';

describe('SRS sync data', () => {
  it('defaults category sharing off for old profiles and preserves an enabled choice', () => {
    expect(sanitizeSyncData({ settings: { trainerPrefs: {} } }).settings.trainerPrefs.syncCategories).toBe(false);
    const enabled = sanitizeSyncData({
      settings: { trainerPrefsUpdatedAt: 10, trainerPrefs: { syncCategories: true } },
    });
    expect(mergeSyncData(emptySyncData(), enabled).settings.trainerPrefs.syncCategories).toBe(true);
  });
  it('persists onboarding completion across merged account snapshots', () => {
    const completed = sanitizeSyncData({ onboardingSeen: true });
    expect(completed.onboardingSeen).toBe(true);
    expect(mergeSyncData(completed, emptySyncData()).onboardingSeen).toBe(true);
    expect(mergeSyncData(emptySyncData(), completed).onboardingSeen).toBe(true);
  });

  it('keeps the newer card and applies a reset timestamp', () => {
    const old = new Date('2025-01-01T00:00:00Z').toISOString();
    const fresh = new Date('2025-01-02T00:00:00Z').toISOString();
    const a = sanitizeSyncData({ srs: { words: { card: { box: 1, streak: 0, mistakes: 1, lastReviewed: old, nextReview: old } } } });
    const b = sanitizeSyncData({ srs: { words: { card: { box: 3, streak: 2, mistakes: 1, lastReviewed: fresh, nextReview: fresh } } } });
    expect(mergeSyncData(a, b).srs.words.card.box).toBe(3);
    expect(mergeSyncData({ ...emptySyncData(), resetAt: { words: Date.parse(fresh), verbs: 0, articles: 0, pronouns: 0, listening: 0 } }, a).srs.words).toEqual({});
  });

  it('drops malformed records', () => {
    expect(sanitizeSyncData({ srs: { words: { bad: { box: 99 } } } }).srs.words).toEqual({});
  });

  it('sanitizes and syncs account-owned trainer preferences', () => {
    const data = sanitizeSyncData({
      settings: {
        updatedAt: 12,
        trainerPrefs: {
          words: { directionMode: 'de_to_ru', enablePlural: false },
          numbers: { directionMode: 'mixed', range: { min: 10, max: 1000 } },
          verbs: { mode: 'praesens', praesensSubMode: 'form_to_infinitive' },
          time: { displayMode: 'both', stepMode: '5min' },
          pronouns: { caseMode: 'dativ' },
          srs: { words: false },
        },
      },
    });
    expect(data.settings.trainerPrefs).toMatchObject({
      words: { directionMode: 'de_to_ru', enablePlural: false, enableBase: true },
      numbers: { directionMode: 'mixed', range: { selected: ['0-12', '13-20', '21-99', '100-999', '999-100000'] } },
      verbs: { mode: 'praesens', praesensSubMode: 'form_to_infinitive' },
      time: { displayMode: 'both', stepMode: '5min' },
      pronouns: { caseMode: 'dativ' },
      srs: { words: false, verbs: true, articles: true, pronouns: true, dueOnly: false },
    });
    expect(mergeSyncData(data, emptySyncData()).settings.trainerPrefs).toEqual(data.settings.trainerPrefs);
  });

  it('keeps multiple nonadjacent number categories across synchronization', () => {
    const data = sanitizeSyncData({
      settings: {
        trainerPrefsUpdatedAt: 10,
        trainerPrefs: { numbers: { range: { selected: ['999-100000', '0-12'] } } },
      },
    });
    expect(mergeSyncData(emptySyncData(), data).settings.trainerPrefs.numbers.range.selected)
      .toEqual(['0-12', '999-100000']);
  });

  it('sanitizes and syncs the verbs category selection', () => {
    expect(emptySyncData().settings.verbsCategories).toEqual(['all']);
    expect(sanitizeSyncData({ settings: { verbsCategories: ['verbs-a', 42, 'verbs-b'] } }).settings.verbsCategories)
      .toEqual(['verbs-a', 'verbs-b']);

    const older = sanitizeSyncData({ settings: { verbsCategories: ['verbs-old'], updatedAt: 100 } });
    const newer = sanitizeSyncData({ settings: { verbsCategories: ['verbs-new'], updatedAt: 200 } });
    expect(mergeSyncData(older, newer).settings.verbsCategories).toEqual(['verbs-new']);
    expect(mergeSyncData(newer, older).settings.verbsCategories).toEqual(['verbs-new']);
  });

  it('merges trainer preferences independently using their own timestamp', () => {
    const legacyProfile = sanitizeSyncData({ settings: { updatedAt: 500 } });
    const localSettings = sanitizeSyncData({
      settings: {
        updatedAt: 100,
        trainerPrefsUpdatedAt: 100,
        trainerPrefs: { numbers: { directionMode: 'mixed', range: { min: 5, max: 200 } } },
      },
    });
    expect(mergeSyncData(legacyProfile, localSettings).settings.trainerPrefs.numbers).toEqual({
      directionMode: 'mixed',
      range: { selected: ['0-12', '13-20', '21-99', '100-999'] },
    });
  });

  it('does not let trainer preference changes overwrite newer profile settings', () => {
    const profile = sanitizeSyncData({
      settings: {
        dailyGoal: 42,
        updatedAt: 500,
        trainerPrefsUpdatedAt: 100,
      },
    });
    const trainerPrefs = sanitizeSyncData({
      settings: {
        dailyGoal: 20,
        updatedAt: 100,
        trainerPrefsUpdatedAt: 600,
        trainerPrefs: { srs: { dueOnly: true } },
      },
    });

    expect(mergeSyncData(profile, trainerPrefs).settings).toMatchObject({
      dailyGoal: 42,
      updatedAt: 500,
      trainerPrefsUpdatedAt: 600,
      trainerPrefs: { srs: { dueOnly: true } },
    });
  });
});

describe('score and daily counter sync', () => {
  const withScore = (score: Partial<ReturnType<typeof emptySyncData>['scores']['words']>) => {
    const data = emptySyncData();
    data.scores.words = { ...data.scores.words, ...score };
    return data;
  };

  it('takes the score that changed later, including a reset to zero', () => {
    const old = withScore({ correct: 8, total: 10, streak: 3, bestStreak: 5, updatedAt: 1000 });
    const fresh = withScore({ correct: 9, total: 11, streak: 4, bestStreak: 5, updatedAt: 2000 });
    expect(mergeSyncData(old, fresh).scores.words.total).toBe(11);
    expect(mergeSyncData(fresh, old).scores.words.total).toBe(11);
    expect(mergeSyncData(fresh, withScore({ updatedAt: 3000 })).scores.words.total).toBe(0);
  });

  it('on equal timestamps the score with more answers wins in either order', () => {
    const a = withScore({ correct: 1, total: 2 });
    const b = withScore({ correct: 5, total: 9 });
    expect(mergeSyncData(a, b).scores.words.total).toBe(9);
    expect(mergeSyncData(b, a).scores.words.total).toBe(9);
  });

  it('daily counter: same day keeps the maximum, a later day wins', () => {
    const a = emptySyncData();
    a.daily = { day: '2026-03-10', count: 4, updatedAt: 1 };
    const b = emptySyncData();
    b.daily = { day: '2026-03-10', count: 7, updatedAt: 1 };
    const next = emptySyncData();
    next.daily = { day: '2026-03-11', count: 1, updatedAt: 2 };
    expect(mergeSyncData(a, b).daily).toEqual({ day: '2026-03-10', count: 7, updatedAt: 1 });
    expect(mergeSyncData(next, a).daily).toEqual({ day: '2026-03-11', count: 1, updatedAt: 2 });
  });

  it('preserves a daily reset through normalization and rejects stale or legacy counts', () => {
    const daily = { day: '', count: 0, updatedAt: 20 };
    const reset = sanitizeSyncData({ daily });
    expect(reset.daily).toEqual(daily);
    for (const updatedAt of [undefined, 10, 20]) {
      const stale = sanitizeSyncData({ daily: { day: '2026-03-10', count: 12, updatedAt } });
      expect(mergeSyncData(reset, stale).daily).toEqual(daily);
      expect(mergeSyncData(stale, reset).daily).toEqual(daily);
    }
  });

  it('does not interpret missing data or a malformed date as a reset', () => {
    const legacy = sanitizeSyncData({ daily: { day: '2026-03-10', count: 12 } });
    const invalid = sanitizeSyncData({ daily: { day: 'yesterday', count: 0, updatedAt: 20 } });
    expect(mergeSyncData(invalid, legacy).daily).toEqual({ day: '2026-03-10', count: 12, updatedAt: 0 });
  });

  it('clamps impossible scores and ignores junk', () => {
    const data = sanitizeSyncData({
      scores: { words: { correct: 50, total: 10, streak: 7, bestStreak: 2, updatedAt: 5 }, verbs: 'junk' },
      daily: { day: 'yesterday', count: 3 },
    });
    expect(data.scores.words).toEqual({ correct: 10, total: 10, streak: 7, bestStreak: 7, updatedAt: 5 });
    expect(data.scores.verbs).toEqual(emptySyncData().scores.verbs);
    expect(data.daily).toEqual({ day: '', count: 0, updatedAt: 0 });
  });
});
