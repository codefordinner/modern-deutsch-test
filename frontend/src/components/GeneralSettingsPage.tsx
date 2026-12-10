import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Focus, Keyboard, Languages, Layers, Palette, Plus, RefreshCw, Tag, Target, Type, Volume2, X } from 'lucide-react';
import { useUISettings } from '../hooks/useUISettings';
import { MAX_DAILY_GOAL, useStudyPrefs } from '../utils/studyPrefs';
import { useSyncStatus } from '../hooks/useSrsSync';
import { getSyncStatus, markSyncSettingsChanged, syncNow } from '../utils/srsSync';
import { getErrorMessage } from '../api/request';
import { getReminderPreferences, saveReminderPreferences, type ReminderPreferences } from '../api/reminders';
import { validateReminderSchedule } from '../utils/reminderValidation';

interface GeneralSettingsPageProps {
  onClose: () => void;
  isLearnerSignedIn: boolean;
  focusReminders: boolean;
}

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export const GeneralSettingsPage: React.FC<GeneralSettingsPageProps> = ({ onClose, isLearnerSignedIn, focusReminders }) => {
  const [settings, updateSettings] = useUISettings();
  const [prefs, setPrefs] = useStudyPrefs();
  const syncStatus = useSyncStatus();
  const [goalDraft, setGoalDraft] = useState(String(prefs.dailyGoal));
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalStatus, setGoalStatus] = useState('');
  const [goalError, setGoalError] = useState('');
  const [reminders, setReminders] = useState<ReminderPreferences>({
    mode: 'off',
    schedule: [{ time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }],
    timezone: 'UTC',
  });
  const [reminderStatus, setReminderStatus] = useState('');
  const [reminderError, setReminderError] = useState('');
  const [reminderValidationErrors, setReminderValidationErrors] = useState<Record<number, { time?: string; days?: string }>>({});
  const [remindersLoading, setRemindersLoading] = useState(true);
  const reminderSettingsRef = useRef<HTMLFormElement>(null);
  const reminderFocusTarget = useRef<string | null>(null);

  useEffect(() => {
    if (!isLearnerSignedIn) return;
    getReminderPreferences()
      .then(setReminders)
      .catch((error: unknown) => setReminderError(getErrorMessage(error, 'Не удалось загрузить настройки напоминаний.')))
      .finally(() => setRemindersLoading(false));
  }, [isLearnerSignedIn]);

  useEffect(() => {
    if (!focusReminders) return;
    const frame = window.requestAnimationFrame(() => {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      reminderSettingsRef.current?.scrollIntoView({ behavior, block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusReminders]);

  useEffect(() => {
    const selector = reminderFocusTarget.current;
    if (!selector) return;
    reminderFocusTarget.current = null;
    const scheduleDetails = reminderSettingsRef.current?.querySelector<HTMLDetailsElement>('.reminder-schedule');
    if (scheduleDetails) scheduleDetails.open = true;
    reminderSettingsRef.current?.querySelector<HTMLInputElement>(selector)?.focus();
  }, [reminderValidationErrors]);

  const updateReminder = (partial: Partial<ReminderPreferences>) => {
    setReminderStatus('');
    setReminderError('');
    const next = { ...reminders, ...partial };
    setReminders(next);
    setReminderValidationErrors(next.mode === 'off' ? {} : validateReminderSchedule(next.schedule));
  };

  const saveReminders = async () => {
    setReminderError('');
    setReminderStatus('');
    if (reminders.mode !== 'off') {
      const errors = validateReminderSchedule(reminders.schedule);
      setReminderValidationErrors(errors);
      const firstInvalid = Object.entries(errors)[0];
      if (firstInvalid) {
        const [index, error] = firstInvalid;
        reminderFocusTarget.current = error.time ? `#reminder-time-${index}` : `input[name="reminder-days-${index}"]`;
        return;
      }
    }
    setReminderValidationErrors({});
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const saved = await saveReminderPreferences({
        ...reminders,
        schedule: reminders.mode === 'off'
          ? [{ time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }]
          : reminders.schedule,
        timezone,
      });
      setReminders(saved);
      setReminderStatus('Настройки напоминаний сохранены.');
    } catch (error) {
      setReminderError(getErrorMessage(error, 'Не удалось сохранить настройки напоминаний.'));
    }
  };

  const saveDailyGoal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setGoalStatus('');
    setGoalError('');
    const goal = Number(goalDraft);
    if (!Number.isInteger(goal) || goal < 0 || goal > MAX_DAILY_GOAL) {
      setGoalError(`Укажите целое число от 0 до ${MAX_DAILY_GOAL}.`);
      return;
    }
    if (!isLearnerSignedIn) {
      setGoalError('Войдите через Telegram, чтобы сохранить цель в аккаунте.');
      return;
    }

    setPrefs({ dailyGoal: Number(goalDraft) });
    markSyncSettingsChanged();
    setGoalSaving(true);
    await syncNow();
    const status = getSyncStatus();
    if (status.state === 'error') setGoalError(`${status.message}. Проверьте соединение и вход в аккаунт, затем сохраните цель ещё раз.`);
    else setGoalStatus('Цель сохранена.');
    setGoalSaving(false);
  };

  return (
    <section className="hub-page settings-page" aria-labelledby="general-settings-title">
      <button type="button" className="settings-back" onClick={onClose}>
        <ArrowLeft size={18} aria-hidden="true" /> Профиль
      </button>
      <div className="hub-heading">
        <span className="hub-eyebrow">BlitzDeutsch</span>
        <h2 id="general-settings-title">Настройки</h2>
        <p>Настройте напоминания и удобство занятий.</p>
      </div>

      <div className="settings-page-content">
        <form className="settings-card" aria-labelledby="goal-setting-title" method="post" onSubmit={(event) => void saveDailyGoal(event)}>
          <label className="setting-toggle-title" htmlFor="daily-goal-input" id="goal-setting-title">
            <Target size={16} /> Цель на день
          </label>
          <input
            id="daily-goal-input"
            name="dailyGoal"
            type="number"
            inputMode="numeric"
            className="text-input w-full"
            min={0}
            max={MAX_DAILY_GOAL}
            step={1}
            required
            value={goalDraft}
            onChange={(event) => {
              setGoalDraft(event.target.value);
              setGoalStatus('');
              setGoalError('');
            }}
          />
          <span className="setting-toggle-desc">Ответы во всех тренажёрах. 0 — без цели.</span>
          {goalError && <p className="status-msg status-msg--error" role="alert">{goalError}</p>}
          {goalStatus && <p className="status-msg status-msg--success" role="status">{goalStatus}</p>}
          <button type="submit" className="btn-secondary" disabled={goalSaving}>
            {goalSaving ? 'Сохраняем…' : 'Сохранить цель'}
          </button>
        </form>

        {isLearnerSignedIn && (
          <form
            className="settings-card reminder-settings"
            aria-labelledby="reminder-settings-title"
            ref={reminderSettingsRef}
            method="post"
            onSubmit={(event) => { event.preventDefault(); void saveReminders(); }}
          >
            <div className="reminder-heading">
              <div>
                <h3 id="reminder-settings-title" className="setting-toggle-title"><Bell size={16} /> Напоминания в Telegram</h3>
                  <span className="setting-toggle-desc">Напоминания приходят от Telegram-бота, через который вы вошли в аккаунт.</span>
              </div>
              <label className="reminder-switch">
                <input
                  type="checkbox"
                  checked={reminders.mode !== 'off'}
                  disabled={remindersLoading}
                  onChange={(event) => updateReminder({ mode: event.target.checked ? 'incomplete' : 'off' })}
                  aria-label="Включить напоминания в Telegram"
                />
                <span>{reminders.mode === 'off' ? 'Выключены' : 'Включены'}</span>
              </label>
            </div>

            {reminders.mode !== 'off' && (
              <>
                <fieldset className="reminder-mode">
                  <legend className="setting-field-label">Когда отправлять</legend>
                  <label className="reminder-mode-option">
                    <input
                      type="radio"
                      name="reminderMode"
                      value="incomplete"
                      checked={reminders.mode === 'incomplete'}
                      disabled={remindersLoading}
                      onChange={() => updateReminder({ mode: 'incomplete' })}
                    />
                    <span><strong>Если цель не выполнена</strong><small>Напомнить, только если дневная цель ещё не достигнута.</small></span>
                  </label>
                  <label className="reminder-mode-option">
                    <input
                      type="radio"
                      name="reminderMode"
                      value="always"
                      checked={reminders.mode === 'always'}
                      disabled={remindersLoading}
                      onChange={() => updateReminder({ mode: 'always' })}
                    />
                    <span><strong>Каждый выбранный день</strong><small>Напоминать независимо от числа ответов.</small></span>
                  </label>
                </fieldset>
                <details className="reminder-schedule">
                  <summary>Расписание: дни и время</summary>
                  <fieldset className="reminder-times">
                    <legend className="setting-field-label">Время и дни</legend>
                    {reminders.schedule.map((entry, index) => (
                      <div className="reminder-time-row" key={index}>
                        <label className="sr-only" htmlFor={`reminder-time-${index}`}>Время напоминания {index + 1}</label>
                        <input
                          id={`reminder-time-${index}`}
                          name="reminderTimes"
                          type="time"
                          className="text-input"
                          value={entry.time}
                          disabled={remindersLoading}
                          aria-invalid={reminderValidationErrors[index]?.time ? 'true' : undefined}
                          aria-describedby={reminderValidationErrors[index]?.time ? `reminder-time-error-${index}` : undefined}
                          onChange={(event) => updateReminder({
                            schedule: reminders.schedule.map((value, current) => current === index ? { ...value, time: event.target.value } : value),
                          })}
                        />
                        {reminderValidationErrors[index]?.time && (
                          <span id={`reminder-time-error-${index}`} className="field-error">
                            {reminderValidationErrors[index].time}
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn-secondary reminder-remove-time"
                          aria-label={`Удалить время ${entry.time}`}
                          disabled={reminders.schedule.length <= 1 || remindersLoading}
                          onClick={() => updateReminder({ schedule: reminders.schedule.filter((_, current) => current !== index) })}
                        >
                          <X size={16} />
                        </button>
                        <div className="reminder-day-list">
                          {WEEKDAYS.map((day, dayIndex) => (
                            <label key={day} className="reminder-day">
                              <input type="checkbox" name={`reminder-days-${index}`} checked={entry.days.includes(dayIndex)} disabled={remindersLoading}
                                aria-invalid={reminderValidationErrors[index]?.days ? 'true' : undefined}
                                aria-describedby={reminderValidationErrors[index]?.days ? `reminder-days-error-${index}` : undefined}
                                onChange={(event) => updateReminder({ schedule: reminders.schedule.map((value, current) => current !== index ? value : {
                                  ...value,
                                  days: event.target.checked ? [...value.days, dayIndex].sort((a, b) => a - b) : value.days.filter((value) => value !== dayIndex),
                                }) })} />
                              {day}
                            </label>
                          ))}
                        </div>
                        {reminderValidationErrors[index]?.days && (
                          <span id={`reminder-days-error-${index}`} className="field-error">
                            {reminderValidationErrors[index].days}
                          </span>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      className="btn-secondary reminder-add-time"
                      disabled={reminders.schedule.length >= 8 || remindersLoading}
                      onClick={() => updateReminder({ schedule: [...reminders.schedule, { time: '18:00', days: [1, 2, 3, 4, 5] }] })}
                    >
                      <Plus size={14} /> Добавить время
                    </button>
                    <span className="setting-toggle-desc">Время указано по часовому поясу устройства. До 8 напоминаний в день.</span>
                  </fieldset>
                </details>
              </>
            )}
            {reminderError && <p className="status-msg status-msg--error" role="alert">{reminderError}</p>}
            {reminderStatus && <p className="status-msg status-msg--success" role="status">{reminderStatus}</p>}
            <button type="submit" className="btn-secondary reminder-save" disabled={remindersLoading}>
              Сохранить напоминания
            </button>
          </form>
        )}

        <details className="settings-card settings-disclosure">
          <summary>Обучение</summary>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.useAdminSrsPromotionThreshold} onChange={(event) => updateSettings({ useAdminSrsPromotionThreshold: event.target.checked })} />
            <span><span className="setting-toggle-title"><Layers size={15} /> Учитывать порог повышения ящика</span><span className="setting-toggle-desc">Использовать число правильных ответов, заданное администратором. Настройка действует только на этом устройстве.</span></span>
          </label>
        </details>

        <details className="settings-card settings-disclosure">
          <summary>Внешний вид и звук</summary>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.highlightArticles} onChange={(event) => updateSettings({ highlightArticles: event.target.checked })} />
            <span><span className="setting-toggle-title"><Palette size={15} /> Подсвечивать артикли</span><span className="setting-toggle-desc">der — синий, die — красный, das — зелёный.</span></span>
          </label>
          <div className="settings-control">
            <label className="setting-toggle-title" htmlFor="audio-volume-input"><Volume2 size={15} /> Громкость озвучки: {Math.round(settings.audioVolume * 100)}%</label>
            <input id="audio-volume-input" type="range" min={0} max={1} step={0.05} value={settings.audioVolume} onChange={(event) => updateSettings({ audioVolume: Number(event.target.value) })} />
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.showCategoryHint} onChange={(event) => updateSettings({ showCategoryHint: event.target.checked })} />
            <span><span className="setting-toggle-title"><Tag size={15} /> Показывать категорию слова</span><span className="setting-toggle-desc">В тренажёрах «Слова» и «Артикли».</span></span>
          </label>
        </details>

        <details className="settings-card settings-disclosure">
          <summary>Ввод и удобство</summary>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.showUmlautBar} onChange={(event) => updateSettings({ showUmlautBar: event.target.checked })} />
            <span><span className="setting-toggle-title"><Type size={15} /> Панель умлаутов (ä ö ü ß)</span><span className="setting-toggle-desc">Удобно, если на клавиатуре телефона нет немецких букв.</span></span>
          </label>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.acceptUmlautSubstitutes} onChange={(event) => updateSettings({ acceptUmlautSubstitutes: event.target.checked })} />
            <span><span className="setting-toggle-title"><Languages size={15} /> Принимать ae / oe / ue / ss</span><span className="setting-toggle-desc">Считать эти сочетания заменой ä / ö / ü / ß.</span></span>
          </label>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.autoFocus} onChange={(event) => updateSettings({ autoFocus: event.target.checked })} />
            <span><span className="setting-toggle-title"><Focus size={15} /> Фокусировать новую карточку</span><span className="setting-toggle-desc">Отключите, если фокус мешает работе со скринридером.</span></span>
          </label>
          <label className="setting-toggle">
            <input type="checkbox" checked={settings.collapseKeyboardAfterAnswer} onChange={(event) => updateSettings({ collapseKeyboardAfterAnswer: event.target.checked })} />
            <span><span className="setting-toggle-title"><Keyboard size={15} /> Сворачивать клавиатуру после ответа</span></span>
          </label>
        </details>

        {isLearnerSignedIn && (
          <section className="settings-card settings-sync">
            <h3 className="setting-toggle-title"><RefreshCw size={15} /> Синхронизация</h3>
            <span className="setting-toggle-desc">Прогресс синхронизируется с вашим Telegram-аккаунтом.</span>
            <div className={`status-msg${syncStatus.state === 'error' ? ' status-msg--error' : syncStatus.state === 'ok' ? ' status-msg--success' : ''}`} role="status">
              {syncStatus.state === 'syncing' && 'Синхронизация…'}
              {syncStatus.state === 'ok' && `Синхронизировано в ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString('ru-RU')}`}
              {syncStatus.state === 'error' && syncStatus.message}
              {syncStatus.state === 'off' && 'Синхронизация ожидает запуска…'}
            </div>
          </section>
        )}
      </div>
    </section>
  );
};
