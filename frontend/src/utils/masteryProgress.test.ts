import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import type { ListeningPassage } from '../api/listening';
import { buildMasterySectors, countMasteredCards, formatMasteryPercent, masteryRadius, type MasterySrs } from './masteryProgress';

const word = (values: Partial<Word> & Pick<Word, 'id' | 'de' | 'ru'>): Word =>
  ({ categoryId: 'daily', ...values });
const emptyStates = (): MasterySrs => ({ words: {}, articles: {}, verbs: {}, pronouns: {} });
const record = (box: number) => ({
  box, streak: 0, mistakes: 0, lastReviewed: '2026-01-01T00:00:00.000Z', nextReview: '2026-01-01T00:00:00.000Z',
});

describe('mastery progress', () => {
  it('counts unique current cards in boxes 3–5, never obsolete or unanswerable cards', () => {
    const states = emptyStates();
    states.words['book:ru_to_de:base'] = record(3);
    states.words['book:de_to_ru_audio:base'] = record(4);
    states.words['old:ru_to_de:base'] = record(5);
    states.articles['book:article'] = record(2);
    states.verbs['lernen:stammformen'] = record(3);
    states.pronouns['nominativ:ich'] = record(5);
    const sectors = buildMasterySectors([
      word({ id: 'book', de: 'das Buch', ru: 'книга', partOfSpeech: 'noun' }),
      word({ id: 'lernen', de: 'lernen', ru: 'учить', partOfSpeech: 'verb', praeteritum: 'lernte', partizip2: 'gelernt', hilfsverb: 'haben' }),
    ], states, [], [], [], {});
    expect(sectors.map(({ id, completed }) => [id, completed])).toEqual([
      ['words', 2], ['articles', 0], ['verbs', 1], ['pronouns', 1], ['pictures', 0], ['listening', 0],
    ]);
    expect(sectors.find(({ id }) => id === 'words')?.total).toBe(6);
    expect(sectors.find(({ id }) => id === 'pronouns')?.total).toBe(36);
    expect(countMasteredCards(['a', 'a', 'b'], { a: record(3), b: record(2) })).toBe(1);
  });

  it('counts a picture once and only after a check; listening needs every current question', () => {
    const passages = [
      { id: 'one', questionIds: ['q1', 'q2'] },
      { id: 'two', questionIds: ['q3'] },
    ] as ListeningPassage[];
    const sectors = buildMasterySectors([], emptyStates(), ['picture1', 'picture2'],
      ['picture1', 'picture1', 'deleted'], passages, {
         one: { listened: true, answeredIds: ['q1', 'obsolete'], correctIds: ['q1'] },
         two: { listened: false, answeredIds: ['q3'], correctIds: ['q3'] },
      });
    expect(sectors.find(({ id }) => id === 'pictures')).toMatchObject({ completed: 1, total: 2 });
    expect(sectors.find(({ id }) => id === 'listening')).toMatchObject({ completed: 1, total: 2 });
  });

  it('shows early progress without ever exceeding the full radius', () => {
    expect(masteryRadius(0, 10000)).toBe(52);
    expect(masteryRadius(100, 10000)).toBeGreaterThan(70);
    expect(masteryRadius(10000, 10000)).toBe(158);
    expect(masteryRadius(20000, 10000)).toBe(158);
  });

  it('formats the overall percentage without losing small progress or claiming early completion', () => {
    expect(formatMasteryPercent(260, 9367)).toBe('2,8%');
    expect(formatMasteryPercent(1, 100000)).toBe('<0,1%');
    expect(formatMasteryPercent(0, 100)).toBe('0%');
    expect(formatMasteryPercent(99999, 100000)).toBe('99,9%');
    expect(formatMasteryPercent(100, 100)).toBe('100%');
    expect(formatMasteryPercent(0, 0)).toBe('—');
  });
});
