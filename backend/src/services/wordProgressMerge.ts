import { SYNC_TRAINERS } from './srsSync';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function compareProgress(a: unknown, b: unknown): number {
  const left = isRecord(a) ? a : {};
  const right = isRecord(b) ? b : {};
  const leftTime = typeof left.lastReviewed === 'string' ? Date.parse(left.lastReviewed) || 0 : 0;
  const rightTime = typeof right.lastReviewed === 'string' ? Date.parse(right.lastReviewed) || 0 : 0;
  if (leftTime !== rightTime) return leftTime - rightTime;
  for (const field of ['box', 'streak'] as const) {
    const difference = Number(left[field] ?? 0) - Number(right[field] ?? 0);
    if (difference) return difference;
  }
  return Number(right.mistakes ?? 0) - Number(left.mistakes ?? 0);
}

/** Re-keys SRS cards while merging collisions deterministically without changing key formats. */
export function mergeWordProgressIds(rawData: string, keepId: string, removeIds: readonly string[]): string {
  const data: unknown = JSON.parse(rawData);
  if (!isRecord(data) || !isRecord(data.srs)) return rawData;
  const removedIds = new Set(removeIds);

  for (const trainer of SYNC_TRAINERS) {
    const records: JsonRecord | undefined = data.srs[trainer] as JsonRecord | undefined;
    if (!isRecord(records)) continue;
    for (const [key, record] of Object.entries(records) as [string, unknown][]) {
      const separator = key.indexOf(':');
      if (separator <= 0 || !removedIds.has(key.slice(0, separator))) continue;
      const targetKey = `${keepId}${key.slice(separator)}`;
      const existing = records[targetKey];
      if (existing === undefined || compareProgress(record, existing) > 0) records[targetKey] = record;
      delete records[key];
    }
  }

  return JSON.stringify(data);
}

/** Removes cached cards whose source word was deleted, preventing stale clients from restoring them. */
export function removeUnknownWordProgress(rawData: unknown, validWordIds: ReadonlySet<string>): string[] {
  if (!isRecord(rawData)) return [];
  const data = rawData;
  if (!isRecord(data.srs)) return [];
  const removedIds = new Set<string>();
  // Pronoun keys are `case:pronoun` (for example `dativ:ich`), not word IDs.
  // They must not be checked against the dictionary's valid word IDs.
  for (const trainer of ['words', 'verbs', 'articles'] as const) {
    const records: JsonRecord | undefined = data.srs[trainer] as JsonRecord | undefined;
    if (!isRecord(records)) continue;
    for (const key of Object.keys(records)) {
      const separator = key.indexOf(':');
      if (separator <= 0 || !validWordIds.has(key.slice(0, separator))) {
        if (separator > 0) removedIds.add(key.slice(0, separator));
        delete records[key];
      }
    }
  }
  return [...removedIds];
}
