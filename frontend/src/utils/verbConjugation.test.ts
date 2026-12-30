import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import { getKnownPraesensForm, praesensAnswers } from './verbConjugation';
import { answersMatch } from './answerMatch';

const verb = (values: Partial<Word>): Word => ({
  id: 'verb',
  de: 'gehen',
  ru: 'идти',
  categoryId: 'verbs',
  ...values,
});

describe('praesensAnswers', () => {
  it('accepts a bare form or each third-person pronoun, not the slash-separated label', () => {
    const accepted = praesensAnswers('er/sie/es', 'geht');
    for (const answer of ['geht', 'er geht', 'sie geht', 'es geht']) {
      expect(answersMatch(answer, accepted)).toBe(true);
    }
    expect(answersMatch('er/sie/es geht', accepted)).toBe(false);
    expect(answersMatch('er gehen', accepted)).toBe(false);
  });

  it('accepts both meanings of sie/Sie with the existing case-insensitive comparison', () => {
    const accepted = praesensAnswers('sie/Sie', 'gehen');
    for (const answer of ['gehen', 'sie gehen', 'Sie gehen']) {
      expect(answersMatch(answer, accepted)).toBe(true);
    }
    expect(answersMatch('sie/Sie gehen', accepted)).toBe(false);
  });
});

describe('getKnownPraesensForm', () => {
  it('does not use the infinitive for separable verbs', () => {
    expect(getKnownPraesensForm(verb({ de: 'aufstehen', praesensIch: 'stehe auf' }), 'wir')).toBeNull();
  });

  it('does not use the infinitive for reflexive verbs', () => {
    expect(getKnownPraesensForm(verb({ de: 'sich freuen', praesensIch: 'freue mich' }), 'sie/Sie')).toBeNull();
  });

  it('does not use the infinitive until a simple first/second/third-person form is known', () => {
    expect(getKnownPraesensForm(verb({}), 'wir')).toBeNull();
    expect(getKnownPraesensForm(verb({ praesensIch: 'gehe' }), 'wir')).toBe('gehen');
  });

  it('allows the infinitive fallback when a simple form is known despite an unrelated compound form', () => {
    expect(getKnownPraesensForm(verb({ praesensIch: 'gehe', praesensWir: 'gehen' }), 'sie/Sie')).toBe('gehen');
  });
});
