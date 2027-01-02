export { joinPcmWav } from './listeningAudio.js';

export const SRS_TRAINERS = Object.freeze([
  "words",
  "verbs",
  "articles",
  "pronouns",
] as const);
export const SCORE_TRAINERS = Object.freeze([
  "numbers",
  "words",
  "articles",
  "verbs",
  "pronouns",
  "listening",
] as const);
export const NUMBER_CATEGORIES = Object.freeze([
  { id: "0-12", min: 0, max: 12 },
  { id: "13-20", min: 13, max: 20 },
  { id: "21-99", min: 21, max: 99 },
  { id: "100-999", min: 100, max: 999 },
  { id: "999-100000", min: 999, max: 100_000 },
] as const);
export type NumberCategoryId = (typeof NUMBER_CATEGORIES)[number]["id"];
export const DEFAULT_NUMBER_CATEGORIES: NumberCategoryId[] = ["0-12", "13-20", "21-99"];

export function sanitizeNumberCategories(raw: unknown): NumberCategoryId[] {
  const value = typeof raw === "object" && raw !== null ? raw as Record<string, unknown> : {};
  if (Array.isArray(value.selected)) {
    const selected = NUMBER_CATEGORIES.map(({ id }) => id).filter((id) => (value.selected as unknown[]).includes(id));
    return selected.length ? selected : [...DEFAULT_NUMBER_CATEGORIES];
  }
  const min = value.min;
  const max = value.max;
  if (typeof min === "number" && typeof max === "number"
    && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max > min && max <= 999_999_999) {
    const selected = NUMBER_CATEGORIES.filter((category) => category.min <= max && category.max >= min).map(({ id }) => id);
    return selected.length ? selected : [...DEFAULT_NUMBER_CATEGORIES];
  }
  return [...DEFAULT_NUMBER_CATEGORIES];
}
export const ANALYTICS_TRAINER_TYPES = Object.freeze([
  "numbers",
  "words",
  "articles",
  "verbs",
  "time",
  "pictures",
  "pronouns",
  "listening",
  "admin",
] as const);
export const DEFAULT_SRS_WEIGHTS = Object.freeze([60, 15, 10, 5, 10] as const);
export const SRS_BOX_COUNT = 5;
export const MAX_BOX_WEIGHT = 1000;
export const PARTS_OF_SPEECH = Object.freeze([
  "noun",
  "verb",
  "adjective",
  "adverb",
  "other",
] as const);
export type SharedPartOfSpeech = (typeof PARTS_OF_SPEECH)[number];
export const REQUIRED_CASES = Object.freeze([
  "nominativ",
  "akkusativ",
  "dativ",
  "genitiv",
] as const);
export type SharedRequiredCase = (typeof REQUIRED_CASES)[number];
export interface SharedVerbComplement {
  id: string;
  target: string;
  grammaticalCase: SharedRequiredCase;
  preposition?: string | null;
}
export interface SharedVerbCaseModel {
  id: string;
  construction: string;
  exampleDe: string;
  exampleRu: string;
  complements: SharedVerbComplement[];
}

/** Match an entire target phrase at Unicode word boundaries, not inside another word. */
export function findCaseTarget(example: string, target: string): { index: number; length: number } | null {
  if (!target.trim()) return null;
  const escaped = target.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`, "iu").exec(example);
  return match ? { index: match.index, length: match[0].length } : null;
}
export const ADMIN_TABS = Object.freeze([
  "words",
  "categories",
  "import",
  "duplicates",
  "srs",
  "audio",
  "pictures",
  "listening",
  "ai-settings",
  "ai-logs",
  "analytics",
  "users",
] as const);
export type SharedAdminTab = (typeof ADMIN_TABS)[number];
export const WORD_TEXT_FIELDS = Object.freeze([
  "hint",
  "exampleDe",
  "exampleRu",
  "plural",
  "feminine",
  "praeteritum",
  "partizip2",
  "hilfsverb",
  "praesensIch",
  "praesensDu",
  "praesensErSieEs",
  "praesensWir",
  "praesensIhr",
  "praesensSie",
  "requiredCase",
] as const);

export interface SharedCategory {
  id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
  isBuiltin: boolean;
  parentId?: string | null;
  _count?: { words: number };
}
export interface SharedWord {
  id: string;
  de: string;
  ru: string;
  hint?: string | null;
  exampleDe?: string | null;
  exampleRu?: string | null;
  partOfSpeech?: SharedPartOfSpeech | null;
  plural?: string | null;
  feminine?: string | null;
  praeteritum?: string | null;
  partizip2?: string | null;
  partizip2Distractors?: string[];
  hilfsverb?: "haben" | "sein" | null;
  praesensIch?: string | null;
  praesensDu?: string | null;
  praesensErSieEs?: string | null;
  praesensWir?: string | null;
  praesensIhr?: string | null;
  praesensSie?: string | null;
  requiredCase?: SharedRequiredCase | null;
  caseModels?: SharedVerbCaseModel[];
  categoryId: string;
  category?: SharedCategory;
  categories?: SharedCategory[];
  categoryIds?: string[];
}
export interface SharedScore {
  correct: number;
  total: number;
  streak: number;
  bestStreak: number;
  updatedAt: number;
}
export interface SharedRecord {
  box: number;
  streak: number;
  mistakes: number;
  lastReviewed: string;
  nextReview: string;
  promotedOn?: string;
}
type SrsTrainer = (typeof SRS_TRAINERS)[number];
type ScoreTrainer = (typeof SCORE_TRAINERS)[number];
interface SharedTrainerPrefs {
  syncCategories: boolean;
  words: {
    directionMode: "ru_to_de" | "de_to_ru" | "mixed" | "de_to_ru_audio";
    requireArticle: boolean;
    enableBase: boolean;
    enablePlural: boolean;
    enableFeminine: boolean;
  };
  numbers: {
    directionMode: "de_to_num" | "num_to_de" | "mixed";
    range: { selected: NumberCategoryId[] };
  };
  verbs: {
    mode: "praesens" | "stammformen" | "multiple_choice" | "required_case";
    praesensSubMode: "praesens" | "form_to_infinitive" | "both";
  };
  time: {
    displayMode: "analog" | "digital" | "both";
    stepMode: "any" | "5min";
  };
  pronouns: {
    caseMode: "mixed" | "nominativ" | "akkusativ" | "dativ" | "genitiv";
  };
  srs: Record<SrsTrainer, boolean> & { dueOnly: boolean };
}
export interface SharedSyncData {
  srs: Record<SrsTrainer, Record<string, SharedRecord>>;
  resetAt: Record<SrsTrainer | "listening", number>;
  settings: {
    dailyGoal: number;
    wordsCategories: string[];
    verbsCategories: string[];
    articlesCategories: string[];
    updatedAt: number;
    trainerPrefsUpdatedAt: number;
    trainerPrefs: SharedTrainerPrefs;
  };
  scores: Record<ScoreTrainer, SharedScore>;
  daily: { day: string; count: number; updatedAt: number };
  onboardingSeen: boolean;
  listening: Record<string, { listened: boolean; answeredIds: string[]; correctIds?: string[]; updatedAt?: number; resetAt?: number }>;
}

export function sanitizeWeights(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== SRS_BOX_COUNT) return null;
  if (
    !raw.every(
      (value) =>
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= MAX_BOX_WEIGHT,
    )
  )
    return null;
  return raw.some((value) => value > 0) ? [...raw] : null;
}

export function emptySyncData(): SharedSyncData {
  const emptyScore = (): SharedScore => ({
    correct: 0,
    total: 0,
    streak: 0,
    bestStreak: 0,
    updatedAt: 0,
  });
  return {
    srs: { words: {}, verbs: {}, articles: {}, pronouns: {} },
    resetAt: { words: 0, verbs: 0, articles: 0, pronouns: 0, listening: 0 },
    settings: {
      dailyGoal: 20,
      wordsCategories: ["all"],
      verbsCategories: ["all"],
      articlesCategories: ["all"],
      updatedAt: 0,
      trainerPrefsUpdatedAt: 0,
      trainerPrefs: {
        syncCategories: false,
        words: {
          directionMode: "ru_to_de",
          requireArticle: true,
          enableBase: true,
          enablePlural: false,
          enableFeminine: false,
        },
        numbers: { directionMode: "num_to_de", range: { selected: [...DEFAULT_NUMBER_CATEGORIES] } },
        verbs: { mode: "stammformen", praesensSubMode: "both" },
        time: { displayMode: "analog", stepMode: "any" },
        pronouns: { caseMode: "mixed" },
        srs: { words: true, verbs: true, articles: true, pronouns: true, dueOnly: false },
      },
    },
    scores: {
      numbers: emptyScore(),
      words: emptyScore(),
      articles: emptyScore(),
      verbs: emptyScore(),
      pronouns: emptyScore(),
      listening: emptyScore(),
    },
    daily: { day: "", count: 0, updatedAt: 0 },
    onboardingSeen: false,
    listening: {},
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
const counter = (value: unknown): number =>
  Math.min(1_000_000_000, count(value));
const categoryList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter(
          (item): item is string =>
            typeof item === "string" && item.length <= 200,
        )
        .slice(0, 1000)
    : ["all"];
const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeRecord(raw: unknown): SharedRecord | null {
  if (
    !isRecord(raw) ||
    typeof raw.box !== "number" ||
    !Number.isFinite(raw.box) ||
    typeof raw.lastReviewed !== "string" ||
    Number.isNaN(Date.parse(raw.lastReviewed))
  )
    return null;
  const record: SharedRecord = {
    box: Math.min(5, Math.max(1, Math.round(raw.box))),
    streak: count(raw.streak),
    mistakes: count(raw.mistakes),
    lastReviewed: raw.lastReviewed,
    nextReview:
      typeof raw.nextReview === "string" &&
      !Number.isNaN(Date.parse(raw.nextReview))
        ? raw.nextReview
        : raw.lastReviewed,
  };
  if (
    typeof raw.promotedOn === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.promotedOn)
  )
    record.promotedOn = raw.promotedOn;
  return record;
}

function sanitizeScore(raw: unknown): SharedScore {
  if (!isRecord(raw))
    return { correct: 0, total: 0, streak: 0, bestStreak: 0, updatedAt: 0 };
  const total = counter(raw.total);
  const streak = counter(raw.streak);
  return {
    correct: Math.min(counter(raw.correct), total),
    total,
    streak,
    bestStreak: Math.max(counter(raw.bestStreak), streak),
    updatedAt: count(raw.updatedAt),
  };
}

export function sanitizeDaily(raw: unknown): SharedSyncData["daily"] {
  // An explicit reset has no calendar day, but its timestamp must survive sync.
  if (isRecord(raw) && raw.day === "" && raw.count === 0)
    return { day: "", count: 0, updatedAt: count(raw.updatedAt) };
  return isRecord(raw) &&
    typeof raw.day === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.day)
      ? { day: raw.day, count: counter(raw.count), updatedAt: count(raw.updatedAt) }
      : { day: "", count: 0, updatedAt: 0 };
}

export function sanitizeSyncData(raw: unknown): SharedSyncData {
  const result = emptySyncData();
  if (!isRecord(raw)) return result;
  const srs = isRecord(raw.srs) ? raw.srs : {};
  const resetAt = isRecord(raw.resetAt) ? raw.resetAt : {};
  const settings = isRecord(raw.settings) ? raw.settings : {};
  const scores = isRecord(raw.scores) ? raw.scores : {};
  result.settings = {
    dailyGoal: Math.min(1000, count(settings.dailyGoal)),
    wordsCategories: categoryList(settings.wordsCategories),
    verbsCategories: categoryList(settings.verbsCategories),
    articlesCategories: categoryList(settings.articlesCategories),
    updatedAt: count(settings.updatedAt),
    trainerPrefs: sanitizeTrainerPrefs(settings.trainerPrefs),
    // Snapshots that predate trainerPrefs have no reliable trainer-preference timestamp.
    trainerPrefsUpdatedAt:
      settings.trainerPrefsUpdatedAt === undefined
        ? isRecord(settings.trainerPrefs)
          ? count(settings.updatedAt)
          : 0
        : count(settings.trainerPrefsUpdatedAt),
  };
  for (const trainer of SCORE_TRAINERS)
    result.scores[trainer] = sanitizeScore(scores[trainer]);
  result.daily = sanitizeDaily(raw.daily);
  result.onboardingSeen = raw.onboardingSeen === true;
  if (isRecord(raw.listening)) {
    let accepted = 0;
    for (const [id, value] of Object.entries(raw.listening)) {
      if (accepted >= 1000 || forbiddenKeys.has(id) || !id || id.length > 200 || !isRecord(value)) continue;
      result.listening[id] = {
        listened: value.listened === true,
        answeredIds: Array.isArray(value.answeredIds)
          ? [...new Set(value.answeredIds.filter((answer): answer is string =>
            typeof answer === "string" && answer.length > 0 && answer.length <= 200 && !forbiddenKeys.has(answer)))].slice(0, 1000)
          : [],
        ...(Array.isArray(value.correctIds) ? { correctIds: [...new Set(value.correctIds.filter((answer): answer is string =>
          typeof answer === "string" && answer.length > 0 && answer.length <= 200 && !forbiddenKeys.has(answer)))].slice(0, 1000) } : {}),
        ...(count(value.updatedAt) > 0 ? { updatedAt: count(value.updatedAt) } : {}),
        ...(count(value.resetAt) > 0 ? { resetAt: count(value.resetAt) } : {}),
      };
      accepted++;
    }
  }
  result.resetAt.listening = count(resetAt.listening);
  for (const trainer of SRS_TRAINERS) {
    const reset = resetAt[trainer];
    result.resetAt[trainer] =
      typeof reset === "number" && Number.isFinite(reset) && reset > 0
        ? Math.floor(reset)
        : 0;
    const source = srs[trainer];
    if (!isRecord(source)) continue;
    let accepted = 0;
    for (const [key, value] of Object.entries(source)) {
      if (
        accepted >= 200_000 ||
        forbiddenKeys.has(key) ||
        key.length === 0 ||
        key.length > 200
      )
        continue;
      const record = sanitizeRecord(value);
      if (record) {
        result.srs[trainer][key] = record;
        accepted += 1;
      }
    }
  }
  return result;
}

function sanitizeTrainerPrefs(raw: unknown): SharedTrainerPrefs {
  const value = isRecord(raw) ? raw : {};
  const words = isRecord(value.words) ? value.words : {};
  const numbers = isRecord(value.numbers) ? value.numbers : {};
  const verbs = isRecord(value.verbs) ? value.verbs : {};
  const time = isRecord(value.time) ? value.time : {};
  const pronouns = isRecord(value.pronouns) ? value.pronouns : {};
  const srs = isRecord(value.srs) ? value.srs : {};
  const select = <T extends string>(
    rawValue: unknown,
    allowed: readonly T[],
    fallback: T,
  ): T =>
    typeof rawValue === "string" && allowed.includes(rawValue as T)
      ? (rawValue as T)
      : fallback;
  const bool = (rawValue: unknown, fallback: boolean): boolean =>
    typeof rawValue === "boolean" ? rawValue : fallback;
  return {
    syncCategories: bool(value.syncCategories, false),
    words: {
      directionMode: select(
        words.directionMode,
        ["ru_to_de", "de_to_ru", "mixed", "de_to_ru_audio"],
        "ru_to_de",
      ),
      requireArticle: bool(words.requireArticle, true),
      enableBase: bool(words.enableBase, true),
      enablePlural: bool(words.enablePlural, false),
      enableFeminine: bool(words.enableFeminine, false),
    },
    numbers: {
      directionMode: select(
        numbers.directionMode,
        ["de_to_num", "num_to_de", "mixed"],
        "num_to_de",
      ),
      range: { selected: sanitizeNumberCategories(numbers.range) },
    },
    verbs: {
      mode: select(
        verbs.mode,
        ["praesens", "stammformen", "multiple_choice", "required_case"],
        "stammformen",
      ),
      praesensSubMode: select(
        verbs.praesensSubMode,
        ["praesens", "form_to_infinitive", "both"],
        "both",
      ),
    },
    time: {
      displayMode: select(
        time.displayMode,
        ["analog", "digital", "both"],
        "analog",
      ),
      stepMode: select(time.stepMode, ["any", "5min"], "any"),
    },
    pronouns: {
      caseMode: select(
        pronouns.caseMode,
        ["mixed", "nominativ", "akkusativ", "dativ", "genitiv"],
        "mixed",
      ),
    },
    srs: {
      words: bool(srs.words, true),
      verbs: bool(srs.verbs, true),
      articles: bool(srs.articles, true),
      pronouns: bool(srs.pronouns, true),
      dueOnly: bool(srs.dueOnly, false),
    },
  };
}

const pickScore = (a: SharedScore, b: SharedScore): SharedScore =>
  a.updatedAt !== b.updatedAt
    ? { ...(a.updatedAt > b.updatedAt ? a : b) }
    : { ...(b.total > a.total ? b : a) };

export function isDailyReset(daily: SharedSyncData["daily"]): boolean {
  return daily.day === "" && daily.count === 0 && daily.updatedAt > 0;
}

export function mergeDaily(
  a: SharedSyncData["daily"],
  b: SharedSyncData["daily"],
): SharedSyncData["daily"] {
  if (a.updatedAt !== b.updatedAt) return { ...(a.updatedAt > b.updatedAt ? a : b) };
  if (isDailyReset(a)) return { ...a };
  if (isDailyReset(b)) return { ...b };
  if (a.day === b.day) return { ...a, count: Math.max(a.count, b.count) };
  return { ...(a.day > b.day ? a : b) };
}

export function mergeSyncData(
  a: SharedSyncData,
  b: SharedSyncData,
): SharedSyncData {
  const merged = emptySyncData();
  for (const trainer of SRS_TRAINERS) {
    const resetAt = Math.max(a.resetAt[trainer], b.resetAt[trainer]);
    merged.resetAt[trainer] = resetAt;
    for (const source of [a.srs[trainer], b.srs[trainer]])
      for (const [key, record] of Object.entries(source)) {
        const time = Date.parse(record.lastReviewed);
        if (resetAt > 0 && time <= resetAt) continue;
        const current = merged.srs[trainer][key];
        if (!current || time > Date.parse(current.lastReviewed))
          merged.srs[trainer][key] = record;
      }
  }
  const latestSettings =
    a.settings.updatedAt >= b.settings.updatedAt ? a.settings : b.settings;
  const latestTrainerPrefs =
    a.settings.trainerPrefsUpdatedAt >= b.settings.trainerPrefsUpdatedAt
      ? a.settings
      : b.settings;
  merged.settings = {
    ...latestSettings,
    trainerPrefs: latestTrainerPrefs.trainerPrefs,
    trainerPrefsUpdatedAt: Math.max(
      a.settings.trainerPrefsUpdatedAt,
      b.settings.trainerPrefsUpdatedAt,
    ),
  };
  for (const trainer of SCORE_TRAINERS)
    merged.scores[trainer] = pickScore(a.scores[trainer], b.scores[trainer]);
  merged.daily = mergeDaily(a.daily, b.daily);
  merged.onboardingSeen = a.onboardingSeen || b.onboardingSeen;
  merged.resetAt.listening = Math.max(a.resetAt.listening, b.resetAt.listening);
  for (const id of new Set([...Object.keys(a.listening), ...Object.keys(b.listening)])) {
    const first = a.listening[id];
    const second = b.listening[id];
    const resetAt = Math.max(first?.resetAt ?? 0, second?.resetAt ?? 0, merged.resetAt.listening);
    if (merged.resetAt.listening > 0 && resetAt === merged.resetAt.listening &&
      Math.max(first?.updatedAt ?? 0, second?.updatedAt ?? 0) <= resetAt) continue;
    const newer = [first, second].filter((entry) =>
      entry !== undefined && (resetAt === 0 || (entry.updatedAt ?? 0) > resetAt));
    merged.listening[id] = {
      listened: newer.some((entry) => entry?.listened),
      answeredIds: [...new Set(newer.flatMap((entry) => entry?.answeredIds ?? []))],
      ...(newer.some((entry) => entry?.correctIds !== undefined)
        ? { correctIds: [...new Set(newer.flatMap((entry) => entry?.correctIds ?? []))] } : {}),
      ...(Math.max(first?.resetAt ?? 0, second?.resetAt ?? 0) > 0
        ? { resetAt: Math.max(first?.resetAt ?? 0, second?.resetAt ?? 0) } : {}),
      ...(Math.max(first?.updatedAt ?? 0, second?.updatedAt ?? 0) > 0
        ? { updatedAt: Math.max(first?.updatedAt ?? 0, second?.updatedAt ?? 0) } : {}),
    };
  }
  return merged;
}
