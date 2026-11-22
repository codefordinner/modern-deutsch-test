import {
  emptySyncData,
  mergeSyncData,
  sanitizeSyncData,
  type SyncData,
} from './srsSync';

/** Columns used by the reminder poller, derived from the synced SRS snapshot. */
interface ProgressCounters {
  dailyGoal: number;
  dailyDay: string | null;
  dailyCount: number;
}

export interface ProgressRecord {
  data: string;
  revision: number;
  dailyGoal: number;
  dailyDay: string | null;
  dailyCount: number;
}

type ProgressStore = {
  learnerProgress: {
    findUnique: (args: { where: { userId: string } }) => Promise<ProgressRecord | null>;
    create: (args: { data: { userId: string; data: string; revision: number } & ProgressCounters }) => Promise<unknown>;
    updateMany: (args: {
      where: { userId: string; revision: number };
      data: { data: string; revision: { increment: number } } & ProgressCounters;
    }) => Promise<{ count: number }>;
  };
};

const parseStoredData = (raw: string | null | undefined): SyncData => {
  if (!raw) return emptySyncData();
  try {
    return sanitizeSyncData(JSON.parse(raw));
  } catch {
    return emptySyncData();
  }
};

/**
 * Copies the two numbers the reminder poller needs out of the large SRS JSON
 * blob into dedicated columns, so `takeDueReminders` never has to read it.
 */
export function progressCounters(data: SyncData): ProgressCounters {
  const goal = Number(data.settings?.dailyGoal);
  const count = Number(data.daily?.count);
  const day = typeof data.daily?.day === 'string' && data.daily.day ? data.daily.day : null;
  return {
    dailyGoal: Number.isFinite(goal) ? Math.max(0, Math.trunc(goal)) : 0,
    dailyDay: day,
    dailyCount: Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0,
  };
}

export function progressCountersFromRaw(raw: string | null | undefined): ProgressCounters {
  return progressCounters(parseStoredData(raw));
}

export async function syncLearnerProgress(
  store: ProgressStore,
  userId: string,
  incomingRaw: unknown,
  since = 0,
): Promise<{ data: SyncData }> {
  const incoming = sanitizeSyncData(incomingRaw);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const stored = await store.learnerProgress.findUnique({ where: { userId } });
    const previous = parseStoredData(stored?.data);
    const merged = mergeSyncData(previous, incoming);
    const data = JSON.stringify(merged);
    const counters = progressCounters(merged);
    try {
      if (!stored) {
        await store.learnerProgress.create({
          data: { userId, data, revision: 0, ...counters },
        });
        return { data: deltaSince(merged, since) };
      }

      const updated = await store.learnerProgress.updateMany({
        where: { userId, revision: stored.revision },
        data: { data, revision: { increment: 1 }, ...counters },
      });
      if (updated.count === 1) {
        return { data: deltaSince(merged, since) };
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      // Another request created the row or claimed the key after our read.
      // Retry against its latest revision rather than dropping this snapshot.
    }
  }

  throw new Error('Синхронизация занята. Повторите попытку.');
}

function deltaSince(data: SyncData, since: number): SyncData {
  if (!since) return data;
  const delta = emptySyncData();
  for (const trainer of Object.keys(data.srs) as Array<keyof SyncData['srs']>) {
    delta.resetAt[trainer] = data.resetAt[trainer] > since ? data.resetAt[trainer] : 0;
    for (const [key, record] of Object.entries(data.srs[trainer])) {
      if (Date.parse(record.lastReviewed) > since) delta.srs[trainer][key] = record;
    }
  }
  for (const trainer of Object.keys(data.scores) as Array<keyof SyncData['scores']>) {
    if (data.scores[trainer].updatedAt > since) delta.scores[trainer] = data.scores[trainer];
  }
  if (data.settings.updatedAt > since || data.settings.trainerPrefsUpdatedAt > since) delta.settings = data.settings;
  delta.daily = data.daily;
  delta.onboardingSeen = data.onboardingSeen;
  return delta;
}

/**
 * One-off, idempotent backfill of the reminder-drive columns for rows written
 * before they existed (they default to 0/null). Runs at startup.
 */
export async function backfillProgressCounters(): Promise<void> {
  const { prisma } = await import('../db');
  const rows = await prisma.learnerProgress.findMany({
    where: { dailyGoal: 0, dailyDay: null },
    select: { userId: true, data: true },
  });
  for (const row of rows) {
    const counters = progressCounters(parseStoredData(row.data));
    if (counters.dailyGoal === 0 && counters.dailyDay === null) continue;
    await prisma.learnerProgress.update({ where: { userId: row.userId }, data: counters });
  }
}
