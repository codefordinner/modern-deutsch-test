import type { NumberCategoryId } from "../numberCategories.js";
import type { ResetTrainer, ScoreTrainer, SrsTrainer } from "../trainers.js";

export interface SharedScore {
  correct: number;
  total: number;
  streak: number;
  bestStreak: number;
  /** Last score change in milliseconds. */
  updatedAt: number;
}

export interface SharedRecord {
  box: number;
  streak: number;
  mistakes: number;
  lastReviewed: string;
  nextReview: string;
  /** Local day YYYY-MM-DD of the last promotion. */
  promotedOn?: string;
}

export type SharedSrsMap = Record<string, SharedRecord>;

/** An empty local day with a positive timestamp marks an admin reset. */
export interface SharedDaily {
  day: string;
  count: number;
  updatedAt: number;
}

export interface SharedListeningProgress {
  listened: boolean;
  answeredIds: string[];
  correctIds?: string[];
  updatedAt?: number;
  resetAt?: number;
}

export interface SharedTrainerPrefs {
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

export interface SharedSyncSettings {
  dailyGoal: number;
  wordsCategories: string[];
  verbsCategories: string[];
  articlesCategories: string[];
  updatedAt: number;
  trainerPrefsUpdatedAt: number;
  trainerPrefs: SharedTrainerPrefs;
}

export interface SharedSyncData {
  srs: Record<SrsTrainer, SharedSrsMap>;
  /** Last reset in milliseconds per trainer, or zero if never reset. */
  resetAt: Record<ResetTrainer, number>;
  settings: SharedSyncSettings;
  scores: Record<ScoreTrainer, SharedScore>;
  daily: SharedDaily;
  onboardingSeen: boolean;
  listening: Record<string, SharedListeningProgress>;
}

export interface LearnerSrsSyncResponse {
  data: SharedSyncData;
  revision: number;
  removedWordIds: string[];
}
