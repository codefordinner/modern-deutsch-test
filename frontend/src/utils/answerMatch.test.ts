import { describe, expect, it } from 'vitest';
import { answersMatch } from './answerMatch';

describe('answer punctuation', () => {
  it('accepts straight or curly apostrophes and an optional final period', () => {
    expect(answersMatch("Wie geht's?", 'Wie geht’s?')).toBe(true);
    expect(answersMatch('Guten Morgen.', 'Guten Morgen')).toBe(true);
    expect(answersMatch('Guten Morgen', 'Guten Morgen.')).toBe(true);
    expect(answersMatch('Gut', 'Guten')).toBe(false);
  });
});
