import { prisma } from '../db';

const configuredDailyCap = Number(process.env.AI_DAILY_CHECK_CAP ?? 500);
const DAILY_CAP =
  Number.isFinite(configuredDailyCap) && configuredDailyCap > 0 ? Math.floor(configuredDailyCap) : 500;
const GLOBAL_USER_ID = '__global__';

const localDay = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export interface AiUsageReservation {
  allowed: boolean;
  day?: string;
}

/** Atomically reserves one per-learner and one global paid-AI request for today. */
export async function registerAiUsage(userId: string): Promise<AiUsageReservation> {
  const day = localDay(new Date());
  try {
    return await prisma.$transaction(async (tx) => {
      const reserve = (id: string) =>
        tx.$executeRaw`
          INSERT INTO "AiDailyUsage" ("userId", "day", "count")
          VALUES (${id}, ${day}, 1)
          ON CONFLICT("userId", "day") DO UPDATE
          SET "count" = "count" + 1
          WHERE "count" < ${DAILY_CAP}
        `;
      if ((await reserve(userId)) !== 1) return { allowed: false };
      if ((await reserve(GLOBAL_USER_ID)) !== 1) throw new Error('AI_DAILY_CAP_REACHED');
      return { allowed: true, day };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'AI_DAILY_CAP_REACHED') return { allowed: false };
    throw error;
  }
}

/** Releases a reservation when no successful paid-AI operation was completed. */
export async function releaseAiUsage(userId: string, day: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const id of [userId, GLOBAL_USER_ID]) {
      await tx.$executeRaw`
        UPDATE "AiDailyUsage"
        SET "count" = "count" - 1
        WHERE "userId" = ${id} AND "day" = ${day} AND "count" > 0
      `;
      await tx.$executeRaw`
        DELETE FROM "AiDailyUsage"
        WHERE "userId" = ${id} AND "day" = ${day} AND "count" <= 0
      `;
    }
  });
}
