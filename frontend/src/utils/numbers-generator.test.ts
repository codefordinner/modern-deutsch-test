import { describe, expect, it, vi } from 'vitest';
import { germanNumberVariants, numberToGerman, randomNumberFromRanges, randomNumberInRange } from './numbers-generator';

describe('German number edge cases', () => {
  it.each([
    [101, 'einhunderteins'],
    [1001, 'eintausendeins'],
    [100000, 'einhunderttausend'],
    [101000, 'einhunderteintausend'],
    [1000001, 'eine Million eins'],
  ])('formats %i without changing group boundaries', (value, expected) => {
    expect(numberToGerman(value)).toBe(expected);
  });

  it.each([
    [101000000, 'einhunderteine Millionen'],
    [201000000, 'zweihunderteine Millionen'],
    [101500000, 'einhunderteine Millionen fünfhunderttausend'],
  ])('uses the feminine million count for %i', (value, expected) => {
    expect(numberToGerman(value)).toBe(expected);
  });

  it('allows dropped ein only at supported group boundaries', () => {
    expect(germanNumberVariants(101)).toContain('hunderteins');
    expect(germanNumberVariants(1001)).toContain('tausendeins');
    expect(germanNumberVariants(100000)).toContain('hunderttausend');
    expect(germanNumberVariants(101000)).not.toContain('einhunderttausend');
    expect(germanNumberVariants(1000001)).toEqual(['eine Million eins']);
  });
});

describe('randomNumberInRange', () => {
  it('does not repeat the previous number when the range has alternatives', () => {
    expect(randomNumberInRange(4, 6, 5)).not.toBe(5);
  });

  it('allows the only number in a single-value range', () => {
    expect(randomNumberInRange(5, 5, 5)).toBe(5);
  });
});

describe('randomNumberFromRanges', () => {
  it('draws numbers from the combined ranges and does not repeat the previous value', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(randomNumberFromRanges([{ min: 0, max: 2 }, { min: 10, max: 12 }], 0)).toBe(1);
    vi.restoreAllMocks();
  });

  it('includes the end of the last selected range', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    expect(randomNumberFromRanges([{ min: 0, max: 2 }, { min: 10, max: 12 }])).toBe(12);
    vi.restoreAllMocks();
  });

  it('rejects an empty range list', () => {
    expect(() => randomNumberFromRanges([])).toThrow(RangeError);
  });
});
