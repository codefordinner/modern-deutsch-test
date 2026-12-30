import type { Word } from '../types';
import { shuffle } from './random';

const OPTION_COUNT = 4;

// These two deliberately incorrect forms for gehen were supplied for this exercise.
// Other verbs need their own manually checked distractors in the dictionary.
const BUILTIN_DISTRACTORS: Record<string, readonly string[]> = {
  gehen: ['gegeht', 'gegingen'],
};

/** Do not fabricate German forms or draw obvious answers from unrelated verbs. */
export function verifiedPartizip2Distractors(verb: Word): string[] {
  const correct = verb.partizip2?.trim().toLocaleLowerCase('de');
  if (!correct) return [];
  const supplied = verb.partizip2Distractors?.length
    ? verb.partizip2Distractors
    : verb.de.trim().toLocaleLowerCase('de') === 'gehen' && correct === 'gegangen'
      ? BUILTIN_DISTRACTORS.gehen
      : [];
  const seen = new Set([correct]);
  return supplied.flatMap((form) => {
    const value = form.trim();
    const key = value.toLocaleLowerCase('de');
    if (!value || seen.has(key)) return [];
    seen.add(key);
    return [value];
  });
}

export function buildPartizip2Options(verb: Word, count = OPTION_COUNT): string[] {
  const correct = verb.partizip2?.trim();
  if (!correct) return [];
  return shuffle([correct, ...verifiedPartizip2Distractors(verb).slice(0, Math.max(0, count - 1))]);
}
