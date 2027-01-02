import test from 'node:test';
import assert from 'node:assert/strict';
import { adminStats, learnerHistory, statsPeriod, statsTimeZone } from './analytics';

const answer = (time: string, learnerId = 'a', isCorrect = true) => ({
  timestamp: new Date(time), learnerId, isCorrect, eventType: 'quiz_answer', trainerType: 'words', userAgent: null,
});

test('calendar periods start at local midnight and include zero days across DST', () => {
  for (const [zone, now, firstDay, midnight, range] of [
    ['Europe/Berlin', '2026-03-31T22:30:00Z', '2026-03-26', '2026-03-25T23:00:00.000Z', 7],
    ['America/New_York', '2026-11-04T04:30:00Z', '2026-10-05', '2026-10-05T04:00:00.000Z', 30],
    ['Pacific/Kiritimati', '2026-01-01T10:00:00Z', '2025-12-27', '2025-12-26T10:00:00.000Z', 7],
  ] as const) {
    const period = statsPeriod(range, zone, new Date(now));
    assert.equal(period.timestamps.gte?.toISOString(), midnight);
    const days = learnerHistory(period, [
      answer(new Date(Date.parse(midnight) - 1).toISOString()),
      answer(midnight),
      answer(now, 'a', false),
      answer(new Date(Date.parse(now) + 86_400_000).toISOString()),
    ]);
    assert.equal(days.length, range);
    assert.deepEqual(days[0], { date: firstDay, answers: 1, correct: 1 });
    assert.equal(days.at(-1)?.answers, 1);
    assert.equal(days.at(-1)?.correct, 0);
    assert.ok(days.slice(1, -1).every((day) => day.answers === 0));
    assert.equal(new Set(days.map((day) => day.date)).size, range);
  }
});

test('monthly history uses local month boundaries and keeps all retained answers', () => {
  const period = statsPeriod('all', 'Europe/Berlin', new Date('2026-04-02T00:00:00Z'));
  assert.deepEqual(learnerHistory(period, [
    answer('2026-03-31T22:00:00Z'),
    answer('2026-03-31T21:59:59Z', 'a', false),
    answer('2026-03-01T12:00:00Z'),
  ]), [
    { date: '2026-03-01', answers: 2, correct: 1 },
    { date: '2026-04-01', answers: 1, correct: 1 },
  ]);
  assert.deepEqual(learnerHistory(period, []), []);
});

test('admin totals and charts count both repeated hours but only selected local days', () => {
  const period = statsPeriod(7, 'America/New_York', new Date('2026-11-01T12:00:00Z'));
  const stats = adminStats(period, [
    answer('2026-11-01T06:30:00Z'),
    answer('2026-11-01T05:30:00Z', 'a', false),
    { ...answer('2026-10-26T04:00:00Z'), eventType: 'visit' },
    { ...answer('2026-10-26T04:00:00Z', 'b'), eventType: 'tab_switch' },
    answer('2026-10-26T03:59:59Z', 'b'),
    answer('2026-10-26T03:59:59Z', 'outside'),
  ], 3, 0);
  assert.equal(stats.totals.activeLearners, 2);
  assert.equal(stats.totals.returningLearners, 1);
  assert.equal(stats.totals.returningRate, 50);
  assert.equal(stats.totals.accuracy, 50);
  assert.equal(stats.hourly[1].answers, 2);
  assert.equal(stats.hourly[1].activeLearners, 1);
  assert.equal(stats.heatmap[0][0], 1);
  assert.deepEqual(stats.weekly, [{ weekStart: '2026-10-26', visits: 1, answers: 2, activeLearners: 2 }]);
});

test('the event cap only flags missing events, including in a partial first week', () => {
  const period = statsPeriod(7, 'UTC', new Date('2026-04-01T12:00:00Z'));
  const events = [answer('2026-04-01T12:00:00Z'), answer('2026-03-26T00:00:00Z')];
  const full = adminStats(period, [...events, answer('2026-03-25T23:59:59Z')], 1, 0, 2);
  assert.equal(full.truncated, false);
  assert.deepEqual(full.weekly.map((week) => week.answers), [1, 1]);
  const partial = adminStats(period, events, 1, 0, 1);
  assert.equal(partial.truncated, true);
  assert.equal(partial.totals.answers, 1);
  assert.equal(partial.totals.returningLearners, 0);
  assert.equal(partial.daily[0].answers, 0);
});

test('unknown time zones fall back to the server zone', () => {
  assert.equal(statsTimeZone('invalid/zone'), Intl.DateTimeFormat().resolvedOptions().timeZone);
});
