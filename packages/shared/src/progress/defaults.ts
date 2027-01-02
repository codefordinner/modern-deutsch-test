import { DEFAULT_NUMBER_CATEGORIES } from "../numberCategories.js";
import type { SharedDaily, SharedScore, SharedSyncData } from "./types.js";

export function emptyScore(): SharedScore {
  return { correct: 0, total: 0, streak: 0, bestStreak: 0, updatedAt: 0 };
}

export function emptyDaily(): SharedDaily {
  return { day: "", count: 0, updatedAt: 0 };
}

export function emptySyncData(): SharedSyncData {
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
    daily: emptyDaily(),
    onboardingSeen: false,
    listening: {},
  };
}
