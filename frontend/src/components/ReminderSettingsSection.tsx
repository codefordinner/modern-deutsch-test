import { useEffect, useState } from 'react';
import { Bell, Plus, X } from 'lucide-react';
import { getReminderPreferences, saveReminderPreferences, type ReminderPreferences } from '../api/reminders';
import { getErrorMessage } from '../api/request';
import { validateReminderSchedule } from '../utils/reminderValidation';

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const DEFAULTS: ReminderPreferences = {
  mode: 'off',
  schedule: [{ time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }],
  timezone: 'UTC',
};

export function ReminderSettingsSection() {
  const [reminders, setReminders] = useState(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [validation, setValidation] = useState<Record<number, { time?: string; days?: string }>>({});

  useEffect(() => {
    let active = true;
    getReminderPreferences()
      .then((value) => { if (active) setReminders(value); })
      .catch((cause: unknown) => { if (active) setError(getErrorMessage(cause, 'Не удалось загрузить настройки напоминаний.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const update = (partial: Partial<ReminderPreferences>) => {
    const next = { ...reminders, ...partial };
    setReminders(next);
    setStatus('');
    setError('');
    setValidation(next.mode === 'off' ? {} : validateReminderSchedule(next.schedule));
  };

  const save = async () => {
    setError('');
    setStatus('');
    if (reminders.mode !== 'off') {
      const errors = validateReminderSchedule(reminders.schedule);
      setValidation(errors);
      if (Object.keys(errors).length) return;
    }
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      setReminders(await saveReminderPreferences({ ...reminders, timezone }));
      setStatus('Расписание сохранено.');
    } catch (cause) {
      setError(getErrorMessage(cause, 'Не удалось сохранить расписание напоминаний.'));
    }
  };

  return (
    <section className="progress-reminders settings-card" aria-labelledby="progress-reminders-title">
      <div className="reminder-heading">
        <div>
          <h3 id="progress-reminders-title" className="setting-toggle-title"><Bell size={16} /> Напоминания в Telegram</h3>
          <span className="setting-toggle-desc">Управляйте расписанием рядом с дневной целью.</span>
        </div>
        <span className={`reminder-state ${reminders.mode === 'off' ? '' : 'is-active'}`}>{reminders.mode === 'off' ? 'Пока не отправляются' : 'Будут отправляться'}</span>
      </div>
      <fieldset className="reminder-mode">
        <legend className="setting-field-label">Как напоминать</legend>
        {([
          { value: 'off', title: 'Не напоминать', description: 'Сообщения в Telegram выключены.' },
          { value: 'incomplete', title: 'Если цель не выполнена', description: 'Напомнить, только если дневная цель ещё не достигнута.' },
          { value: 'always', title: 'По расписанию', description: 'Напоминать в выбранные дни независимо от числа ответов.' },
        ] as const).map((option) => (
          <label className={`reminder-mode-option${reminders.mode === option.value ? ' is-selected' : ''}`} key={option.value}>
            <input type="radio" name="progressReminderMode" checked={reminders.mode === option.value} disabled={loading} onChange={() => update({ mode: option.value })} />
            <span><strong>{option.title}</strong><small>{option.description}</small></span>
          </label>
        ))}
      </fieldset>
      <fieldset className="reminder-times">
          <legend className="setting-field-label">Расписание: время и дни</legend>
          {reminders.schedule.map((entry, index) => (
            <div className="reminder-time-row" key={index}>
              <label className="sr-only" htmlFor={`progress-reminder-time-${index}`}>Время напоминания {index + 1}</label>
              <input id={`progress-reminder-time-${index}`} type="time" className="text-input" value={entry.time} disabled={loading} aria-invalid={validation[index]?.time ? 'true' : undefined} onChange={(event) => update({ schedule: reminders.schedule.map((value, current) => current === index ? { ...value, time: event.target.value } : value) })} />
              <button type="button" className="btn-secondary reminder-remove-time" aria-label={`Удалить время ${entry.time}`} disabled={reminders.schedule.length <= 1 || loading} onClick={() => update({ schedule: reminders.schedule.filter((_, current) => current !== index) })}><X size={16} /></button>
              <div className="reminder-day-list">
                 {WEEKDAYS.map((day, dayIndex) => <button key={day} type="button" className="reminder-day" aria-pressed={entry.days.includes(dayIndex)} disabled={loading} onClick={() => update({ schedule: reminders.schedule.map((value, current) => current !== index ? value : { ...value, days: entry.days.includes(dayIndex) ? value.days.filter((dayValue) => dayValue !== dayIndex) : [...value.days, dayIndex].sort((a, b) => a - b) }) })}>{day}</button>)}
              </div>
              {validation[index]?.time && <span className="field-error">{validation[index].time}</span>}
              {validation[index]?.days && <span className="field-error">{validation[index].days}</span>}
            </div>
          ))}
          <button type="button" className="btn-secondary reminder-add-time" disabled={reminders.schedule.length >= 8 || loading} onClick={() => update({ schedule: [...reminders.schedule, { time: '18:00', days: [1, 2, 3, 4, 5] }] })}><Plus size={14} /> Добавить время</button>
          <span className="setting-toggle-desc">Время указано по часовому поясу устройства. До 8 напоминаний в день.</span>
      </fieldset>
      {error && <p className="status-msg status-msg--error" role="alert">{error}</p>}
      {status && <p className="status-msg status-msg--success" role="status">{status}</p>}
      <button type="button" className="btn-primary reminder-save" disabled={loading} onClick={() => void save()}>{loading ? 'Загружаем…' : 'Сохранить настройки'}</button>
    </section>
  );
}
