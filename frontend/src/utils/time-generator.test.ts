import { describe, expect, it, vi } from 'vitest';
import { generateRandomTime, getGermanTime } from './time-generator';

describe('generateRandomTime', () => {
  it.each([
    [0, 0, 'zwölf Uhr', 'null Uhr'],
    [1, 0, 'ein Uhr', 'ein Uhr'],
    [3, 5, 'fünf nach drei', 'drei Uhr fünf'],
    [3, 15, 'Viertel nach drei', 'drei Uhr fünfzehn'],
    [3, 25, 'fünf vor halb vier', 'drei Uhr fünfundzwanzig'],
    [3, 30, 'halb vier', 'drei Uhr dreißig'],
    [3, 35, 'fünf nach halb vier', 'drei Uhr fünfunddreißig'],
    [12, 45, 'Viertel vor eins', 'zwölf Uhr fünfundvierzig'],
    [23, 55, 'fünf vor zwölf', 'dreiundzwanzig Uhr fünfundfünfzig'],
  ])('speaks %i:%i as %s (official: %s)', (hours, minutes, colloquial, official) => {
    expect(getGermanTime(hours, minutes)).toMatchObject({
      timeString24: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
      colloquial,
      official,
    });
  });

  it('uses the full minute range in any-minute mode', () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.999999);
    expect(generateRandomTime('any')).toEqual({ hours: 0, minutes: 59 });
    random.mockRestore();
  });

  it('speaks every minute exactly, including each interval boundary', () => {
    const expected = [
      'zwei Uhr', 'kurz nach zwei', 'kurz nach zwei', 'kurz nach zwei', 'kurz nach zwei',
      'fünf nach zwei', 'sechs nach zwei', 'sieben nach zwei', 'acht nach zwei', 'neun nach zwei',
      'zehn nach zwei', 'elf nach zwei', 'zwölf nach zwei', 'dreizehn nach zwei', 'vierzehn nach zwei',
      'Viertel nach zwei', 'sechzehn nach zwei', 'siebzehn nach zwei', 'achtzehn nach zwei', 'neunzehn nach zwei',
      'zwanzig nach zwei', 'einundzwanzig nach zwei', 'zweiundzwanzig nach zwei', 'dreiundzwanzig nach zwei', 'vierundzwanzig nach zwei',
      'fünf vor halb drei', 'kurz vor halb drei', 'kurz vor halb drei', 'kurz vor halb drei', 'kurz vor halb drei',
      'halb drei', 'kurz nach halb drei', 'kurz nach halb drei', 'kurz nach halb drei', 'kurz nach halb drei',
      'fünf nach halb drei', 'sechs nach halb drei', 'sieben nach halb drei', 'acht nach halb drei', 'neun nach halb drei',
      'zwanzig vor drei', 'neunzehn vor drei', 'achtzehn vor drei', 'siebzehn vor drei', 'sechzehn vor drei',
      'Viertel vor drei', 'vierzehn vor drei', 'dreizehn vor drei', 'zwölf vor drei', 'elf vor drei',
      'zehn vor drei', 'neun vor drei', 'acht vor drei', 'sieben vor drei', 'sechs vor drei',
      'fünf vor drei', 'kurz vor drei', 'kurz vor drei', 'kurz vor drei', 'kurz vor drei',
    ];
    expect(Array.from({ length: 60 }, (_, minute) => getGermanTime(14, minute).colloquial)).toEqual(expected);
    expect([14, 15, 16, 29, 30, 31, 44, 45, 46, 59]
      .map((minute) => getGermanTime(14, minute).official)).toEqual([
      'vierzehn Uhr vierzehn', 'vierzehn Uhr fünfzehn', 'vierzehn Uhr sechzehn',
      'vierzehn Uhr neunundzwanzig', 'vierzehn Uhr dreißig', 'vierzehn Uhr einunddreißig',
      'vierzehn Uhr vierundvierzig', 'vierzehn Uhr fünfundvierzig', 'vierzehn Uhr sechsundvierzig',
      'vierzehn Uhr neunundfünfzig',
    ]);
  });

  it('only produces five-minute intervals in 5min mode', () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValueOnce(0.999999).mockReturnValueOnce(0.999999);
    expect(generateRandomTime('5min')).toEqual({ hours: 23, minutes: 55 });
    random.mockRestore();
  });
});
