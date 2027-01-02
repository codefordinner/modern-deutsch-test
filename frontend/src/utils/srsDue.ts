import type { SRSRecord } from '../types';

/**
 * Whether a card should be asked in "only cards to review" mode.
 *
 *  - never answered      → due (a new card);
 *  - box 1               → due: new cards and cards that remain in the lowest box
 *                          after a wrong answer come back in the same session;
 *  - otherwise           → due on the local calendar date of `nextReview`
 *                          (set by `updateSRS` from SRS_INTERVALS_DAYS).
 */
export function isDue(record: SRSRecord | undefined, now: number = Date.now()): boolean {
  if (!record) return true;
  if (record.box <= 1) return true;
  const next = Date.parse(record.nextReview);
  if (Number.isNaN(next)) return true;
  const dueDay = new Date(next);
  const today = new Date(now);
  dueDay.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  return dueDay.getTime() <= today.getTime();
}

/** How many of the cards with these keys are due. */
export function countDue(keys: readonly string[], records: Record<string, SRSRecord>, now: number = Date.now()): number {
  let due = 0;
  for (const key of keys) if (isDue(records[key], now)) due += 1;
  return due;
}
