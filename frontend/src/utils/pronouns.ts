import { answersMatch, currentMatchOptions } from './answerMatch';

export const PRONOUN_CASES = ['nominativ', 'akkusativ', 'dativ', 'genitiv'] as const;
export type PronounCase = (typeof PRONOUN_CASES)[number];
export type PronounCaseMode = 'mixed' | PronounCase;

export const PRONOUN_CASE_LABELS: Record<PronounCase, string> = {
  nominativ: 'Nominativ',
  akkusativ: 'Akkusativ',
  dativ: 'Dativ',
  genitiv: 'Genitiv',
};

export const PRONOUN_CASE_GUIDANCE: Record<PronounCase, { question: string; exampleDe: string; exampleRu: string }> = {
  nominativ: { question: 'Wer? / Was? — Кто? / Что?', exampleDe: 'Ich lerne.', exampleRu: 'Я учусь.' },
  akkusativ: { question: 'Wen? / Was? — Кого? / Что?', exampleDe: 'Er sieht mich.', exampleRu: 'Он видит меня.' },
  dativ: { question: 'Wem? — Кому? / Чему?', exampleDe: 'Sie hilft mir.', exampleRu: 'Она помогает мне.' },
  genitiv: { question: 'Wessen? — Чей? / Чья? / Чьё? / Чьи?', exampleDe: 'Er gedachte meiner.', exampleRu: 'Он помянул меня.' },
};

export interface PronounCard {
  key: string;
  case: PronounCase;
  hint: string;
  answer: string;
}

const PERSONS = [
  { id: 'ich', hint: 'я', forms: { nominativ: 'ich', akkusativ: 'mich', dativ: 'mir', genitiv: 'meiner' } },
  { id: 'du', hint: 'ты', forms: { nominativ: 'du', akkusativ: 'dich', dativ: 'dir', genitiv: 'deiner' } },
  { id: 'er', hint: 'он', forms: { nominativ: 'er', akkusativ: 'ihn', dativ: 'ihm', genitiv: 'seiner' } },
  { id: 'sie-f', hint: 'она', forms: { nominativ: 'sie', akkusativ: 'sie', dativ: 'ihr', genitiv: 'ihrer' } },
  { id: 'es', hint: 'оно', forms: { nominativ: 'es', akkusativ: 'es', dativ: 'ihm', genitiv: 'seiner' } },
  { id: 'wir', hint: 'мы', forms: { nominativ: 'wir', akkusativ: 'uns', dativ: 'uns', genitiv: 'unser' } },
  { id: 'ihr', hint: 'вы (мн.ч.)', forms: { nominativ: 'ihr', akkusativ: 'euch', dativ: 'euch', genitiv: 'euer' } },
  { id: 'sie-pl', hint: 'они', forms: { nominativ: 'sie', akkusativ: 'sie', dativ: 'ihnen', genitiv: 'ihrer' } },
  { id: 'Sie', hint: 'Вы (вежливо)', forms: { nominativ: 'Sie', akkusativ: 'Sie', dativ: 'Ihnen', genitiv: 'Ihrer' } },
] as const;

export const PRONOUN_CARDS: readonly PronounCard[] = PRONOUN_CASES.flatMap((caseName) =>
  PERSONS.map((person) => ({
    key: `${caseName}:${person.id}`,
    case: caseName,
    hint: person.hint,
    answer: person.forms[caseName],
  })),
);

export function pronounCardsFor(mode: PronounCaseMode): PronounCard[] {
  return mode === 'mixed' ? [...PRONOUN_CARDS] : PRONOUN_CARDS.filter((card) => card.case === mode);
}

export function pronounAnswerMatches(card: PronounCard, answer: string): boolean {
  // Capitalization is grammatical here: sie (they) and Sie (formal you) differ.
  if (card.key.endsWith(':Sie')) return answer.trim() === card.answer;
  return answersMatch(answer, card.answer, currentMatchOptions());
}

export function nextPronounCard(cards: readonly PronounCard[], previousKey?: string): PronounCard | undefined {
  if (cards.length === 0) return undefined;
  const candidates = cards.length > 1 ? cards.filter((card) => card.key !== previousKey) : [...cards];
  return candidates[Math.floor(Math.random() * candidates.length)];
}

