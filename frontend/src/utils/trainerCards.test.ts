import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import { articleSrsKey, isArticleNoun } from './articles';
import {
  buildVerbCards,
  filterVerbsByCategories,
  selectVerbCards,
  verbPracticeModeFromPrefs,
  verbPrefsFromPracticeMode,
} from './verbCards';
import { buildWordCards } from './wordCards';
import { srsKeys } from './srs';
import { findCaseTarget } from '@sprachfunke/shared';

const word = (values: Partial<Word> & Pick<Word, 'id' | 'de' | 'ru'>): Word => ({
  categoryId: 'daily',
  ...values,
});

describe('dictionary entries represented in trainer card pools', () => {
  it('finds entire case targets, including Unicode and phrase boundaries', () => {
    expect(findCaseTarget('Die Kinder spielen.', 'der')).toBeNull();
    expect(findCaseTarget('Ich sehe die Kinder.', 'die Kinder')).toEqual({ index: 9, length: 10 });
    expect(findCaseTarget('Ärger mit dir!', 'dir')).toEqual({ index: 10, length: 3 });
    expect(findCaseTarget('Dir helfe ich.', 'dir')).toEqual({ index: 0, length: 3 });
    expect(findCaseTarget('Ich sehe dich.', 'dir')).toBeNull();
  });

  it('creates every enabled word direction/form exactly once, including multi-category words', () => {
    const words = [
      word({ id: 'table', de: 'der Tisch', ru: 'стол', plural: 'die Tische', feminine: 'die Tischlerin', categoryIds: ['daily', 'work'] }),
      word({ id: 'water', de: 'das Wasser', ru: 'вода', categoryId: 'daily' }),
    ];
    const cards = buildWordCards(words, {
      directionMode: 'mixed', selectedCats: ['work'], enableBase: true, enablePlural: true, enableFeminine: true,
    });

    expect(cards).toHaveLength(6);
    expect(cards.map(({ key }) => key)).toHaveLength(new Set(cards.map(({ key }) => key)).size);
    expect(cards.every(({ word: entry }) => entry.id === 'table')).toBe(true);
    expect(buildWordCards(words, {
      directionMode: 'ru_to_de', selectedCats: ['all'], enableBase: true, enablePlural: true, enableFeminine: true,
    })).toHaveLength(4);
    expect(buildWordCards(words, {
      directionMode: 'ru_to_de', selectedCats: [], enableBase: true, enablePlural: true, enableFeminine: true,
    })).toEqual([]);
  });

  it('uses the German-to-Russian SRS cards for the audio direction', () => {
    const cards = buildWordCards([word({ id: 'book', de: 'das Buch', ru: 'книга' })], {
      directionMode: 'de_to_ru_audio', selectedCats: ['all'], enableBase: true, enablePlural: false, enableFeminine: false,
    });

    expect(cards.map(({ direction, key }) => [direction, key])).toEqual([['de_to_ru_audio', 'book:de_to_ru_audio:base']]);
  });

  it('includes all available verb forms in their modes and does not fabricate missing conjugations', () => {
    const complete = word({
      id: 'lernen', de: 'lernen', ru: 'учить', partOfSpeech: 'verb',
      praesensIch: 'lerne', praesensDu: 'lernst', praesensErSieEs: 'lernt', praesensIhr: 'lernt',
      praeteritum: 'lernte', partizip2: 'gelernt', partizip2Distractors: ['TEST_WRONG_FORM'], hilfsverb: 'haben',
    });
    const incomplete = word({ id: 'fahren', de: 'fahren', ru: 'ехать', partOfSpeech: 'verb' });
    const secondParticiple = word({ id: 'gehen', de: 'gehen', ru: 'идти', partOfSpeech: 'verb', partizip2: 'gegangen' });
    const cards = buildVerbCards([complete, incomplete, secondParticiple]);

    expect(cards.filter(({ verb, kind }) => verb.id === 'lernen' && kind === 'praesens')).toHaveLength(6);
    expect(cards.filter(({ verb, kind }) => verb.id === 'lernen' && kind === 'infinitive_from_praesens')).toHaveLength(4);
    expect(cards.filter(({ verb, kind }) => verb.id === 'lernen' && ['multiple_choice', 'infinitive_from_partizip2'].includes(kind))).toHaveLength(2);
    expect(cards.filter(({ verb, kind }) => verb.id === 'fahren' && kind === 'praesens')).toHaveLength(0);
    expect(cards.some(({ verb, kind }) => verb.id === 'fahren' && kind === 'infinitive_from_praesens')).toBe(false);
    expect(selectVerbCards(cards, 'multiple_choice', 'both').map(({ verb }) => verb.id).sort()).toEqual(['gehen', 'lernen']);
    expect(new Set(cards.map(({ key }) => key)).size).toBe(cards.length);
  });

  it('includes article cards only for noun entries with a German article', () => {
    const nouns = [
      word({ id: 'book', de: 'das Buch', ru: 'книга', partOfSpeech: 'noun' }),
      word({ id: 'old-book', de: 'Der alte Tisch', ru: 'старый стол' }),
      word({ id: 'verb', de: 'laufen', ru: 'бежать', partOfSpeech: 'verb' }),
      word({ id: 'no-article', de: 'Wasser', ru: 'вода', partOfSpeech: 'noun' }),
    ];
    const cards = nouns.filter(isArticleNoun).map(({ id }) => articleSrsKey(id));

    expect(cards).toEqual(['book:article', 'old-book:article']);
    expect(new Set(cards).size).toBe(cards.length);
  });

  it('keeps legacy single-case records out of training until a verified model is entered', () => {
    const cards = buildVerbCards([
      word({ id: 'helfen', de: 'helfen', ru: 'помогать', partOfSpeech: 'verb', requiredCase: 'dativ' }),
      word({ id: 'lernen-no-case', de: 'lernen', ru: 'учить', partOfSpeech: 'verb' }),
    ]);

    const caseCards = selectVerbCards(cards, 'required_case', 'both');
    expect(caseCards).toEqual([]);
    expect(srsKeys.verb.requiredCase('helfen')).toBe('helfen:required_case');
  });

  it('creates one stable question per complement across multiple verified models', () => {
    const verb = word({
      id: 'erklaeren', de: 'erklären', ru: 'объяснять', partOfSpeech: 'verb',
      caseModels: [
        { id: 'double', construction: 'jemandem etwas erklären', exampleDe: 'Ich erkläre dir die Regel.', exampleRu: 'Я объясняю тебе правило.', complements: [
          { id: 'recipient', target: 'dir', grammaticalCase: 'dativ' },
          { id: 'thing', target: 'die Regel', grammaticalCase: 'akkusativ' },
        ] },
        { id: 'prep', construction: 'auf etwas warten', exampleDe: 'Ich warte auf den Bus.', exampleRu: 'Я жду автобус.', complements: [
          { id: 'object', target: 'den Bus', preposition: 'auf', grammaticalCase: 'akkusativ' },
        ] },
      ],
      requiredCase: 'dativ',
    });
    const cards = selectVerbCards(buildVerbCards([verb]), 'required_case', 'both');
    expect(cards.map(({ caseModelId, complementId }) => [caseModelId, complementId])).toEqual([
      ['double', 'recipient'], ['double', 'thing'], ['prep', 'object'],
    ]);
    expect(cards.map(({ key }) => key)).toEqual([
      'erklaeren:required_case:double:recipient',
      'erklaeren:required_case:double:thing',
      'erklaeren:required_case:prep:object',
    ]);
    expect(new Set(cards.map(({ key }) => key)).size).toBe(3);
  });

  it('does not make a case card from a stored model with a missing or embedded target', () => {
    const cards = buildVerbCards([word({
      id: 'legacy-case', de: 'sehen', ru: 'видеть',
      caseModels: [{
        id: 'invalid', construction: 'jemanden sehen', exampleDe: 'Die Kinder spielen.', exampleRu: 'Дети играют.',
        complements: [
          { id: 'embedded', target: 'der', grammaticalCase: 'dativ' },
          { id: 'missing', target: 'den Mann', grammaticalCase: 'akkusativ' },
        ],
      }],
    })]);
    expect(selectVerbCards(cards, 'required_case', 'both')).toEqual([]);
  });

  it('filters verbs by selected categories and keeps a multi-category verb once', () => {
    const verbs = [
      word({ id: 'gehen', de: 'gehen', ru: 'идти', partOfSpeech: 'verb', partizip2: 'gegangen', praeteritum: 'ging', hilfsverb: 'sein', categoryIds: ['daily', 'movement'] }),
      word({ id: 'lernen', de: 'lernen', ru: 'учить', partOfSpeech: 'verb', partizip2: 'gelernt', partizip2Distractors: ['TEST_WRONG_FORM'], praeteritum: 'lernte', hilfsverb: 'haben', categoryIds: ['study'] }),
    ];

    expect(filterVerbsByCategories(verbs, ['all']).map(({ id }) => id)).toEqual(['gehen', 'lernen']);
    expect(filterVerbsByCategories(verbs, ['daily', 'movement']).map(({ id }) => id)).toEqual(['gehen']);
    expect(filterVerbsByCategories(verbs, [])).toEqual([]);

    const cards = buildVerbCards(filterVerbsByCategories(verbs, ['daily', 'movement']));
    expect(new Set(cards.filter(({ kind }) => kind === 'stammformen').map(({ verb }) => verb.id))).toEqual(new Set(['gehen']));
  });

  it('requires verified distractors for each Partizip II multiple-choice card', () => {
    const verbs = [
      word({ id: 'gehen', de: 'gehen', ru: 'идти', partOfSpeech: 'verb', partizip2: 'gegangen', categoryIds: ['daily'] }),
      word({ id: 'lernen', de: 'lernen', ru: 'учить', partOfSpeech: 'verb', partizip2: 'gelernt', categoryIds: ['study'] }),
    ];

    expect(selectVerbCards(buildVerbCards(filterVerbsByCategories(verbs, ['daily'])), 'multiple_choice', 'both')).toHaveLength(1);
    expect(selectVerbCards(buildVerbCards(filterVerbsByCategories(verbs, ['daily', 'study'])), 'multiple_choice', 'both')).toHaveLength(1);
  });

  it('maps the flat toolbar mode to the persisted mode and Präsens sub-mode', () => {
    expect(verbPracticeModeFromPrefs('stammformen', 'both')).toBe('stammformen');
    expect(verbPracticeModeFromPrefs('praesens', 'praesens')).toBe('praesens');
    expect(verbPracticeModeFromPrefs('praesens', 'form_to_infinitive')).toBe('form_to_infinitive');
    expect(verbPracticeModeFromPrefs('praesens', 'both')).toBe('mixed');

    expect(verbPrefsFromPracticeMode('praesens', 'both')).toEqual({ mode: 'praesens', praesensSubMode: 'praesens' });
    expect(verbPrefsFromPracticeMode('form_to_infinitive', 'both')).toEqual({ mode: 'praesens', praesensSubMode: 'form_to_infinitive' });
    expect(verbPrefsFromPracticeMode('mixed', 'praesens')).toEqual({ mode: 'praesens', praesensSubMode: 'both' });
    expect(verbPrefsFromPracticeMode('required_case', 'both')).toEqual({ mode: 'required_case', praesensSubMode: 'both' });
  });
});
