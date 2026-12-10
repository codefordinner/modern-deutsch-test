import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NUMBER_RANGE,
  getNumberRangePreset,
  NUMBER_RANGE_PRESETS,
  sanitizeNumberRange,
} from './numberRanges';

describe('number range presets', () => {
  it('defines the requested non-overlapping ranges', () => {
    expect(NUMBER_RANGE_PRESETS.map(({ min, max }) => [min, max])).toEqual([
      [0, 12],
      [13, 99],
      [100, 1000],
      [1001, 100000],
    ]);
  });

  it('preserves exact presets and maps legacy ranges to the closest overlapping preset', () => {
    expect(NUMBER_RANGE_PRESETS.map(sanitizeNumberRange)).toEqual(
      NUMBER_RANGE_PRESETS.map(({ min, max }) => ({ min, max }))
    );
    expect(sanitizeNumberRange({ min: 0, max: 100 })).toEqual({ min: 13, max: 99 });
    expect(sanitizeNumberRange({ min: 20, max: 500 })).toEqual({ min: 100, max: 1000 });
  });

  it('falls back to the smallest range for invalid values', () => {
    const defaultRange = { min: DEFAULT_NUMBER_RANGE.min, max: DEFAULT_NUMBER_RANGE.max };
    expect(sanitizeNumberRange({ min: -1, max: 100 })).toEqual(defaultRange);
    expect(sanitizeNumberRange(null)).toEqual(defaultRange);
  });

  it('returns the matching preset for toolbar display', () => {
    expect(getNumberRangePreset({ min: 1001, max: 100000 }).id).toBe('1001-100000');
    expect(getNumberRangePreset({ min: 20, max: 500 }).id).toBe('0-12');
  });
});
