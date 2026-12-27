import { describe, expect, it } from 'vitest';
import { diffAnswers } from './answerDiff';

describe('diffAnswers', () => {
  it('ignores capitalization by default', () => {
    expect(diffAnswers('ihnen', 'Ihnen').matchLength).toBe(5);
  });

  it('highlights capitalization when the answer is case-sensitive', () => {
    const result = diffAnswers('ihnen', 'Ihnen', { caseSensitive: true });

    expect(result.matchLength).toBe(4);
    expect(result.user).toEqual([{ text: 'i', changed: true }, { text: 'hnen', changed: false }]);
    expect(result.expected).toEqual([{ text: 'I', changed: true }, { text: 'hnen', changed: false }]);
  });
});
