import type { Word } from '../types';
import type { ListeningPassage } from '../api/listening';
import type { ListeningProgress } from './listening';
import { listeningCompletion } from './listening';
import { isArticleNoun, articleSrsKey } from './articles';
import { isVerb } from './partOfSpeech';
import { PRONOUN_CARDS } from './pronouns';
import { sanitizeSRSMap, type SRSMap } from './srs';
import { buildVerbCards } from './verbCards';
import { buildWordCards } from './wordCards';

export const MASTERY_SECTORS = [
  { id: 'words', label: 'Слова' },
  { id: 'articles', label: 'Артикли' },
  { id: 'verbs', label: 'Глаголы' },
  { id: 'pronouns', label: 'Местоимения' },
  { id: 'pictures', label: 'Описание картинки' },
  { id: 'listening', label: 'Аудирование' },
] as const;

export type MasterySectorId = (typeof MASTERY_SECTORS)[number]['id'];
export interface MasterySector {
  id: MasterySectorId;
  label: string;
  completed: number;
  total: number;
}

export type MasterySrs = Record<'words' | 'articles' | 'verbs' | 'pronouns', SRSMap>;

/** Counts unique, currently available cards; the user's selected modes do not change the denominator. */
export function countMasteredCards(keys: readonly string[], state: SRSMap): number {
  return [...new Set(keys)].filter((key) => (state[key]?.box ?? 1) >= 3).length;
}

/** Visible area starts growing immediately; the square-root scale emphasizes early progress. */
export function masteryRadius(completed: number, total: number, inner = 52, outer = 158): number {
  if (total <= 0 || completed <= 0) return inner;
  const fraction = Math.min(1, Math.max(0, completed / total));
  return inner + (outer - inner) * (0.18 + 0.82 * Math.sqrt(fraction));
}

/** Keep small but nonzero progress visible without rounding unfinished work up to 100%. */
export function formatMasteryPercent(completed: number, total: number): string {
  if (total <= 0) return '—';
  if (completed <= 0) return '0%';
  if (completed >= total) return '100%';
  const percent = completed / total * 100;
  if (percent < 0.1) return '<0,1%';
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(Math.min(99.9, percent))}%`;
}

export function buildMasterySectors(
  words: Word[],
  states: MasterySrs,
  pictureIds: readonly string[],
  completedPictureIds: readonly string[],
  passages: readonly ListeningPassage[],
  listening: Record<string, ListeningProgress>,
): MasterySector[] {
  const wordFilters = { selectedCats: ['all'], enableBase: true, enablePlural: true, enableFeminine: true };
  const wordKeys = [
    ...buildWordCards(words, { ...wordFilters, directionMode: 'mixed' }),
    ...buildWordCards(words, { ...wordFilters, directionMode: 'de_to_ru_audio' }),
  ].map((card) => card.key);
  const articleKeys = words.filter(isArticleNoun).map((word) => articleSrsKey(word.id));
  const verbKeys = buildVerbCards(words.filter(isVerb)).map((card) => card.key);
  const pronounKeys = PRONOUN_CARDS.map((card) => card.key);
  const pictures = new Set(pictureIds);
  const completedPictures = new Set(completedPictureIds.filter((id) => pictures.has(id)));
  const completedPassages = passages.filter((passage) =>
    listeningCompletion(listening[passage.id], passage.questionIds ?? []).status === 'completed').length;
  const counts: Record<MasterySectorId, { keys?: string[]; state?: SRSMap; completed?: number; total?: number }> = {
    words: { keys: wordKeys, state: states.words },
    articles: { keys: articleKeys, state: states.articles },
    verbs: { keys: verbKeys, state: states.verbs },
    pronouns: { keys: pronounKeys, state: states.pronouns },
    pictures: { completed: completedPictures.size, total: pictures.size },
    listening: { completed: completedPassages, total: passages.length },
  };
  return MASTERY_SECTORS.map(({ id, label }) => {
    const { keys, state, completed, total } = counts[id];
    const uniqueKeys = keys ? [...new Set(keys)] : [];
    return { id, label, completed: state ? countMasteredCards(uniqueKeys, state) : (completed ?? 0), total: keys ? uniqueKeys.length : (total ?? 0) };
  });
}

export function readMasterySrs(): MasterySrs {
  const read = (key: string) => {
    try { return sanitizeSRSMap(JSON.parse(localStorage.getItem(`${key}_srs_state`) ?? '{}')); }
    catch { return {}; }
  };
  return { words: read('words'), articles: read('articles'), verbs: read('verbs'), pronouns: read('pronouns') };
}
