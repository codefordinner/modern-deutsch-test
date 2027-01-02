// Preserve the resetAt key order of existing snapshots. Scores carry their own timestamps.
type Trainer = {
  id: string;
  scored: boolean;
  analytics: boolean;
  mastery: boolean;
} & ({ srs: true; resetOrder: number } | { srs: false; resetOrder?: number });

export const TRAINERS = Object.freeze([
  { id: "numbers",   scored: true,  analytics: true, mastery: false, srs: false },
  { id: "words",     scored: true,  analytics: true, mastery: true,  srs: true, resetOrder: 1 },
  { id: "articles",  scored: true,  analytics: true, mastery: true,  srs: true, resetOrder: 3 },
  { id: "verbs",     scored: true,  analytics: true, mastery: true,  srs: true, resetOrder: 2 },
  { id: "time",      scored: false, analytics: true, mastery: false, srs: false },
  { id: "pictures",  scored: false, analytics: true, mastery: true,  srs: false },
  { id: "pronouns",  scored: true,  analytics: true, mastery: true,  srs: true, resetOrder: 4 },
  { id: "listening", scored: true,  analytics: true, mastery: true,  srs: false, resetOrder: 5 },
] as const satisfies readonly Trainer[]);
export type TrainerId = (typeof TRAINERS)[number]["id"];

const resettable = TRAINERS.filter((trainer) => "resetOrder" in trainer)
  .sort((a, b) => a.resetOrder - b.resetOrder);
export const RESET_TRAINERS = Object.freeze(resettable.map((trainer) => trainer.id));
export type ResetTrainer = (typeof RESET_TRAINERS)[number];

export const SRS_TRAINERS = Object.freeze(
  resettable.filter((trainer) => trainer.srs).map((trainer) => trainer.id),
);
export type SrsTrainer = (typeof SRS_TRAINERS)[number];

export const SCORE_TRAINERS = Object.freeze(
  TRAINERS.filter((trainer) => trainer.scored).map((trainer) => trainer.id),
);
export type ScoreTrainer = (typeof SCORE_TRAINERS)[number];

export const ANALYTICS_TRAINER_TYPES = Object.freeze([
  ...TRAINERS.filter((trainer) => trainer.analytics).map((trainer) => trainer.id),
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
