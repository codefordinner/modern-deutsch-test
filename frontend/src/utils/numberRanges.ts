import type { NumberRangeSettings } from '../types';

export const NUMBER_RANGE_PRESETS = [
  { id: '0-12', label: '0–12', min: 0, max: 12 },
  { id: '13-99', label: '13–99', min: 13, max: 99 },
  { id: '100-1000', label: '100–1 000', min: 100, max: 1000 },
  { id: '1001-100000', label: '1 001–100 000', min: 1001, max: 100000 },
] as const satisfies readonly (NumberRangeSettings & { id: string; label: string })[];

export type NumberRangePresetId = (typeof NUMBER_RANGE_PRESETS)[number]['id'];

export const DEFAULT_NUMBER_RANGE = NUMBER_RANGE_PRESETS[0];

export function sanitizeNumberRange(raw: unknown): NumberRangeSettings {
  const range = typeof raw === 'object' && raw !== null
    ? raw as Record<string, unknown>
    : {};
  const min = Number(range.min);
  const max = Number(range.max);

  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max <= min) {
    return { min: DEFAULT_NUMBER_RANGE.min, max: DEFAULT_NUMBER_RANGE.max };
  }

  const overlap = (preset: NumberRangeSettings) =>
    Math.max(0, Math.min(max, preset.max) - Math.max(min, preset.min) + 1);
  const bestPreset = NUMBER_RANGE_PRESETS.reduce((best, preset) =>
    overlap(preset) > overlap(best) ? preset : best
  );

  return { min: bestPreset.min, max: bestPreset.max };
}

export function getNumberRangePreset(settings: NumberRangeSettings) {
  return NUMBER_RANGE_PRESETS.find(
    (preset) => preset.min === settings.min && preset.max === settings.max
  ) ?? DEFAULT_NUMBER_RANGE;
}
