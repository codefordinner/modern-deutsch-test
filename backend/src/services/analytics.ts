/// <reference lib="esnext.temporal" />
import type { AnalyticsEvent } from '@prisma/client';
import { describeUserAgent } from './userAgent';

export const MAX_EVENTS = 200_000;

export function statsTimeZone(configured = process.env.STATS_TIMEZONE): string {
  if (configured) {
    try {
      return new Intl.DateTimeFormat('en', { timeZone: configured }).resolvedOptions().timeZone;
    } catch {
      // Keep using the server zone if the configured name is invalid.
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function localTime(date: Date, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime()).toZonedDateTimeISO(timeZone);
}

/** Project the same calendar interval into both Prisma timestamps and chart dates. */
export function statsPeriod(days: number | 'all', timeZone: string, now: Date) {
  const today = localTime(now, timeZone).toPlainDate();
  const count = days === 'all' ? 0 : days;
  const dates = Array.from({ length: count }, (_, i) => today.subtract({ days: count - i - 1 }));
  const first = dates[0];
  return {
    monthly: days === 'all',
    timeZone,
    today: today.toString(),
    dates,
    timestamps: {
      ...(first && { gte: new Date(first.toZonedDateTime(timeZone).epochMilliseconds) }),
      lte: now,
    },
  };
}

type Period = ReturnType<typeof statsPeriod>;
type Answer = Pick<AnalyticsEvent, 'timestamp' | 'isCorrect'>;
type Event = Answer & Pick<AnalyticsEvent, 'eventType' | 'learnerId' | 'trainerType' | 'userAgent'>;

export function learnerHistory(period: Period, events: readonly Answer[]) {
  const empty = (date: string) => ({ date, answers: 0, correct: 0 });
  const buckets = new Map(period.dates.map(String).map((date) => [date, empty(date)]));
  for (const event of events) {
    if (event.timestamp > period.timestamps.lte) continue;
    const date = localTime(event.timestamp, period.timeZone).toPlainDate();
    const key = period.monthly ? date.with({ day: 1 }).toString() : date.toString();
    let bucket = buckets.get(key);
    if (!bucket) {
      if (!period.monthly) continue;
      bucket = empty(key);
      buckets.set(key, bucket);
    }
    bucket.answers++;
    if (event.isCorrect) bucket.correct++;
  }
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function newBucket() {
  return { visits: 0, answers: 0, learners: new Set<string>() };
}

type Bucket = ReturnType<typeof newBucket>;
const toStat = (b: Bucket) => ({ visits: b.visits, activeLearners: b.learners.size, answers: b.answers });
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
const toNamed = (map: Map<string, number>) =>
  [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

/** Events arrive newest first, with one extra row to distinguish a full page from a truncated one. */
export function adminStats(
  period: Period, events: readonly Event[], registeredLearners: number, newLearners: number, limit = MAX_EVENTS,
) {
  const weekly = new Map<string, Bucket>();
  const daily = new Map<string, Bucket & { week: Bucket }>();
  for (const date of period.dates) {
    const monday = date.subtract({ days: date.dayOfWeek - 1 }).toString();
    const week = weekly.get(monday) ?? newBucket();
    weekly.set(monday, week);
    daily.set(date.toString(), { ...newBucket(), week });
  }
  const hourly = Array.from({ length: 24 }, newBucket);
  const weekdays = Array.from({ length: 7 }, newBucket);
  const heatmap = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const trainers = new Map<string, { answers: number; correct: number }>();
  const tabs = new Map<string, number>();
  const devices = new Map<string, number>();
  const browsers = new Map<string, number>();
  let correct = 0;
  let counted = 0;

  for (const event of events) {
    if (!event.learnerId || event.timestamp > period.timestamps.lte) continue;
    const local = localTime(event.timestamp, period.timeZone);
    const day = daily.get(local.toPlainDate().toString());
    if (!day) continue;
    if (++counted > limit) break;

    const weekday = local.dayOfWeek - 1;
    const hour = local.hour;
    for (const bucket of [day, day.week, hourly[hour], weekdays[weekday]]) {
      bucket.learners.add(event.learnerId);
      if (event.eventType === 'visit') bucket.visits++;
      if (event.eventType === 'quiz_answer') bucket.answers++;
    }

    if (event.eventType === 'visit') {
      heatmap[weekday][hour]++;
      const info = describeUserAgent(event.userAgent);
      bump(devices, info.device);
      bump(browsers, info.browser);
    } else if (event.eventType === 'quiz_answer') {
      const name = event.trainerType || 'other';
      const entry = trainers.get(name) ?? { answers: 0, correct: 0 };
      entry.answers++;
      if (event.isCorrect) {
        entry.correct++;
        correct++;
      }
      trainers.set(name, entry);
    } else if (event.eventType === 'tab_switch') {
      bump(tabs, event.trainerType || 'other');
    }
  }

  const daysPerLearner = new Map<string, number>();
  for (const day of daily.values()) {
    for (const learner of day.learners) bump(daysPerLearner, learner);
  }
  const activeLearners = daysPerLearner.size;
  const returningLearners = [...daysPerLearner.values()].filter((count) => count >= 2).length;
  const dailyStats = [...daily.entries()].map(([date, b]) => ({ date, ...toStat(b) }));
  const visits = dailyStats.reduce((sum, d) => sum + d.visits, 0);
  const answers = dailyStats.reduce((sum, d) => sum + d.answers, 0);
  const today = daily.get(period.today);

  return {
    days: daily.size,
    timeZone: period.timeZone,
    generatedAt: period.timestamps.lte.toISOString(),
    truncated: counted > limit,
    eventLimit: limit,
    totals: {
      registeredLearners,
      visits,
      activeLearners,
      visitsToday: today?.visits ?? 0,
      activeToday: today?.learners.size ?? 0,
      newLearners,
      answers,
      correct,
      accuracy: answers > 0 ? Math.round((correct / answers) * 100) : null,
      activeDays: dailyStats.filter((d) => d.visits > 0).length,
      avgVisitsPerDay: Math.round((visits / daily.size) * 10) / 10,
      returningLearners,
      returningRate: activeLearners > 0 ? Math.round((returningLearners / activeLearners) * 100) : 0,
    },
    daily: dailyStats,
    weekly: [...weekly.entries()].map(([weekStart, b]) => ({ weekStart, ...toStat(b) })),
    hourly: hourly.map((b, hour) => ({ hour, ...toStat(b) })),
    weekdays: weekdays.map((b, weekday) => ({ weekday, ...toStat(b) })),
    heatmap,
    trainers: [...trainers.entries()]
      .map(([trainer, t]) => ({
        trainer,
        ...t,
        accuracy: Math.round((t.correct / t.answers) * 100),
      }))
      .sort((a, b) => b.answers - a.answers),
    tabs: toNamed(tabs),
    devices: toNamed(devices),
    browsers: toNamed(browsers),
  };
}
