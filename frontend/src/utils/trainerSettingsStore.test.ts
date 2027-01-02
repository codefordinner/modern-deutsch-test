import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptySyncData, SRS_TRAINERS } from './srsSyncData';
import { getAccountSettingValue, getAccountTrainerSettings, setAccountTrainerSettings, updateAccountCategorySync, updateAccountDailyGoal, updateAccountDueOnly, updateAccountSetting } from './trainerSettingsStore';

describe('account trainer settings store', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reads account preferences instead of local storage representations', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const settings = emptySyncData().settings;
    expect(settings.trainerPrefs.words).toMatchObject({
      enableBase: true,
      enablePlural: false,
      enableFeminine: false,
    });
    settings.wordsCategories = ['cat-1'];
    settings.verbsCategories = ['verb-cat-1'];
    settings.trainerPrefs.words.directionMode = 'de_to_ru';
    settings.trainerPrefs.numbers.range = { selected: ['13-20', '100-999'] };
    settings.trainerPrefs.srs.words = false;
    settings.trainerPrefs.srs.pronouns = false;
    setAccountTrainerSettings(settings, 'learner-1');

    expect(getAccountSettingValue('words_settings')).toMatchObject({
      directionMode: 'de_to_ru',
      selectedCats: ['cat-1'],
    });
    expect(getAccountSettingValue('verbs_category')).toEqual(['verb-cat-1']);
    expect(getAccountSettingValue('numbers_range')).toEqual({ selected: ['13-20', '100-999'] });
    expect(getAccountSettingValue('words_use_srs')).toBe(false);
    expect(getAccountSettingValue('pronouns_use_srs')).toBe(false);
    expect(settings.trainerPrefs.pronouns.caseMode).toBe('mixed');
    updateAccountSetting('pronouns_case_mode', 'dativ');
    expect(getAccountTrainerSettings()?.trainerPrefs.pronouns.caseMode).toBe('dativ');
    expect(getAccountSettingValue('pronouns_case_mode')).toBe('dativ');
  });

  it('only accepts SRS preferences for registered SRS trainers', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    setAccountTrainerSettings(emptySyncData().settings, 'learner-1');
    for (const trainer of SRS_TRAINERS) {
      const key = `${trainer}_use_srs`;
      expect(getAccountSettingValue(key)).toBe(true);
      updateAccountSetting(key, false);
      expect(getAccountSettingValue(key)).toBe(false);
    }
    const snapshot = getAccountTrainerSettings();
    updateAccountSetting('listening_use_srs', true);
    expect(getAccountSettingValue('listening_use_srs')).toBeUndefined();
    expect(getAccountTrainerSettings()).toBe(snapshot);
  });

  it('updates and timestamps account settings in memory', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const settings = emptySyncData().settings;
    setAccountTrainerSettings(settings, 'learner-1');
    const originalSettings = structuredClone(settings);
    updateAccountSetting('time_display_mode', 'digital');
    updateAccountSetting('verbs_praesens_submode', 'form_to_infinitive');
    updateAccountSetting('verbs_category', ['verbs-basic']);

    expect(settings).toEqual(originalSettings);
    expect(getAccountSettingValue('time_display_mode')).toBe('digital');
    expect(getAccountSettingValue('verbs_praesens_submode')).toBe('form_to_infinitive');
    expect(getAccountSettingValue('verbs_category')).toEqual(['verbs-basic']);
  });

  it('shares category selection from the trainer that enables sync and stops sharing when disabled', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const settings = emptySyncData().settings;
    settings.wordsCategories = ['words'];
    settings.verbsCategories = ['verbs'];
    settings.articlesCategories = ['articles'];
    setAccountTrainerSettings(settings, 'learner-1');

    updateAccountCategorySync('verbs', true);
    expect(getAccountSettingValue('categories_sync')).toBe(true);
    expect(getAccountTrainerSettings()).toMatchObject({
      wordsCategories: ['verbs'],
      verbsCategories: ['verbs'],
      articlesCategories: ['verbs'],
    });
    expect(getAccountTrainerSettings()?.updatedAt).toBeGreaterThan(settings.updatedAt);
    expect(getAccountTrainerSettings()?.trainerPrefsUpdatedAt).toBeGreaterThan(settings.trainerPrefsUpdatedAt);

    updateAccountSetting('words_settings', { ...getAccountSettingValue('words_settings') as object, selectedCats: [] });
    expect(getAccountSettingValue('verbs_category')).toEqual([]);
    expect(getAccountSettingValue('articles_category')).toEqual([]);

    updateAccountCategorySync('articles', false);
    updateAccountSetting('articles_category', ['article-only']);
    expect(getAccountSettingValue('words_settings')).toMatchObject({ selectedCats: [] });
    expect(getAccountSettingValue('verbs_category')).toEqual([]);
    expect(getAccountSettingValue('articles_category')).toEqual(['article-only']);
  });

  it('updates only the profile timestamp for a daily goal change', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const settings = emptySyncData().settings;
    settings.updatedAt = 1_000;
    settings.trainerPrefsUpdatedAt = 1_000;
    setAccountTrainerSettings(settings, 'learner-1');

    updateAccountDailyGoal(42);

    expect(settings.dailyGoal).toBe(20);
    expect(getAccountTrainerSettings()).toMatchObject({
      dailyGoal: 42,
    });
    expect(getAccountTrainerSettings()?.updatedAt).toBeGreaterThan(1_000);
    expect(getAccountTrainerSettings()?.trainerPrefsUpdatedAt).toBe(1_000);
  });

  it('updates only the trainer preference timestamp for due-only changes', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const settings = emptySyncData().settings;
    settings.updatedAt = 1_000;
    settings.trainerPrefsUpdatedAt = 1_000;
    setAccountTrainerSettings(settings, 'learner-1');

    updateAccountDueOnly(true);

    expect(getAccountTrainerSettings()?.updatedAt).toBe(1_000);
    expect(getAccountTrainerSettings()?.trainerPrefsUpdatedAt).toBeGreaterThan(1_000);
    expect(getAccountTrainerSettings()?.trainerPrefs.srs.dueOnly).toBe(true);
  });

  it('does not advance timestamps for unchanged preferences', () => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const settings = emptySyncData().settings;
    settings.updatedAt = 1_000;
    settings.trainerPrefsUpdatedAt = 1_000;
    setAccountTrainerSettings(settings, 'learner-1');

    updateAccountDailyGoal(settings.dailyGoal);
    updateAccountDueOnly(settings.trainerPrefs.srs.dueOnly);

    expect(getAccountTrainerSettings()).toMatchObject({
      updatedAt: 1_000,
      trainerPrefsUpdatedAt: 1_000,
    });
  });
});
