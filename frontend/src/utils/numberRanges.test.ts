import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NUMBER_RANGE,
  getNumberRangeLabel,
  getNumberRangePresets,
  NUMBER_RANGE_PRESETS,
  sanitizeNumberRange,
} from './numberRanges';
import type { NumberRangeSettings } from '../types';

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
      NUMBER_RANGE_PRESETS.map(({ id }) => ({ presetIds: [id] }))
    );
    expect(sanitizeNumberRange({ min: 0, max: 100 })).toEqual({ presetIds: ['13-99'] });
    expect(sanitizeNumberRange({ min: 20, max: 500 })).toEqual({ presetIds: ['100-1000'] });
  });

  it('falls back to the smallest range for invalid values', () => {
    const defaultRange = { presetIds: [DEFAULT_NUMBER_RANGE.id] };
    expect(sanitizeNumberRange({ min: -1, max: 100 })).toEqual(defaultRange);
    expect(sanitizeNumberRange(null)).toEqual(defaultRange);
    expect(sanitizeNumberRange({ presetIds: [] })).toEqual(defaultRange);
    expect(sanitizeNumberRange({ presetIds: ['invalid', '13-99', '13-99'] })).toEqual({ presetIds: ['13-99'] });
  });

  it('returns selected presets and a compact toolbar label', () => {
    const settings: NumberRangeSettings = { presetIds: ['13-99', '100-1000'] };
    expect(getNumberRangePresets(settings).map(({ id }) => id)).toEqual(['13-99', '100-1000']);
    expect(getNumberRangeLabel(settings)).toBe('13–99 + 100–1 000');
    expect(getNumberRangeLabel({ presetIds: NUMBER_RANGE_PRESETS.map(({ id }) => id) })).toBe('Все диапазоны');
  });
});
