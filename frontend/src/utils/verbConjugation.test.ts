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

  it('does not use the infinitive until a simple first/second/third-person form is known', () => {
    expect(getKnownPraesensForm(verb({}), 'wir')).toBeNull();
    expect(getKnownPraesensForm(verb({ praesensIch: 'gehe' }), 'wir')).toBe('gehen');
  });

  it('allows the infinitive fallback when a simple form is known despite an unrelated compound form', () => {
    expect(getKnownPraesensForm(verb({ praesensIch: 'gehe', praesensWir: 'gehen' }), 'sie/Sie')).toBe('gehen');
  });
});
