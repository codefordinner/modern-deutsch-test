import { sanitizeNumberCategories } from "../numberCategories.js";
import type { SharedSyncSettings, SharedTrainerPrefs } from "./types.js";
import { count, isRecord } from "./validation.js";

const categoryList = (value: unknown, fallback: string[]): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string" && item.length <= 200)
        .slice(0, 1000)
    : fallback;

function select<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((option) => option === value) ?? fallback;
}

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === "boolean" ? value : fallback;

function sanitizeTrainerPrefs(raw: unknown, defaults: SharedTrainerPrefs): SharedTrainerPrefs {
  if (!isRecord(raw)) return defaults;
  const words = isRecord(raw.words) ? raw.words : {};
  const numbers = isRecord(raw.numbers) ? raw.numbers : {};
  const verbs = isRecord(raw.verbs) ? raw.verbs : {};
  const time = isRecord(raw.time) ? raw.time : {};
  const pronouns = isRecord(raw.pronouns) ? raw.pronouns : {};
  const srs = isRecord(raw.srs) ? raw.srs : {};
  return {
    syncCategories: bool(raw.syncCategories, defaults.syncCategories),
    words: {
      directionMode: select(
        words.directionMode,
        ["ru_to_de", "de_to_ru", "mixed", "de_to_ru_audio"],
        defaults.words.directionMode,
      ),
      requireArticle: bool(words.requireArticle, defaults.words.requireArticle),
      enableBase: bool(words.enableBase, defaults.words.enableBase),
      enablePlural: bool(words.enablePlural, defaults.words.enablePlural),
      enableFeminine: bool(words.enableFeminine, defaults.words.enableFeminine),
    },
    numbers: {
      directionMode: select(
        numbers.directionMode,
        ["de_to_num", "num_to_de", "mixed"],
        defaults.numbers.directionMode,
      ),
      range: { selected: sanitizeNumberCategories(numbers.range) },
    },
    verbs: {
      mode: select(
        verbs.mode,
        ["praesens", "stammformen", "multiple_choice", "required_case"],
        defaults.verbs.mode,
      ),
      praesensSubMode: select(
        verbs.praesensSubMode,
        ["praesens", "form_to_infinitive", "both"],
        defaults.verbs.praesensSubMode,
      ),
    },
    time: {
      displayMode: select(time.displayMode, ["analog", "digital", "both"], defaults.time.displayMode),
      stepMode: select(time.stepMode, ["any", "5min"], defaults.time.stepMode),
    },
    pronouns: {
      caseMode: select(
        pronouns.caseMode,
        ["mixed", "nominativ", "akkusativ", "dativ", "genitiv"],
        defaults.pronouns.caseMode,
      ),
    },
    srs: {
      words: bool(srs.words, defaults.srs.words),
      verbs: bool(srs.verbs, defaults.srs.verbs),
      articles: bool(srs.articles, defaults.srs.articles),
      pronouns: bool(srs.pronouns, defaults.srs.pronouns),
      dueOnly: bool(srs.dueOnly, defaults.srs.dueOnly),
    },
  };
}

export function sanitizeSettings(raw: unknown, defaults: SharedSyncSettings): SharedSyncSettings {
  const settings = isRecord(raw) ? raw : {};
  return {
    dailyGoal: Math.min(1000, count(settings.dailyGoal)),
    wordsCategories: categoryList(settings.wordsCategories, defaults.wordsCategories),
    verbsCategories: categoryList(settings.verbsCategories, defaults.verbsCategories),
    articlesCategories: categoryList(settings.articlesCategories, defaults.articlesCategories),
    updatedAt: count(settings.updatedAt),
    trainerPrefs: sanitizeTrainerPrefs(settings.trainerPrefs, defaults.trainerPrefs),
    // Snapshots that predate trainerPrefs have no reliable trainer-preference timestamp.
    trainerPrefsUpdatedAt:
      settings.trainerPrefsUpdatedAt === undefined
        ? isRecord(settings.trainerPrefs)
          ? count(settings.updatedAt)
          : 0
        : count(settings.trainerPrefsUpdatedAt),
  };
}

export function mergeSettings(a: SharedSyncSettings, b: SharedSyncSettings): SharedSyncSettings {
  const latest = a.updatedAt >= b.updatedAt ? a : b;
  const prefs = a.trainerPrefsUpdatedAt >= b.trainerPrefsUpdatedAt ? a : b;
  return {
    ...latest,
    trainerPrefs: prefs.trainerPrefs,
    trainerPrefsUpdatedAt: Math.max(a.trainerPrefsUpdatedAt, b.trainerPrefsUpdatedAt),
  };
}
