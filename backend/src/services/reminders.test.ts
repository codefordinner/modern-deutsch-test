import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReminderPreferences, zonedReminderTime } from './reminders';

test('reminder preferences validate and normalize the schedule', () => {
    assert.deepEqual(normalizeReminderPreferences({
      mode: 'always',
      schedule: [
        { time: '18:00', days: [1, 0, 1] },
        { time: '09:15', days: [1, 0, 1] },
        { time: '18:00', days: [1, 0, 1] },
      ],
      timezone: 'Europe/Berlin',
    }), {
      mode: 'always',
      schedule: [
        { time: '09:15', days: [0, 1] },
        { time: '18:00', days: [0, 1] },
      ],
      timezone: 'Europe/Berlin',
    });
});

test('reminder preferences reject invalid time, day and time zone values', () => {
    assert.equal(normalizeReminderPreferences({
      mode: 'always', schedule: [{ time: '24:00', days: [1] }], timezone: 'UTC',
    }), null);
    assert.equal(normalizeReminderPreferences({
      mode: 'always', schedule: [{ time: '09:00', days: [7] }], timezone: 'UTC',
    }), null);
    assert.equal(normalizeReminderPreferences({
      mode: 'always', schedule: [{ time: '09:00', days: [1] }], timezone: 'Not/AZone',
    }), null);
});

test('zonedReminderTime uses the learner timezone, including day boundaries', () => {
    assert.deepEqual(zonedReminderTime(new Date('2026-01-04T23:30:00.000Z'), 'Europe/Berlin'), {
      date: '2026-01-05',
      minute: '00:30',
      day: 1,
    });
});

test('takeDueReminders retries until delivery is acknowledged and resets completed goals next day', async (t) => {
  const { prisma } = await import('../db');
  const suffix = `${Date.now()}-${Math.random()}`;
  const completedUser = await prisma.telegramUser.create({
    data: { telegramId: `reminder-complete-${suffix}` },
  });
  const noGoalUser = await prisma.telegramUser.create({
    data: { telegramId: `reminder-no-goal-${suffix}` },
  });
  const snoozedUser = await prisma.telegramUser.create({
    data: { telegramId: `reminder-snoozed-${suffix}` },
  });
  const bannedUser = await prisma.telegramUser.create({
    data: { telegramId: `reminder-banned-${suffix}`, isBanned: true },
  });
  t.after(async () => {
    await prisma.telegramUser.deleteMany({ where: { id: { in: [completedUser.id, noGoalUser.id, snoozedUser.id, bannedUser.id] } } });
    await prisma.$disconnect();
  });
  const sharedProgress = (dailyGoal: number, count: number) => JSON.stringify({
    settings: { dailyGoal },
    daily: { day: '2026-01-04', count },
  });
  await prisma.learnerProgress.createMany({
    data: [
      { userId: completedUser.id, data: sharedProgress(5, 5) },
      { userId: noGoalUser.id, data: sharedProgress(0, 0) },
      { userId: snoozedUser.id, data: sharedProgress(5, 5) },
    ],
  });
  await prisma.reminderSettings.createMany({
    data: [completedUser, noGoalUser, bannedUser].map(({ id }) => ({
      userId: id,
      mode: 'incomplete',
      times: '["09:00"]',
      days: '[0,1,2,3,4,5,6]',
      timezone: 'UTC',
    })),
  });

  const now = new Date('2026-01-04T09:00:00.000Z');
  await prisma.reminderSettings.create({
    data: {
      userId: snoozedUser.id,
      mode: 'incomplete',
      times: '["09:00"]',
      days: '[0,1,2,3,4,5,6]',
      timezone: 'UTC',
      snoozeUntil: new Date(now.getTime() - 60_000),
    },
  });
  const reminders = await import('./reminders');
  const first = await reminders.takeDueReminders(now);
  assert.deepEqual(first.map(({ telegramId }) => telegramId), [noGoalUser.telegramId]);
  assert.equal((await prisma.reminderSettings.findUnique({ where: { userId: snoozedUser.id } }))?.snoozeUntil, null);
  assert.deepEqual(await reminders.takeDueReminders(now), first);
  assert.equal(await reminders.markReminderSent(noGoalUser.telegramId, first[0].slot), true);
  assert.deepEqual(await reminders.takeDueReminders(now), []);

  const tomorrow = await reminders.takeDueReminders(new Date('2026-01-05T09:00:00.000Z'));
  assert.deepEqual(
    tomorrow.map(({ telegramId }) => telegramId).sort(),
    [completedUser.telegramId, noGoalUser.telegramId, snoozedUser.telegramId].sort(),
  );
  for (const reminder of tomorrow) {
    assert.equal(await reminders.markReminderSent(reminder.telegramId, reminder.slot), true);
  }
  assert.deepEqual(await reminders.takeDueReminders(new Date('2026-01-05T09:00:00.000Z')), []);
});
