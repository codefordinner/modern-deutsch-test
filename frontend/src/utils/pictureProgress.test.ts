import { describe, expect, it } from 'vitest';
import { addPictureAttempt } from './pictureProgress';

describe('addPictureAttempt', () => {
  it('creates an aggregate summary from the first checked answer', () => {
    expect(addPictureAttempt(null, {
      score: 72,
      categories: { content: 20, grammar: 18, vocabulary: 17, fluency: 17 },
    })).toEqual({
      attempts: 1,
      totalScore: 72,
      categories: { content: 20, grammar: 18, vocabulary: 17, fluency: 17 },
    });
  });

  it('accumulates only totals and category scores without storing prior answers', () => {
    const first = addPictureAttempt(null, {
      score: 72,
      categories: { content: 20, grammar: 18, vocabulary: 17, fluency: 17 },
    });
    expect(addPictureAttempt(first, {
      score: 80,
      categories: { content: 21, grammar: 20, vocabulary: 19, fluency: 20 },
    })).toEqual({
      attempts: 2,
      totalScore: 152,
      categories: { content: 41, grammar: 38, vocabulary: 36, fluency: 37 },
    });
  });
});
