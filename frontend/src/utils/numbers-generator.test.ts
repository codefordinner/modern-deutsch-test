import { describe, expect, it } from 'vitest';
import { germanNumberVariants, numberToGerman, randomNumberInRange } from './numbers-generator';

describe('German number edge cases', () => {
  it.each([
    [16, 'sechzehn'],
    [17, 'siebzehn'],
    [30, 'dreißig'],
    [60, 'sechzig'],
    [70, 'siebzig'],
  ])('spells the irregular number %i exactly', (value, expected) => {
    expect(numberToGerman(value)).toBe(expected);
    expect(germanNumberVariants(value)).toContain(expected);
  });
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
