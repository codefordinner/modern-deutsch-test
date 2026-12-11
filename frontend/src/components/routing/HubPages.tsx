import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bell, LogOut, RotateCcw, Settings, SunMoon, Target } from 'lucide-react';
import { APP_TABS, SCORED_TABS } from '../../config/tabs';
import type { AppTab } from '../../config/tabs';
import type { Scores } from '../../hooks/useScores';
import { MAX_DAILY_GOAL, useDailyCount, useStudyPrefs } from '../../utils/studyPrefs';
import { tabHref } from '../../hooks/useHashRoute';
import { getSyncStatus, markSyncSettingsChanged, syncNow } from '../../utils/srsSync';
import { getErrorMessage } from '../../api/request';
import { getLearnerProgress, type LearnerProgressDay } from '../../api/analytics';
import { ModeSwitch } from '../ModeSwitch';
import { useConfirm } from '../../hooks/useConfirm';

const descriptions: Partial<Record<AppTab, string>> = {
  words: 'Пополняйте словарный запас и повторяйте слова по карточкам.',
  articles: 'Тренируйте der, die и das на существительных.',
  verbs: 'Закрепляйте формы немецких глаголов.',
  numbers: 'Учитесь читать и записывать числа по-немецки.',
  time: 'Практикуйтесь на часах и времени.',
  pictures: 'Описывайте изображения на немецком языке.',
};

const groups: { title: string; tabs: AppTab[] }[] = [
  { title: 'Слова и грамматика', tabs: ['words', 'articles', 'verbs'] },
  { title: 'Основы', tabs: ['numbers', 'time'] },
  { title: 'Практика', tabs: ['pictures'] },
];

export function TrainerCatalog() {
  return (
    <section className="hub-page" aria-labelledby="trainer-catalog-title">
      <div className="hub-heading">
        <span className="hub-eyebrow">BlitzDeutsch</span>
        <h2 id="trainer-catalog-title">Что будем тренировать?</h2>
        <p>Выберите режим и продолжайте заниматься в своём темпе.</p>
      </div>
      {groups.map((group, index) => (
        <section className="trainer-group" key={group.title} aria-labelledby={`trainer-group-${index}`}>
          <h3 id={`trainer-group-${index}`}>{group.title}</h3>
          <div className="trainer-card-grid">
            {group.tabs.map((id) => {
              const tab = APP_TABS.find((item) => item.id === id);
              if (!tab) return null;
              const Icon = tab.icon;
              return (
                <a className="trainer-hub-card" href={tabHref(tab.id)} key={tab.id}>
                  <span className="trainer-hub-icon"><Icon size={22} aria-hidden="true" /></span>
                  <span className="trainer-hub-copy">
                    <strong>{tab.label}</strong>
                    <span>{descriptions[tab.id]}</span>
                  </span>
                  <ArrowRight className="trainer-hub-arrow" size={18} aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}

interface ProgressPageProps {
  scores: Scores;
  onOpenReminders: () => void;
}

export function ProgressPage({ scores, onOpenReminders }: ProgressPageProps) {
  const [{ dailyGoal }, setPrefs] = useStudyPrefs();
  const answeredToday = useDailyCount();
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(String(dailyGoal));
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalError, setGoalError] = useState('');
  const [goalStatus, setGoalStatus] = useState('');
  const [history, setHistory] = useState<LearnerProgressDay[]>([]);
  const [historyRange, setHistoryRange] = useState<'7' | '30' | 'all'>('7');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const goalProgress = dailyGoal > 0 ? Math.min(100, Math.round((answeredToday / dailyGoal) * 100)) : 0;
  const historySummary = useMemo(() => history.reduce((summary, day) => ({
    answers: summary.answers + day.answers,
    correct: summary.correct + day.correct,
    activeDays: summary.activeDays + (day.answers > 0 ? 1 : 0),
  }), { answers: 0, correct: 0, activeDays: 0 }), [history]);
  const maxDailyAnswers = Math.max(1, ...history.map((day) => day.answers));
  const selectedHistoryDay = history.find((day) => day.date === selectedHistoryDate);

  useEffect(() => {
    let active = true;
    getLearnerProgress(historyRange).then((days) => {
      if (active) {
        setHistory(days);
        setHistoryError('');
      }
    }).catch((error: unknown) => {
      if (active) setHistoryError(getErrorMessage(error, 'Не удалось загрузить историю ответов.'));
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, [historyRange]);

  return (
    <section className="hub-page" aria-labelledby="progress-title">
      <div className="hub-heading">
        <span className="hub-eyebrow">Ваше обучение</span>
        <h2 id="progress-title">Прогресс</h2>
        <p>Небольшие занятия каждый день помогают двигаться вперёд.</p>
      </div>
      <section className="progress-goal-card" aria-labelledby="daily-goal-title">
        <div className="progress-goal-icon"><Target size={22} aria-hidden="true" /></div>
        <div className="progress-goal-content">
          <div className="progress-goal-heading">
            <div><h3 id="daily-goal-title">Цель на сегодня</h3><p>{dailyGoal > 0 ? 'Ответы за сегодня во всех тренажёрах' : 'Цель пока не настроена'}</p></div>
            <strong>{dailyGoal > 0 ? `${answeredToday} / ${dailyGoal}` : `${answeredToday} ответов`}</strong>
          </div>
          {dailyGoal > 0 && (
            <div className="daily-goal-track" role="progressbar" aria-label="Выполнение цели на сегодня" aria-valuemin={0} aria-valuemax={dailyGoal} aria-valuenow={Math.min(answeredToday, dailyGoal)}>
              <div className={`daily-goal-fill ${goalProgress >= 100 ? 'is-done' : ''}`} style={{ width: `${goalProgress}%` }} />
            </div>
          )}
          {dailyGoal > 0 && goalProgress >= 100 && <p className="daily-goal-done">Цель выполнена — отлично! 🎉</p>}
          {!isEditingGoal ? (
            <button
              className="btn-secondary progress-goal-edit"
              type="button"
              onClick={() => { setGoalDraft(String(dailyGoal)); setIsEditingGoal(true); }}
            >
              Изменить цель
            </button>
          ) : (
            <form
              className="progress-goal-form"
              onSubmit={(event) => {
                event.preventDefault();
                const goal = Number(goalDraft);
                setGoalError('');
                setGoalStatus('');
                if (!Number.isInteger(goal) || goal < 0 || goal > MAX_DAILY_GOAL) {
                  setGoalError(`Укажите целое число от 0 до ${MAX_DAILY_GOAL}.`);
                  return;
                }
                setGoalSaving(true);
                setPrefs({ dailyGoal: goal });
                markSyncSettingsChanged();
                void syncNow().then(() => {
                  const status = getSyncStatus();
                  if (status.state === 'error') {
                    setGoalError(`${status.message}. Проверьте соединение и вход в аккаунт, затем сохраните цель ещё раз.`);
                  } else if (status.state === 'off') {
                    setGoalError('Войдите через Telegram, чтобы сохранить цель в аккаунте.');
                  } else {
                    setGoalStatus('Цель сохранена.');
                    setIsEditingGoal(false);
                  }
                }).finally(() => setGoalSaving(false));
              }}
            >
              <label htmlFor="progress-daily-goal">Цель в ответах за день</label>
              <span className="setting-toggle-desc">Укажите число от 0 до {MAX_DAILY_GOAL}. 0 — без цели.</span>
              <input
                className="text-input"
                id="progress-daily-goal"
                name="dailyGoal"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_DAILY_GOAL}
                step={1}
                required
                value={goalDraft}
                onChange={(event) => setGoalDraft(event.target.value)}
              />
              {goalError && <p className="status-msg status-msg--error" role="alert">{goalError}</p>}
              {goalStatus && <p className="status-msg status-msg--success" role="status">{goalStatus}</p>}
              <div className="progress-goal-form-actions">
                <button className="btn-primary" type="submit" disabled={goalSaving}>{goalSaving ? 'Сохраняем…' : 'Сохранить цель'}</button>
                <button className="btn-secondary" type="button" onClick={() => setIsEditingGoal(false)}>Отмена</button>
              </div>
            </form>
          )}
        </div>
       </section>
       <button className="progress-settings-link" type="button" onClick={onOpenReminders}>
         Настроить график напоминаний <ArrowRight size={16} aria-hidden="true" />
       </button>
      <div className="progress-overview">
        <article className="progress-stat"><span>Ответов за выбранный период</span><strong>{historyLoading || historyError ? '—' : historySummary.answers}</strong></article>
        <article className="progress-stat"><span>Точность за выбранный период</span><strong>{historyLoading || historyError ? '—' : `${historySummary.answers ? Math.round(historySummary.correct / historySummary.answers * 100) : 0}%`}</strong></article>
      </div>
      <section className="progress-history" aria-labelledby="progress-history-title">
        <div className="progress-history-heading">
          <div>
            <h3 id="progress-history-title">{historyRange === 'all' ? 'За всё время' : `За последние ${historyRange} дней`}</h3>
            <p>{historyRange === 'all' ? 'Ответы и точность по месяцам' : 'Ответы и точность по дням'}</p>
          </div>
          {!historyLoading && !historyError && (
            <strong>{historySummary.answers} ответов · {historySummary.activeDays} активных дней</strong>
          )}
        </div>
        <div className="progress-history-range">
          <ModeSwitch<'7' | '30' | 'all'>
            ariaLabel="Период статистики"
            value={historyRange}
            onChange={(range) => {
              if (range === historyRange) return;
              setSelectedHistoryDate(null);
              setHistoryLoading(true);
              setHistoryError('');
              setHistoryRange(range);
            }}
            options={[
              { value: '7', label: '7 дней' },
              { value: '30', label: '30 дней' },
              { value: 'all', label: 'Всё время' },
            ]}
          />
        </div>
        {historyLoading ? <p className="progress-history-message">Загружаем статистику…</p> :
          historyError ? <p className="progress-history-message" role="alert">{historyError}</p> :
            <figure className="progress-chart" aria-describedby="progress-chart-description">
              <figcaption id="progress-chart-description">
                Высота столбца показывает число ответов за день; выделенная часть — правильные ответы, контрастная — ошибки.
                Точность за период: {historySummary.answers ? Math.round(historySummary.correct / historySummary.answers * 100) : 0}%.
              </figcaption>
              <div className="progress-chart-scroll" role="region" aria-label={`Статистика ${historyRange === 'all' ? 'по месяцам' : 'по дням'}`}>
                <div
                  className="progress-chart-bars"
                  style={{ gridTemplateColumns: `repeat(${Math.max(1, history.length)}, minmax(0, 1fr))` }}
                  data-range={historyRange}
                >
                {history.map((day) => {
                  const percent = day.answers ? Math.round(day.correct / day.answers * 100) : 0;
                  const periodLabel = historyRange === 'all'
                    ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' })
                    : day.date.slice(8);
                  const details = `${historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}: ${day.answers} ответов, верных ${day.correct}, ошибок ${day.answers - day.correct}, точность ${percent}%`;
                  return (
                    <button
                      type="button"
                      className="progress-chart-day"
                      key={day.date}
                      aria-pressed={selectedHistoryDate === day.date}
                      onClick={() => setSelectedHistoryDate((selected) => selected === day.date ? null : day.date)}
                      title={details}
                      aria-label={details}
                    >
                      <span className="progress-chart-bar" style={{ height: `${day.answers ? Math.max(4, day.answers / maxDailyAnswers * 100) : 0}%` }}>
                        {day.answers > 0 && <>
                          <span className="progress-chart-correct" style={{ height: `${day.correct / day.answers * 100}%` }} />
                          <span className="progress-chart-wrong" style={{ height: `${(day.answers - day.correct) / day.answers * 100}%` }} />
                        </>}
                      </span>
                      <span className="progress-chart-label">{periodLabel}</span>
                      <span className="progress-chart-tooltip" aria-hidden="true">
                        <strong>{historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}</strong>
                        <span>{day.answers} ответов · верно {day.correct}</span>
                        <span>Ошибок {day.answers - day.correct} · точность {percent}%</span>
                      </span>
                    </button>
                  );
                })}
                </div>
              </div>
              {selectedHistoryDay && (() => {
                const day = selectedHistoryDay;
                const percent = day.answers ? Math.round(day.correct / day.answers * 100) : 0;
                return (
                  <p className="progress-chart-selection" role="status">
                    <strong>{historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}</strong>: {day.answers} ответов · верно {day.correct} · ошибок {day.answers - day.correct} · точность {percent}%
                  </p>
                );
              })()}
            </figure>
        }
      </section>
      <section className="trainer-group" aria-labelledby="progress-by-trainer">
        <h3 id="progress-by-trainer">По тренажёрам за всё время</h3>
        <div className="progress-list">
          {Object.entries(scores).map(([id, score]) => {
            const tabId = id as keyof Scores;
            const percent = score.total ? Math.round((score.correct / score.total) * 100) : 0;
            return (
              <a className="progress-row" href={tabHref(tabId)} key={id}>
                <span>{APP_TABS.find((tab) => tab.id === tabId)?.pageTitle ?? tabId}</span>
                <strong>{score.total ? `${percent}% · ${score.correct}/${score.total}` : 'Пока нет ответов'}</strong>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            );
          })}
        </div>
      </section>
    </section>
  );
}

interface ProfilePageProps {
  scores: Scores;
  resetScore: (tab: keyof Scores) => void;
  isAdmin: boolean;
  onOpenSettings: () => void;
  onOpenReminders: () => void;
  onToggleTheme: () => void;
  isDark: boolean;
  onLogout: () => void;
  hideLogout: boolean;
}

export function ProfilePage({ scores, resetScore, isAdmin, onOpenSettings, onOpenReminders, onToggleTheme, isDark, onLogout, hideLogout }: ProfilePageProps) {
  const confirm = useConfirm();
  return (
    <section className="hub-page" aria-labelledby="profile-title">
      <div className="profile-heading-row">
        <div className="hub-heading">
          <span className="hub-eyebrow">BlitzDeutsch</span>
          <h2 id="profile-title">Профиль</h2>
          <p>Аккаунт и настройки приложения.</p>
        </div>
        {isAdmin && <span className="profile-admin-badge">Администратор</span>}
      </div>
      <div className="profile-actions">
        <button className="profile-action" type="button" onClick={onOpenSettings}>
          <span className="profile-action-icon"><Settings size={19} aria-hidden="true" /></span>
          <span><strong>Настройки приложения</strong><small>Звук, клавиатура и внешний вид тренажёров</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <button className="profile-action" type="button" onClick={onOpenReminders}>
          <span className="profile-action-icon"><Bell size={19} aria-hidden="true" /></span>
          <span><strong>Напоминания</strong><small>Настроить дни и время уведомлений в Telegram</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <button className="profile-action" type="button" onClick={onToggleTheme}>
          <span className="profile-action-icon"><SunMoon size={19} aria-hidden="true" /></span>
          <span><strong>Оформление</strong><small>Только на этом устройстве · Сейчас включена {isDark ? 'тёмная' : 'светлая'} тема</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        {!hideLogout && <button className="profile-action profile-action--danger" type="button" onClick={onLogout}>
          <span className="profile-action-icon"><LogOut size={19} aria-hidden="true" /></span>
          <span><strong>Выйти из аккаунта</strong><small>Завершить сеанс на этом устройстве</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>}
      </div>
      <section className="profile-data" aria-labelledby="profile-data-title">
        <h3 id="profile-data-title">Данные</h3>
        <p>Статистика тренажёров за всё время синхронизируется с аккаунтом.</p>
        <div className="profile-data-list">
          {SCORED_TABS.map((tabId) => {
            const trainerName = APP_TABS.find((tab) => tab.id === tabId)?.pageTitle ?? tabId;
            const score = scores[tabId];
            return (
              <div className="profile-data-row" key={tabId}>
                <span>{trainerName}</span>
                <span>{score.correct}/{score.total}</span>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={async () => {
                    if (await confirm(`Сбросить статистику тренажёра «${trainerName}»? Все ответы и точность этого тренажёра будут обнулены.`, {
                      title: 'Сбросить статистику',
                      confirmLabel: 'Сбросить',
                      danger: true,
                    })) resetScore(tabId);
                  }}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Сбросить
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </section>
  );
}
