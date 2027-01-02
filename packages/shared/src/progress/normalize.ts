import { SRS_BOX_COUNT } from "../srsWeights.js";
import { SCORE_TRAINERS, SRS_TRAINERS } from "../trainers.js";
import { emptyDaily, emptyScore, emptySyncData } from "./defaults.js";
import { sanitizeSettings } from "./settings.js";
import type { SharedDaily, SharedRecord, SharedScore, SharedSyncData } from "./types.js";
import { count, isRecord, validKey } from "./validation.js";

const counter = (value: unknown): number => Math.min(1_000_000_000, count(value));

function sanitizeRecord(raw: unknown): SharedRecord | null {
  if (
    !isRecord(raw) ||
    typeof raw.box !== "number" ||
    !Number.isFinite(raw.box) ||
    typeof raw.lastReviewed !== "string" ||
    Number.isNaN(Date.parse(raw.lastReviewed))
  )
    return null;
  const record: SharedRecord = {
    box: Math.min(SRS_BOX_COUNT, Math.max(1, Math.round(raw.box))),
    streak: count(raw.streak),
    mistakes: count(raw.mistakes),
    lastReviewed: raw.lastReviewed,
    nextReview:
      typeof raw.nextReview === "string" &&
      !Number.isNaN(Date.parse(raw.nextReview))
        ? raw.nextReview
        : raw.lastReviewed,
  };
  if (
    typeof raw.promotedOn === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.promotedOn)
  )
    record.promotedOn = raw.promotedOn;
  return record;
}

function sanitizeScore(raw: unknown): SharedScore {
  if (!isRecord(raw)) return emptyScore();
  const total = counter(raw.total);
  const streak = counter(raw.streak);
  return {
    correct: Math.min(counter(raw.correct), total),
    total,
    streak,
    bestStreak: Math.max(counter(raw.bestStreak), streak),
    updatedAt: count(raw.updatedAt),
  };
}

export function sanitizeDaily(raw: unknown): SharedDaily {
  // An explicit reset has no calendar day, but its timestamp must survive sync.
  if (isRecord(raw) && raw.day === "" && raw.count === 0)
    return { day: "", count: 0, updatedAt: count(raw.updatedAt) };
  return isRecord(raw) &&
    typeof raw.day === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.day)
      ? { day: raw.day, count: counter(raw.count), updatedAt: count(raw.updatedAt) }
      : emptyDaily();
}

function answerIds(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(validKey))].slice(0, 1000) : [];
}

function sanitizeListening(raw: unknown): SharedSyncData["listening"] {
  const result: SharedSyncData["listening"] = {};
  if (!isRecord(raw)) return result;
  let accepted = 0;
  for (const [id, value] of Object.entries(raw)) {
    if (accepted >= 1000) break;
    if (!validKey(id) || !isRecord(value)) continue;
    result[id] = {
      listened: value.listened === true,
      answeredIds: answerIds(value.answeredIds),
      ...(Array.isArray(value.correctIds) ? { correctIds: answerIds(value.correctIds) } : {}),
      ...(count(value.updatedAt) > 0 ? { updatedAt: count(value.updatedAt) } : {}),
      ...(count(value.resetAt) > 0 ? { resetAt: count(value.resetAt) } : {}),
    };
    accepted++;
  }
  return result;
}

export function sanitizeSyncData(raw: unknown): SharedSyncData {
  const result = emptySyncData();
  if (!isRecord(raw)) return result;
  const srs = isRecord(raw.srs) ? raw.srs : {};
  const resetAt = isRecord(raw.resetAt) ? raw.resetAt : {};
  const scores = isRecord(raw.scores) ? raw.scores : {};
  result.settings = sanitizeSettings(raw.settings, result.settings);
  for (const trainer of SCORE_TRAINERS)
    result.scores[trainer] = sanitizeScore(scores[trainer]);
  result.daily = sanitizeDaily(raw.daily);
  result.onboardingSeen = raw.onboardingSeen === true;
  result.listening = sanitizeListening(raw.listening);
  result.resetAt.listening = count(resetAt.listening);
  for (const trainer of SRS_TRAINERS) {
    result.resetAt[trainer] = Math.max(0, count(resetAt[trainer]));
    const source = srs[trainer];
    if (!isRecord(source)) continue;
    let accepted = 0;
    for (const [key, value] of Object.entries(source)) {
      if (accepted >= 200_000) break;
      if (!validKey(key)) continue;
      const record = sanitizeRecord(value);
      if (record) {
        result.srs[trainer][key] = record;
        accepted += 1;
      }
    }
  }
  return result;
}
