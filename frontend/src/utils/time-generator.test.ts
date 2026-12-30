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

  it('produces a valid German expression for every minute', () => {
    for (let minute = 0; minute < 60; minute += 1) {
      expect(getGermanTime(14, minute).colloquial).not.toBe('');
    }
  });

  it('only produces five-minute intervals in 5min mode', () => {
    const random = vi.spyOn(Math, 'random');
    random.mockReturnValueOnce(0.999999).mockReturnValueOnce(0.999999);
    expect(generateRandomTime('5min')).toEqual({ hours: 23, minutes: 55 });
    random.mockRestore();
  });
});
