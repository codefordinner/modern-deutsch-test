import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import { buildPartizip2Options, verifiedPartizip2Distractors } from './verbQuiz';

const verb = (values: Partial<Word>): Word => ({
  id: 'verb', de: 'gehen', ru: 'идти', categoryId: 'verbs', partizip2: 'gegangen', ...values,
});

describe('Partizip II options', () => {
  it('uses the supplied mistakes for gehen rather than forms from unrelated verbs', () => {
    expect(buildPartizip2Options(verb({})).sort()).toEqual(['gegangen', 'gegeht', 'gegingen'].sort());
  });

  it('uses manually checked forms, excluding the correct form and repeated options', () => {
    const word = verb({ partizip2Distractors: [' gegeht ', 'gegangen', 'GEGEHT', 'gegingen'] });
    expect(verifiedPartizip2Distractors(word)).toEqual(['gegeht', 'gegingen']);
    expect(buildPartizip2Options(word, 2)).toHaveLength(2);
  });

  it('does not make up distractors for other verbs or missing answers', () => {
    expect(verifiedPartizip2Distractors(verb({ de: 'lernen' }))).toEqual([]);
    expect(buildPartizip2Options(verb({ partizip2: null }))).toEqual([]);
  });
});
