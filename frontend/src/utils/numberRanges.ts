import type { NumberRangePresetId, NumberRangeSettings } from '../types';

export const NUMBER_RANGE_PRESETS = [
  { id: '0-12', label: '0–12', min: 0, max: 12 },
  { id: '13-99', label: '13–99', min: 13, max: 99 },
  { id: '100-1000', label: '100–1 000', min: 100, max: 1000 },
  { id: '1001-100000', label: '1 001–100 000', min: 1001, max: 100000 },
] as const;

export type { NumberRangePresetId } from '../types';

export const DEFAULT_NUMBER_RANGE = NUMBER_RANGE_PRESETS[0];

export function sanitizeNumberRange(raw: unknown): NumberRangeSettings {
  const range = typeof raw === 'object' && raw !== null
    ? raw as Record<string, unknown>
    : {};

  if (Array.isArray(range.presetIds)) {
    const presetIds = [...new Set(range.presetIds.filter(
      (id): id is NumberRangePresetId =>
        typeof id === 'string' && NUMBER_RANGE_PRESETS.some((preset) => preset.id === id)
    ))];
    return { presetIds: presetIds.length > 0 ? presetIds : [DEFAULT_NUMBER_RANGE.id] };
  }

  const min = Number(range.min);
  const max = Number(range.max);

  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max <= min) {
    return { presetIds: [DEFAULT_NUMBER_RANGE.id] };
  }

  const overlap = (preset: (typeof NUMBER_RANGE_PRESETS)[number]) =>
    Math.max(0, Math.min(max, preset.max) - Math.max(min, preset.min) + 1);
  const bestPreset = NUMBER_RANGE_PRESETS.reduce((best, preset) =>
    overlap(preset) > overlap(best) ? preset : best
  );

  return { presetIds: [bestPreset.id] };
}

export function getNumberRangePresets(settings: NumberRangeSettings) {
  const selectedIds = new Set(settings.presetIds);
  return NUMBER_RANGE_PRESETS.filter((preset) => selectedIds.has(preset.id));
}

export function getNumberRangeLabel(settings: NumberRangeSettings): string {
  const selected = getNumberRangePresets(settings);
  if (selected.length === NUMBER_RANGE_PRESETS.length) return 'Все диапазоны';
  return selected.map(({ label }) => label).join(' + ') || DEFAULT_NUMBER_RANGE.label;
}
