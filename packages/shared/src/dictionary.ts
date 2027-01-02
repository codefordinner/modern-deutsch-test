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
