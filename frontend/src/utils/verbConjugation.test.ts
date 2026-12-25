import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import { getKnownPraesensForm } from './verbConjugation';

const verb = (values: Partial<Word>): Word => ({
  id: 'verb',
  de: 'gehen',
  ru: 'идти',
  categoryId: 'verbs',
  ...values,
});

describe('getKnownPraesensForm', () => {
  it('does not use the infinitive for separable verbs', () => {
    expect(getKnownPraesensForm(verb({ de: 'aufstehen', praesensIch: 'stehe auf' }), 'wir')).toBeNull();
  });

  it('does not use the infinitive for reflexive verbs', () => {
    expect(getKnownPraesensForm(verb({ de: 'sich freuen', praesensIch: 'freue mich' }), 'sie/Sie')).toBeNull();
  });

  it('keeps the regular infinitive fallback for simple verbs', () => {
    expect(getKnownPraesensForm(verb({}), 'wir')).toBe('gehen');
  });
});
