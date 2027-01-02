import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, LogOut, MessageCircle, Target } from 'lucide-react';
import { APP_TABS } from '../../config/tabs';
import type { AppTab } from '../../config/tabs';
import { MAX_DAILY_GOAL, useDailyCount, useStudyPrefs } from '../../utils/studyPrefs';
import { tabHref } from '../../hooks/useHashRoute';
import { getSyncStatus, markSyncSettingsChanged, syncNow } from '../../utils/srsSync';
import { useSyncStatus } from '../../hooks/useSrsSync';
import { getErrorMessage } from '../../api/request';
import { getLearnerProgress, type LearnerProgressDay } from '../../api/analytics';
import { ModeSwitch } from '../ModeSwitch';
import { ReminderSettingsSection } from '../ReminderSettingsSection';
import { MasteryChart } from '../MasteryChart';

const answerPlural = new Intl.PluralRules('ru-RU');
const answerForms: Record<Intl.LDMLPluralRule, string> = {
  zero: 'ответов',
  one: 'ответ',
  two: 'ответа',
  few: 'ответа',
  many: 'ответов',
  other: 'ответа',
};

const formatAnswerCount = (count: number) => `${count} ${answerForms[answerPlural.select(count)]}`;

const descriptions: Partial<Record<AppTab, string>> = {
  words: 'Пополняйте словарный запас и повторяйте слова по карточкам.',
  articles: 'Тренируйте der, die и das на существительных.',
  verbs: 'Закрепляйте формы немецких глаголов.',
  pronouns: 'Тренируйте личные местоимения во всех четырёх падежах.',
  numbers: 'Учитесь читать и записывать числа по-немецки.',
  time: 'Практикуйтесь на часах и времени.',
  pictures: 'Описывайте изображения на немецком языке.',
  listening: 'Слушайте немецкие тексты и отвечайте на вопросы.',
};

const groups: { title: string; tabs: AppTab[] }[] = [
  { title: 'Слова и грамматика', tabs: ['words', 'articles', 'verbs', 'pronouns'] },
  { title: 'Основы', tabs: ['numbers', 'time'] },
  { title: 'Практика', tabs: ['pictures', 'listening'] },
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

export function ProgressPage() {
  const [{ dailyGoal }, setPrefs] = useStudyPrefs();
  const syncStatus = useSyncStatus();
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
    activePeriods: summary.activePeriods + (day.answers > 0 ? 1 : 0),
  }), { answers: 0, correct: 0, activePeriods: 0 }), [history]);
  const chartScale = Math.max(1, dailyGoal, ...history.map((day) => day.answers));
  const peakAnswers = Math.max(0, ...history.map((day) => day.answers));
  const showGoalLine = dailyGoal > 0 && historyRange !== 'all';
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
              onClick={() => {
                setGoalDraft(String(dailyGoal));
                setGoalError('');
                setGoalStatus('');
                setIsEditingGoal(true);
              }}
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
              <div className="progress-goal-form-actions">
                <button className="btn-primary" type="submit" disabled={goalSaving}>{goalSaving ? 'Сохраняем…' : 'Сохранить цель'}</button>
                <button className="btn-secondary" type="button" onClick={() => { setGoalStatus(''); setIsEditingGoal(false); }}>Отмена</button>
              </div>
            </form>
          )}
          {goalStatus && <p className="status-msg status-msg--success" role="status">{goalStatus}</p>}
        </div>
       </section>
         <MasteryChart />
         <ReminderSettingsSection />
        <section className="settings-card settings-sync" aria-labelledby="progress-sync-title">
          <h3 id="progress-sync-title" className="setting-toggle-title">Синхронизация прогресса</h3>
          <span className="setting-toggle-desc">Прогресс синхронизируется с вашим Telegram-аккаунтом.</span>
          <div className={`status-msg${syncStatus.state === 'error' ? ' status-msg--error' : syncStatus.state === 'ok' ? ' status-msg--success' : ''}`} role="status">
            {syncStatus.state === 'syncing' && 'Синхронизация…'}
            {syncStatus.state === 'ok' && `Синхронизировано в ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString('ru-RU')}`}
            {syncStatus.state === 'error' && syncStatus.message}
            {syncStatus.state === 'off' && 'Синхронизация ожидает запуска…'}
          </div>
        </section>
      <section className="progress-history" aria-labelledby="progress-history-title">
        <div className="progress-history-heading">
          <div>
            <h3 id="progress-history-title">{historyRange === 'all' ? 'Вся доступная история' : historyRange === '7' ? 'Последние 7 дней' : 'Последние 30 дней'}</h3>
            <p>{historyRange === 'all' ? 'Ответы хранятся 365 дней. Первый месяц на графике может быть неполным.' : 'Ответы по дням'}</p>
          </div>
          {!historyLoading && !historyError && (
            <strong>
              {formatAnswerCount(historySummary.answers)} · {historyRange === 'all' ? 'Месяцев' : 'Дней'} с ответами: {historySummary.activePeriods}
            </strong>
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
              { value: 'all', label: 'Вся история (до года)' },
            ]}
          />
        </div>
        {historyLoading ? <p className="progress-history-message">Загружаем статистику…</p> :
          historyError ? <p className="progress-history-message" role="alert">{historyError}</p> :
            <figure className="progress-chart" aria-describedby="progress-chart-description">
              <figcaption id="progress-chart-description">
                Высота столбца — число ответов, зелёная часть — правильные ответы, красная — ошибки.
                {showGoalLine ? ` Линия отмечает дневную цель: ${dailyGoal} ответов.` : historyRange === 'all' ? ' История сгруппирована по месяцам.' : ' Дневная цель не настроена.'}
              </figcaption>
              <div className="progress-chart-scroll" role="region" aria-label={`Статистика ${historyRange === 'all' ? 'по месяцам' : 'по дням'}`}>
                <div
                  className="progress-chart-bars"
                  style={{ gridTemplateColumns: `repeat(${Math.max(1, history.length)}, minmax(0, 1fr))`, '--goal-position': `${showGoalLine ? 100 - dailyGoal / chartScale * 100 : 0}%` } as CSSProperties}
                  data-range={historyRange}
                >
                <span className="progress-chart-plot-overlay" aria-hidden="true">
                  {showGoalLine && <span className="progress-chart-goal-line"><span>Цель {dailyGoal}</span></span>}
                </span>
                {history.map((day) => {
                  const percent = day.answers ? Math.round(day.correct / day.answers * 100) : 0;
                  const periodLabel = historyRange === '7'
                    ? `${new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { weekday: 'short' }).replace('.', '')} ${day.date.slice(8)}`
                    : historyRange === 'all'
                    ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' })
                    : day.date.slice(8);
                  const details = `${historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}: ${formatAnswerCount(day.answers)}, верных ${day.correct}, ошибок ${day.answers - day.correct}, точность ${percent}%`;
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
                      <span className={`progress-chart-bar${day.answers === 0 ? ' is-zero' : ''}`} style={{ height: `${day.answers ? Math.max(2, day.answers / chartScale * 100) : 2}%` }}>
                        {day.answers > 0 && <>
                          <span className="progress-chart-correct" style={{ height: `${day.correct / day.answers * 100}%` }} />
                          <span className="progress-chart-wrong" style={{ height: `${(day.answers - day.correct) / day.answers * 100}%` }} />
                        </>}
                      </span>
                      <span className="progress-chart-label">{periodLabel}</span>
                      <span className="progress-chart-tooltip" aria-hidden="true">
                        <strong>{historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}</strong>
                        <span>{formatAnswerCount(day.answers)} · верно {day.correct}</span>
                        <span>Ошибок {day.answers - day.correct} · точность {percent}%</span>
                      </span>
                    </button>
                  );
                })}
                </div>
              </div>
              {showGoalLine && peakAnswers > dailyGoal && (
                <p className="progress-chart-goal-summary">Цель превышена: лучший день — {formatAnswerCount(peakAnswers)}, на {formatAnswerCount(peakAnswers - dailyGoal)} выше цели.</p>
              )}
              {selectedHistoryDay && (() => {
                const day = selectedHistoryDay;
                const percent = day.answers ? Math.round(day.correct / day.answers * 100) : 0;
                return (
                  <p className="progress-chart-selection" role="status">
                    <strong>{historyRange === 'all' ? new Date(`${day.date}T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) : day.date}</strong>: {formatAnswerCount(day.answers)} · верно {day.correct} · ошибок {day.answers - day.correct} · точность {percent}%
                  </p>
                );
              })()}
            </figure>
        }
        <div className="progress-overview">
          <article className="progress-stat"><span>Ответов за период</span><strong>{historyLoading || historyError ? '—' : historySummary.answers}</strong></article>
          <article className="progress-stat"><span>Точность за период</span><strong>{historyLoading || historyError ? '—' : `${historySummary.answers ? Math.round(historySummary.correct / historySummary.answers * 100) : 0}%`}</strong></article>
        </div>
      </section>
    </section>
  );
}

interface ProfilePageProps {
  isAdmin: boolean;
  onLogout: () => void;
  hideLogout: boolean;
}

export function ProfilePage({ isAdmin, onLogout, hideLogout }: ProfilePageProps) {
  return (
    <section className="hub-page" aria-labelledby="profile-title">
      <div className="profile-heading-row">
        <div className="hub-heading">
          <span className="hub-eyebrow">BlitzDeutsch</span>
          <h2 id="profile-title">Профиль</h2>
          <p>Информация о приложении и ваш аккаунт.</p>
        </div>
        {isAdmin && <span className="profile-admin-badge">Администратор</span>}
      </div>
      <div className="profile-actions">
        <a className="profile-action" href="https://t.me/garcheg" target="_blank" rel="noopener noreferrer">
          <span className="profile-action-icon"><MessageCircle size={19} aria-hidden="true" /></span>
          <span><strong>Обратная связь</strong><small>Напишите в Telegram: @garcheg</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </a>
        {!hideLogout && <button className="profile-action profile-action--danger" type="button" onClick={onLogout}>
          <span className="profile-action-icon"><LogOut size={19} aria-hidden="true" /></span>
          <span><strong>Выйти из аккаунта</strong><small>Завершить сеанс на этом устройстве</small></span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>}
      </div>
      <section className="profile-info" aria-labelledby="profile-about-title">
        <h3 id="profile-about-title">О приложении</h3>
        <p>BlitzDeutsch — тренажёр немецкого языка для русскоязычных. Практикуйте слова, грамматику, числа и аудирование, а карточки для повторения помогут закрепить изученное.</p>
        <p>Ваш прогресс синхронизируется с Telegram-аккаунтом.</p>
      </section>
    </section>
  );
}
