export const SRS_TRAINERS = Object.freeze([
  "words",
  "verbs",
  "articles",
  "pronouns",
] as const);
export type SrsTrainer = (typeof SRS_TRAINERS)[number];

export const SCORE_TRAINERS = Object.freeze([
  "numbers",
  "words",
  "articles",
  "verbs",
  "pronouns",
  "listening",
] as const);
export type ScoreTrainer = (typeof SCORE_TRAINERS)[number];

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
