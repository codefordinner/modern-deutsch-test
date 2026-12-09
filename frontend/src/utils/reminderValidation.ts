import type { ReminderSchedule } from '../api/reminders';

export interface ReminderScheduleError {
  time?: string;
  days?: string;
}

export function validateReminderSchedule(
  schedule: readonly ReminderSchedule[],
): Record<number, ReminderScheduleError> {
  return Object.fromEntries(
    schedule.flatMap((entry, index) => {
      const error: ReminderScheduleError = {};
      if (!entry.time) error.time = 'Укажите время напоминания.';
      if (entry.days.length === 0) error.days = 'Выберите хотя бы один день.';
      return Object.keys(error).length > 0 ? [[index, error]] : [];
    }),
  );
}
