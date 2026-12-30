import type { SyncSettings, SrsTrainer } from '../types';

const ACCOUNT_KEYS = [
  'words_settings', 'articles_category', 'verbs_category', 'categories_sync', 'numbers_direction', 'numbers_range',
  'verbs_mode', 'verbs_praesens_submode', 'time_display_mode', 'time_step_mode',
  'words_use_srs', 'verbs_use_srs', 'articles_use_srs', 'pronouns_use_srs', 'pronouns_case_mode',
] as const;
const deviceSettings = new Map<string, unknown>();

export function readDeviceSetting<T>(key: string, fallback: T, sanitize: (raw: unknown) => T): T {
  if (deviceSettings.has(key)) return deviceSettings.get(key) as T;
  try {
    const stored = localStorage.getItem(key);
    const value = stored === null ? fallback : sanitize(JSON.parse(stored));
    deviceSettings.set(key, value);
    return value;
  } catch {
    return fallback;
  }
}

export function writeDeviceSetting(key: string, value: unknown): void {
  deviceSettings.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The in-memory setting remains usable when browser storage is unavailable.
  }
}

export function refreshDeviceSetting<T>(key: string, fallback: T, sanitize: (raw: unknown) => T): T {
  deviceSettings.delete(key);
  return readDeviceSetting(key, fallback, sanitize);
}

let settings: SyncSettings | null = null;
let settingsUserId: string | null = null;
let lastSettingsTimestamp = 0;

function nextSettingsTimestamp(current: SyncSettings): number {
  // Keep account changes newer than the sync cursor even when both happen in one millisecond.
  const timestamp = Math.max(Date.now(), current.updatedAt, current.trainerPrefsUpdatedAt, lastSettingsTimestamp) + 1;
  lastSettingsTimestamp = timestamp;
  return timestamp;
}

export const hasAccountTrainerSettings = (): boolean => settings !== null;
export const getAccountTrainerSettings = (): SyncSettings | null => settings;

export function getAccountSettingValue(key: string): unknown {
  if (!settings) return undefined;
  const prefs = settings.trainerPrefs;
  switch (key) {
    case 'words_settings':
      return {
        ...prefs.words,
        selectedCats: settings.wordsCategories,
      };
    case 'articles_category': return settings.articlesCategories;
    case 'verbs_category': return settings.verbsCategories;
    case 'categories_sync': return prefs.syncCategories;
    case 'numbers_direction': return prefs.numbers.directionMode;
    case 'numbers_range': return prefs.numbers.range;
    case 'verbs_mode': return prefs.verbs.mode;
    case 'verbs_praesens_submode': return prefs.verbs.praesensSubMode;
    case 'time_display_mode': return prefs.time.displayMode;
    case 'time_step_mode': return prefs.time.stepMode;
    case 'words_use_srs': return prefs.srs.words;
    case 'verbs_use_srs': return prefs.srs.verbs;
    case 'articles_use_srs': return prefs.srs.articles;
    case 'pronouns_use_srs': return prefs.srs.pronouns;
    case 'pronouns_case_mode': return prefs.pronouns.caseMode;
    default: return undefined;
  }
}

export function setAccountTrainerSettings(next: SyncSettings, userId: string): void {
  settings = next;
  settingsUserId = userId;
  lastSettingsTimestamp = Math.max(lastSettingsTimestamp, next.updatedAt, next.trainerPrefsUpdatedAt);
  window.dispatchEvent(new CustomEvent('app-storage-updated', {
    detail: { keys: [...ACCOUNT_KEYS] },
  }));
}

export function clearAccountTrainerSettings(userId?: string): void {
  if (!settings || (userId && settingsUserId !== userId)) return;
  settings = null;
  settingsUserId = null;
  window.dispatchEvent(new CustomEvent('app-storage-updated', {
    detail: { keys: [...ACCOUNT_KEYS] },
  }));
}

export function updateAccountDueOnly(value: boolean): void {
  if (!settings || settings.trainerPrefs.srs.dueOnly === value) return;
  const timestamp = nextSettingsTimestamp(settings);
  settings = {
    ...settings,
    trainerPrefsUpdatedAt: timestamp,
    trainerPrefs: {
      ...settings.trainerPrefs,
      srs: { ...settings.trainerPrefs.srs, dueOnly: value },
    },
  };
}

export function updateAccountDailyGoal(value: number): void {
  if (!settings || settings.dailyGoal === value) return;
  const timestamp = nextSettingsTimestamp(settings);
  settings = { ...settings, dailyGoal: value, updatedAt: timestamp };
}

export function updateAccountSetting(key: string, value: unknown): void {
  if (!settings) return;
  const original = settings;
  const prefs = settings.trainerPrefs;
  let next = settings;
  let changedKeys = [key];
  switch (key) {
    case 'words_settings': {
      const raw = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
      next = { ...next, trainerPrefs: { ...prefs, words: {
        directionMode: raw.directionMode as typeof prefs.words.directionMode,
        requireArticle: raw.requireArticle as boolean,
        enableBase: raw.enableBase as boolean,
        enablePlural: raw.enablePlural as boolean,
        enableFeminine: raw.enableFeminine as boolean,
      } } };
      if (Array.isArray(raw.selectedCats)) next = { ...next, wordsCategories: raw.selectedCats.filter((item): item is string => typeof item === 'string') };
      break;
    }
    case 'articles_category':
      if (Array.isArray(value)) next = { ...next, articlesCategories: value.filter((item): item is string => typeof item === 'string') };
      break;
    case 'verbs_category':
      if (Array.isArray(value)) next = { ...next, verbsCategories: value.filter((item): item is string => typeof item === 'string') };
      break;
    case 'categories_sync':
      next = { ...next, trainerPrefs: { ...prefs, syncCategories: value === true } };
      break;
    case 'numbers_direction': next = { ...next, trainerPrefs: { ...prefs, numbers: { ...prefs.numbers, directionMode: value as typeof prefs.numbers.directionMode } } }; break;
    case 'numbers_range': next = { ...next, trainerPrefs: { ...prefs, numbers: { ...prefs.numbers, range: value as typeof prefs.numbers.range } } }; break;
    case 'verbs_mode': next = { ...next, trainerPrefs: { ...prefs, verbs: { ...prefs.verbs, mode: value as typeof prefs.verbs.mode } } }; break;
    case 'verbs_praesens_submode': next = { ...next, trainerPrefs: { ...prefs, verbs: { ...prefs.verbs, praesensSubMode: value as typeof prefs.verbs.praesensSubMode } } }; break;
    case 'time_display_mode': next = { ...next, trainerPrefs: { ...prefs, time: { ...prefs.time, displayMode: value as typeof prefs.time.displayMode } } }; break;
    case 'time_step_mode': next = { ...next, trainerPrefs: { ...prefs, time: { ...prefs.time, stepMode: value as typeof prefs.time.stepMode } } }; break;
    case 'pronouns_case_mode': next = { ...next, trainerPrefs: { ...prefs, pronouns: { caseMode: value as typeof prefs.pronouns.caseMode } } }; break;
    case 'words_use_srs':
    case 'verbs_use_srs':
    case 'articles_use_srs':
    case 'pronouns_use_srs': {
      const trainer = key.replace('_use_srs', '') as SrsTrainer;
      next = { ...next, trainerPrefs: { ...prefs, srs: { ...prefs.srs, [trainer]: value === true } } };
      break;
    }
    default: return;
  }
  const categoriesChanged = key !== 'words_settings'
    || next.wordsCategories.length !== original.wordsCategories.length
    || next.wordsCategories.some((category, index) => category !== original.wordsCategories[index]);
  if (prefs.syncCategories && categoriesChanged && ['words_settings', 'articles_category', 'verbs_category'].includes(key)) {
    const categories = key === 'words_settings' ? next.wordsCategories
      : key === 'articles_category' ? next.articlesCategories : next.verbsCategories;
    next = { ...next, wordsCategories: categories, articlesCategories: categories, verbsCategories: categories };
    changedKeys = ['words_settings', 'articles_category', 'verbs_category'];
  }
  const trainerPrefsChanged = JSON.stringify(next.trainerPrefs) !== JSON.stringify(original.trainerPrefs);
  const profileChanged = next.wordsCategories.some((category, index) => category !== original.wordsCategories[index])
    || next.wordsCategories.length !== original.wordsCategories.length
    || next.verbsCategories.some((category, index) => category !== original.verbsCategories[index])
    || next.verbsCategories.length !== original.verbsCategories.length
    || next.articlesCategories.some((category, index) => category !== original.articlesCategories[index])
    || next.articlesCategories.length !== original.articlesCategories.length;
  if (!trainerPrefsChanged && !profileChanged) return;

  const timestamp = nextSettingsTimestamp(settings);
  settings = {
    ...next,
    ...(profileChanged ? { updatedAt: timestamp } : {}),
    ...(trainerPrefsChanged ? { trainerPrefsUpdatedAt: timestamp } : {}),
  };
  window.dispatchEvent(new CustomEvent('app-storage-updated', { detail: { keys: changedKeys } }));
}

export function updateAccountCategorySync(source: 'words' | 'verbs' | 'articles', enabled: boolean): void {
  if (!settings || settings.trainerPrefs.syncCategories === enabled) return;
  updateAccountSetting('categories_sync', enabled);
  if (enabled && settings) {
    const categories = settings[`${source}Categories`];
    const timestamp = nextSettingsTimestamp(settings);
    settings = {
      ...settings, wordsCategories: categories, verbsCategories: categories, articlesCategories: categories,
      updatedAt: timestamp,
    };
    window.dispatchEvent(new CustomEvent('app-storage-updated', {
      detail: { keys: ['words_settings', 'articles_category', 'verbs_category'] },
    }));
  }
}

export function clearLocalAccountSettings(): void {
  try {
    for (const key of ACCOUNT_KEYS) localStorage.removeItem(key);
  } catch {
    // The server profile remains authoritative when browser storage is unavailable.
  }
}
