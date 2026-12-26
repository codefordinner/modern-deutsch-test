import { describe, expect, it } from 'vitest';
import { nextPronounCard, PRONOUN_CARDS, PRONOUN_CASE_GUIDANCE, pronounAnswerMatches, pronounCardsFor } from './pronouns';

describe('personal pronoun cards', () => {
  it('contains every personal pronoun in all four cases', () => {
    expect(PRONOUN_CARDS).toHaveLength(36);
    expect(PRONOUN_CARDS.find((card) => card.key === 'akkusativ:ich')?.answer).toBe('mich');
    expect(PRONOUN_CARDS.find((card) => card.key === 'dativ:ich')?.answer).toBe('mir');
    expect(PRONOUN_CARDS.find((card) => card.key === 'dativ:Sie')?.answer).toBe('Ihnen');
  });

  it('filters cards by case and avoids an immediate repeat', () => {
    const nominativ = pronounCardsFor('nominativ');
    expect(nominativ).toHaveLength(9);
    expect(nextPronounCard(nominativ, nominativ[0].key)?.key).not.toBe(nominativ[0].key);
    expect(nextPronounCard([], undefined)).toBeUndefined();
  });

  it('keeps the capitalization distinction between sie and formal Sie', () => {
    const formal = PRONOUN_CARDS.find((card) => card.key === 'dativ:Sie')!;
    const plural = PRONOUN_CARDS.find((card) => card.key === 'dativ:sie-pl')!;
    expect(pronounAnswerMatches(formal, 'Ihnen')).toBe(true);
    expect(pronounAnswerMatches(formal, 'ihnen')).toBe(false);
    expect(pronounAnswerMatches(plural, 'IHNEN')).toBe(true);
  });

  it('explains the question and gives an example for every case', () => {
    expect(PRONOUN_CASE_GUIDANCE.nominativ.question).toContain('Wer?');
    expect(PRONOUN_CASE_GUIDANCE.akkusativ.exampleDe).toBe('Er sieht mich.');
    expect(PRONOUN_CASE_GUIDANCE.dativ.exampleDe).toBe('Sie hilft mir.');
    expect(PRONOUN_CASE_GUIDANCE.genitiv.question).toContain('Wessen?');
  });
});
