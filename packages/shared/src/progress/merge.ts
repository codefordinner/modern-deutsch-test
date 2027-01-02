import { SCORE_TRAINERS, SRS_TRAINERS } from "../trainers.js";
import { emptySyncData } from "./defaults.js";
import { mergeSettings } from "./settings.js";
import type { SharedDaily, SharedScore, SharedSyncData } from "./types.js";

const pickScore = (a: SharedScore, b: SharedScore): SharedScore =>
  a.updatedAt !== b.updatedAt
    ? { ...(a.updatedAt > b.updatedAt ? a : b) }
    : { ...(b.total > a.total ? b : a) };

export function isDailyReset(daily: SharedDaily): boolean {
  return daily.day === "" && daily.count === 0 && daily.updatedAt > 0;
}

export function mergeDaily(a: SharedDaily, b: SharedDaily): SharedDaily {
  if (a.updatedAt !== b.updatedAt) return { ...(a.updatedAt > b.updatedAt ? a : b) };
  if (isDailyReset(a)) return { ...a };
  if (isDailyReset(b)) return { ...b };
  if (a.day === b.day) return { ...a, count: Math.max(a.count, b.count) };
  return { ...(a.day > b.day ? a : b) };
}

function mergeListening(
  a: SharedSyncData["listening"],
  b: SharedSyncData["listening"],
  globalReset: number,
): SharedSyncData["listening"] {
  const result: SharedSyncData["listening"] = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const first = a[id];
    const second = b[id];
    const localReset = Math.max(first?.resetAt ?? 0, second?.resetAt ?? 0);
    const resetAt = Math.max(localReset, globalReset);
    const updatedAt = Math.max(first?.updatedAt ?? 0, second?.updatedAt ?? 0);
    if (globalReset > 0 && resetAt === globalReset && updatedAt <= resetAt) continue;
    const newer = [first, second].filter((entry) =>
      entry !== undefined && (resetAt === 0 || (entry.updatedAt ?? 0) > resetAt));
    result[id] = {
      listened: newer.some((entry) => entry?.listened),
      answeredIds: [...new Set(newer.flatMap((entry) => entry?.answeredIds ?? []))],
      ...(newer.some((entry) => entry?.correctIds !== undefined)
        ? { correctIds: [...new Set(newer.flatMap((entry) => entry?.correctIds ?? []))] } : {}),
      ...(localReset > 0 ? { resetAt: localReset } : {}),
      ...(updatedAt > 0 ? { updatedAt } : {}),
    };
  }
  return result;
}

export function mergeSyncData(a: SharedSyncData, b: SharedSyncData): SharedSyncData {
  const merged = emptySyncData();
  for (const trainer of SRS_TRAINERS) {
    const resetAt = Math.max(a.resetAt[trainer], b.resetAt[trainer]);
    merged.resetAt[trainer] = resetAt;
    for (const source of [a.srs[trainer], b.srs[trainer]])
      for (const [key, record] of Object.entries(source)) {
        const time = Date.parse(record.lastReviewed);
        if (resetAt > 0 && time <= resetAt) continue;
        const current = merged.srs[trainer][key];
        if (!current || time > Date.parse(current.lastReviewed))
          merged.srs[trainer][key] = record;
      }
  }
  merged.settings = mergeSettings(a.settings, b.settings);
  for (const trainer of SCORE_TRAINERS)
    merged.scores[trainer] = pickScore(a.scores[trainer], b.scores[trainer]);
  merged.daily = mergeDaily(a.daily, b.daily);
  merged.onboardingSeen = a.onboardingSeen || b.onboardingSeen;
  merged.resetAt.listening = Math.max(a.resetAt.listening, b.resetAt.listening);
  merged.listening = mergeListening(a.listening, b.listening, merged.resetAt.listening);
  return merged;
}
