import { DEFAULT_NUMBER_CATEGORIES } from "../numberCategories.js";
import { RESET_TRAINERS, SCORE_TRAINERS, SRS_TRAINERS } from "../trainers.js";
import type { SharedDaily, SharedScore, SharedSyncData } from "./types.js";

export function emptyScore(): SharedScore {
  return { correct: 0, total: 0, streak: 0, bestStreak: 0, updatedAt: 0 };
}

export function emptyDaily(): SharedDaily {
  return { day: "", count: 0, updatedAt: 0 };
}

function perTrainer<K extends string, V>(ids: readonly K[], create: () => V): Record<K, V> {
  return Object.fromEntries(ids.map((id) => [id, create()])) as Record<K, V>;
}

export function emptySyncData(): SharedSyncData {
  return {
    srs: perTrainer(SRS_TRAINERS, () => ({})),
    resetAt: perTrainer(RESET_TRAINERS, () => 0),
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
        srs: { ...perTrainer(SRS_TRAINERS, () => true), dueOnly: false },
      },
    },
    scores: perTrainer(SCORE_TRAINERS, emptyScore),
    daily: emptyDaily(),
    onboardingSeen: false,
    listening: {},
  };
}
