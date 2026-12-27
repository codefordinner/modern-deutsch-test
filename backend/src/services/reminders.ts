import { prisma } from '../db';
import { progressCountersFromRaw } from './learnerProgress';

export type ReminderMode = 'off' | 'incomplete' | 'always';
export interface ReminderSchedule {
  time: string;
  days: number[];
}
export interface ReminderPreferences {
  mode: ReminderMode;
  schedule: ReminderSchedule[];
  timezone: string;
}

/**
 * How late a missed schedule slot may still be delivered. The bot polls roughly
 * every half a minute but may be down for a while; without this window a slot
 * that fell into a maintenance gap would be lost forever.
 */
export const REMINDER_CATCHUP_MS = 15 * 60 * 1000;

const DEFAULT_PREFERENCES: ReminderPreferences = {
  mode: 'off',
  schedule: [{ time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }],
  timezone: 'UTC',
};

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function normalizeReminderPreferences(raw: unknown): ReminderPreferences | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const mode = value.mode;
  const rawSchedule = value.schedule;
  const schedule = Array.isArray(rawSchedule) && rawSchedule.every((entry) => entry && typeof entry === 'object')
    ? rawSchedule
    : Array.isArray(value.times) && Array.isArray(value.days)
      ? (value.times as unknown[]).map((time) => ({ time, days: value.days }))
      : null;
  const timezone = value.timezone;
  if (!['off', 'incomplete', 'always'].includes(String(mode))) return null;
  if (!schedule || schedule.length > 8) return null;
  const normalizedSchedule: ReminderSchedule[] = [];
  for (const entry of schedule) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as { time?: unknown; days?: unknown };
    if (!isTime(item.time) || !Array.isArray(item.days) || item.days.length > 7 || !item.days.every((day) =>
      Number.isInteger(day) && Number(day) >= 0 && Number(day) <= 6,
    )) return null;
    const days = [...new Set(item.days as number[])].sort((a, b) => a - b);
    if (days.length === 0) continue;
    normalizedSchedule.push({ time: item.time, days });
  }
  if (typeof timezone !== 'string' || timezone.length > 100) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    return null;
  }
  return {
    mode: mode as ReminderMode,
    schedule: normalizedSchedule
      .sort((a, b) => a.time.localeCompare(b.time))
      .reduce<ReminderSchedule[]>((result, item) => {
        const existing = result.find((candidate) => candidate.time === item.time);
        if (existing) existing.days = [...new Set([...existing.days, ...item.days])].sort((a, b) => a - b);
        else result.push({ time: item.time, days: [...item.days] });
        return result;
      }, []),
    timezone,
  };
}

export async function getReminderPreferences(userId: string): Promise<ReminderPreferences> {
  const row = await prisma.reminderSettings.findUnique({ where: { userId } });
  if (!row) return DEFAULT_PREFERENCES;
  try {
    return normalizeReminderPreferences({
      mode: row.mode,
      schedule: Array.isArray(JSON.parse(row.times)) && JSON.parse(row.times).every((entry: unknown) => entry && typeof entry === 'object' && 'time' in entry)
        ? JSON.parse(row.times)
        : undefined,
      times: JSON.parse(row.times),
      days: JSON.parse(row.days),
      timezone: row.timezone,
    }) ?? DEFAULT_PREFERENCES;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function saveReminderPreferences(userId: string, raw: unknown) {
  const preferences = normalizeReminderPreferences(raw);
  if (!preferences) throw new Error('Некорректные настройки напоминаний.');
  await prisma.reminderSettings.upsert({
    where: { userId },
    create: {
      userId,
      mode: preferences.mode,
       times: JSON.stringify(preferences.schedule),
       days: JSON.stringify([]),
      timezone: preferences.timezone,
      lastSentSlot: null,
      snoozeUntil: null,
    },
    update: {
      mode: preferences.mode,
       times: JSON.stringify(preferences.schedule),
       days: JSON.stringify([]),
      timezone: preferences.timezone,
      lastSentSlot: null,
      snoozeUntil: null,
    },
  });
  return preferences;
}

export const zonedReminderTime = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minute: `${values.hour}:${values.minute}`,
    day: weekdays.indexOf(values.weekday),
  };
};

/** Shifts a `YYYY-MM-DD` key by whole days without any timezone-dependent rounding. */
const shiftIsoDay = (key: string, delta: number): string => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
};

/** Weekday (Sunday = 0) of a plain calendar date, independent of any timezone. */
const isoWeekday = (key: string): number => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** Offset (ms) of a time zone at a given instant: local wall-clock minus UTC. */
function zonedOffsetMs(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const values: Record<string, string> = {};
  for (const part of parts) values[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(values.year), Number(values.month) - 1, Number(values.day),
    Number(values.hour), Number(values.minute), Number(values.second),
  );
  return asUtc - instant.getTime();
}

/** The absolute instant when a local wall-clock date + time occurs in a time zone. */
export function localWallClockInstant(localDate: string, time: string, timezone: string): Date {
  const [y, m, d] = localDate.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  return new Date(guess - zonedOffsetMs(new Date(guess), timezone));
}

interface ProgressCounters {
  dailyGoal: number;
  dailyDay: string | null;
  dailyCount: number;
}

function dailyProgress(counters: ProgressCounters | null | undefined, localDay: string) {
  const goal = counters && Number.isFinite(counters.dailyGoal) ? counters.dailyGoal : 0;
  const count = counters && counters.dailyDay === localDay && Number.isFinite(counters.dailyCount)
    ? counters.dailyCount
    : 0;
  return { count, goal };
}

/** The latest schedule slot whose instant has passed within the catch-up window. */
function latestDueSlot(
  prefs: ReminderPreferences,
  now: Date,
): { slot: string; instant: Date } | null {
  const localDay = zonedReminderTime(now, prefs.timezone).date;
  let best: { slot: string; instant: Date } | null = null;
  // Only the learner's current and previous local day can fall inside a 15-minute window.
  for (const dayOffset of [0, -1]) {
    const date = shiftIsoDay(localDay, dayOffset);
    for (const entry of prefs.schedule) {
      if (!entry.days.includes(isoWeekday(date))) continue;
      const instant = localWallClockInstant(date, entry.time, prefs.timezone);
      const elapsed = now.getTime() - instant.getTime();
      if (elapsed < 0 || elapsed >= REMINDER_CATCHUP_MS) continue;
       if (!best || instant.getTime() > best.instant.getTime()) best = { slot: `${date}:${entry.time}`, instant };
    }
  }
  return best;
}

export async function takeDueReminders(now = new Date()) {
  // The SRS blob (LearnerProgress.data) can be large; the reminder poller must
  // never load it for every learner. Daily goal/count live in dedicated columns.
  const rows = await prisma.reminderSettings.findMany({
    where: { mode: { not: 'off' }, user: { isBanned: false } },
    select: {
      userId: true,
      mode: true,
      times: true,
      days: true,
      timezone: true,
      lastSentSlot: true,
      snoozeUntil: true,
      user: {
        select: {
          telegramId: true,
          progress: { select: { dailyGoal: true, dailyDay: true, dailyCount: true } },
        },
      },
    },
  });
  // Compatibility path for rows created before the denormalised columns were
  // introduced. It is deliberately a second, narrow query: current rows never
  // cause their full SRS blob to be loaded by the poller.
  const legacyIds = rows.filter(({ user }) => user.progress && user.progress.dailyDay === null && user.progress.dailyGoal === 0).map(({ userId }) => userId);
  const legacyProgress = legacyIds.length === 0 ? [] : await prisma.learnerProgress.findMany({
    where: { userId: { in: legacyIds } },
    select: { userId: true, data: true },
  });
  const legacyByUser = new Map(legacyProgress.map((progress) => [progress.userId, progressCountersFromRaw(progress.data)]));
  const due: Array<{ telegramId: string; slot: string; text: string }> = [];
  for (const row of rows) {
    let prefs = DEFAULT_PREFERENCES;
    try {
      prefs = normalizeReminderPreferences({
        mode: row.mode,
         schedule: Array.isArray(JSON.parse(row.times)) && JSON.parse(row.times).every((entry: unknown) => entry && typeof entry === 'object' && 'time' in entry)
           ? JSON.parse(row.times)
           : undefined,
         times: JSON.parse(row.times),
         days: JSON.parse(row.days),
        timezone: row.timezone,
      }) ?? DEFAULT_PREFERENCES;
    } catch {
      // Corrupted stored settings are treated as disabled defaults.
    }

    const snoozeElapsed = row.snoozeUntil ? now.getTime() - row.snoozeUntil.getTime() : -1;
    const snoozeDue = row.snoozeUntil && snoozeElapsed >= 0 && snoozeElapsed < REMINDER_CATCHUP_MS;
    const scheduled = snoozeDue ? null : latestDueSlot(prefs, now);
    if (!snoozeDue && !scheduled) continue;
    if (scheduled && row.lastSentSlot === scheduled.slot) continue;

    const local = zonedReminderTime(now, prefs.timezone);
    const progress = dailyProgress(
      row.user.progress && row.user.progress.dailyDay === null && row.user.progress.dailyGoal === 0
        ? legacyByUser.get(row.userId)
        : row.user.progress,
      local.date,
    );
    if (prefs.mode === 'incomplete' && progress.goal > 0 && progress.count >= progress.goal) {
      if (snoozeDue) {
        await prisma.reminderSettings.updateMany({
          where: { userId: row.userId, snoozeUntil: row.snoozeUntil },
          data: { snoozeUntil: null },
        });
      }
      continue;
    }

    const slot = snoozeDue ? `snooze:${row.snoozeUntil!.toISOString()}` : scheduled!.slot;
    due.push({
      telegramId: row.user.telegramId,
      slot,
      text: prefs.mode === 'incomplete' && progress.goal > 0
        ? `Пора позаниматься немецким! Цель на сегодня: ${progress.count} из ${progress.goal} ответов.`
        : 'Пора позаниматься немецким! Открой BlitzDeutsch и продолжай обучение.',
    });
  }
  return due;
}

export async function markReminderSent(telegramId: string, slot: string) {
  const user = await prisma.telegramUser.findUnique({
    where: { telegramId },
    select: { id: true },
  });
  if (!user) return false;

  const snoozeMatch = /^snooze:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/.exec(slot);
  const scheduledMatch = /^(\d{4}-\d{2}-\d{2}):((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(slot);
  if (!snoozeMatch && !scheduledMatch) return false;

  const result = await prisma.reminderSettings.updateMany({
    where: {
      userId: user.id,
      mode: { not: 'off' },
      ...(snoozeMatch ? { snoozeUntil: new Date(snoozeMatch[1]) } : {}),
    },
    data: {
      lastSentSlot: slot,
      ...(snoozeMatch ? { snoozeUntil: null } : {}),
    },
  });
  return result.count === 1;
}

export async function snoozeReminder(telegramId: string, minutes: 15 | 60) {
  const user = await prisma.telegramUser.findUnique({
    where: { telegramId },
    select: { id: true, reminderSettings: { select: { mode: true } } },
  });
  if (!user?.reminderSettings || user.reminderSettings.mode === 'off') return false;
  await prisma.reminderSettings.update({
    where: { userId: user.id },
    data: { snoozeUntil: new Date(Date.now() + minutes * 60_000) },
  });
  return true;
}
