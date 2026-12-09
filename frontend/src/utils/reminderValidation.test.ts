import { describe, expect, it } from 'vitest';
import { validateReminderSchedule } from './reminderValidation';

describe('validateReminderSchedule', () => {
  it('requires a time and at least one day for each schedule', () => {
    expect(validateReminderSchedule([
      { time: '', days: [] },
      { time: '09:30', days: [] },
      { time: '', days: [1, 3] },
      { time: '18:00', days: [2] },
    ])).toEqual({
      0: { time: 'Укажите время напоминания.', days: 'Выберите хотя бы один день.' },
      1: { days: 'Выберите хотя бы один день.' },
      2: { time: 'Укажите время напоминания.' },
    });
  });
});
