import { describe, expect, it, vi } from 'vitest';
import { generateRandomTime, getGermanTime } from './time-generator';

describe('generateRandomTime', () => {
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
});
