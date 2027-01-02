import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Clock, Eye, Flame, Monitor, RefreshCw, Target, Trash2, Users } from 'lucide-react';
import { getErrorMessage } from '../../api/request';
import { clearVisitStats, getStats } from '../../api/analytics';
import { useConfirm } from '../../hooks/useConfirm';
import { reportError, showToast } from '../../utils/toast';
import { ModeSwitch } from '../ModeSwitch';
import { ColumnChart, Heatmap } from './AnalyticsCharts';
import type { ChartItem } from './AnalyticsCharts';
import type { AnalyticsStats, NamedCount, StatsBucket } from '../../types';
import { ANALYTICS_TAB_LABELS } from '../../config/tabs';

const tabLabels = ANALYTICS_TAB_LABELS;

const deviceLabels: Record<string, string> = {
  mobile: '📱 Телефон',
  tablet: '📲 Планшет',
  desktop: '💻 Компьютер',
  bot: '🤖 Боты',
  unknown: 'Неизвестно',
};

type RangeKey = '7' | '30' | '90' | '365';
type Metric = 'visits' | 'activeLearners' | 'answers';

const METRIC_UNITS: Record<Metric, string> = { visits: 'визитов', activeLearners: 'активных учеников', answers: 'ответов' };
const WEEKDAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAY_LONG = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

/** 2025-03-07 → 07.03 */
const shortDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
/** 2025-03-07 → 07.03.2025 */
const fullDate = (iso: string) => `${shortDate(iso)}.${iso.slice(0, 4)}`;

interface HBarListProps {
  items: { key: string; label: string; value: number; display: string }[];
}

/** Horizontal bars; the longest value fills the track. */
const HBarList: React.FC<HBarListProps> = ({ items }) => {
  if (items.length === 0) return <div className="muted-note">Пока нет данных</div>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="hbar-list">
      {items.map((item) => (
        <div key={item.key} className="hbar-row">
          <div className="hbar-label">{item.label}</div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
          <div className="hbar-count">{item.display}</div>
        </div>
      ))}
    </div>
  );
};

const countItems = (list: NamedCount[], labels: Record<string, string>) =>
  list.map((c) => ({ key: c.name, label: labels[c.name] ?? c.name, value: c.count, display: String(c.count) }));

export const AnalyticsTab: React.FC = () => {
  const confirm = useConfirm();
  const [days, setDays] = useState<RangeKey>('30');
  const [metric, setMetric] = useState<Metric>('visits');
  const [stats, setStats] = useState<AnalyticsStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [clearing, setClearing] = useState(false);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const data = await getStats(Number(days));
      if (id === requestId.current) setStats(data);
    } catch (e) {
      console.error('Failed to load analytics stats:', e);
      if (id !== requestId.current) return;
      setStats(null);
      setError(getErrorMessage(e, 'Не удалось загрузить статистику'));
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }, [days]);

  useEffect(() => {
    const task = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(task);
  }, [load]);

  const clearVisits = async () => {
    if (!(await confirm('Удалить историю всех посещений за всё время? Ответы учеников и история прогресса сохранятся.', {
      title: 'Очистить статистику посещений',
      confirmLabel: 'Очистить',
      danger: true,
    }))) return;
    setClearing(true);
    // Discard any stats response started before the deletion.
    requestId.current += 1;
    try {
      await clearVisitStats();
      await load();
      showToast('Статистика посещений очищена', 'success');
    } catch (e) {
      reportError(e, 'Не удалось очистить статистику посещений');
    } finally {
      setClearing(false);
    }
  };

  if (!stats) {
    if (busy) return <div className="centered-message">Загрузка аналитики...</div>;
    return (
      <div className="state-card">
        <div className="state-text--flush">Не удалось загрузить статистику учеников.</div>
        {error && <div className="error-note">{error}</div>}
        <div className="muted-note state-text">
          Убедитесь, что backend пересобран и задеплоен с обновлённым /api/analytics/stats.
        </div>
        <button className="btn-secondary" onClick={() => void load()}><RefreshCw size={14} /> Повторить попытку</button>
      </div>
    );
  }

  const { totals } = stats;
  const unit = METRIC_UNITS[metric];
  const pick = (b: StatsBucket) => b[metric];

  const dailyItems: ChartItem[] = stats.daily.map((d) => ({
    label: shortDate(d.date),
    value: pick(d),
    title: fullDate(d.date),
  }));
  const weeklyItems: ChartItem[] = stats.weekly.map((w) => ({
    label: shortDate(w.weekStart),
    value: pick(w),
    title: `Неделя с ${fullDate(w.weekStart)}`,
  }));
  const hourlyItems: ChartItem[] = stats.hourly.map((h) => ({
    label: String(h.hour),
    value: pick(h),
    title: `${h.hour}:00–${h.hour}:59`,
  }));
  const weekdayItems: ChartItem[] = stats.weekdays.map((w) => ({
    label: WEEKDAY_SHORT[w.weekday] ?? String(w.weekday),
    value: pick(w),
    title: WEEKDAY_LONG[w.weekday] ?? String(w.weekday),
  }));

  const trainerItems = stats.trainers.map((t) => ({
    key: t.trainer,
    label: tabLabels[t.trainer] ?? t.trainer,
    value: t.answers,
    display: t.accuracy === null ? '—' : `${t.accuracy}%`,
  }));

  return (
    <div className="analytics-tab">
      <div className="stats-header">
        <h3 className="stats-title"><Users size={20} /> Аналитика учеников</h3>
        <button className="btn-secondary" onClick={() => void load()} disabled={busy || clearing}>
          <RefreshCw size={14} /> {busy ? 'Обновление…' : 'Обновить'}
        </button>
      </div>

      <div className="analytics-controls">
        <div className="analytics-control">
          <span className="submode-label">Период:</span>
          <ModeSwitch<RangeKey>
            ariaLabel="Период"
            value={days}
            onChange={setDays}
            options={[
              { value: '7', label: '7 дней' },
              { value: '30', label: '30 дней' },
              { value: '90', label: '90 дней' },
              { value: '365', label: 'Год' },
            ]}
          />
        </div>
        <div className="analytics-control">
          <span className="submode-label">Показатель:</span>
          <ModeSwitch<Metric>
            ariaLabel="Показатель"
            value={metric}
            onChange={setMetric}
            options={[
              { value: 'visits', label: 'Визиты' },
              { value: 'activeLearners', label: 'Активные ученики' },
              { value: 'answers', label: 'Ответы' },
            ]}
          />
        </div>
      </div>

      {stats.truncated && (
        <div className="panel panel--warning">
          {stats.eventLimit
            ? `Учтены только последние ${stats.eventLimit.toLocaleString('ru-RU')} событий за период.`
            : 'Учтена только часть событий за период.'}{' '}
          Данные в начале периода могут быть неполными. Это влияет на графики и итоговые показатели активности.
        </div>
      )}

      <div className="stat-cards analytics-priority-cards">
        <div className="card stat-card">
          <div className="stat-card-label">Активных учеников за период</div>
          <div className="stat-card-value stat-card-value--accent">{totals.activeLearners}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-card-label">Возвращались (2+ дня)</div>
          <div className="stat-card-value stat-card-value--accent">{totals.returningLearners} · {totals.returningRate}%</div>
        </div>
        <div className="card stat-card">
          <div className="stat-card-label">Точность ответов</div>
          <div className="stat-card-value stat-card-value--success">{totals.accuracy === null ? '—' : `${totals.accuracy}%`}</div>
        </div>
      </div>

      <details className="analytics-glossary">
        <summary>Словарик терминов</summary>
        <dl>
          <div><dt>SRS / Лейтнер</dt><dd>Повторение карточек с интервалами; «ящик» — уровень карточки в этой системе.</dd></div>
          <div><dt>Stammformen</dt><dd>Основные формы немецкого глагола, например инфинитив, Präteritum и Partizip II.</dd></div>
          <div><dt>Präteritum</dt><dd>Простое прошедшее время в немецком языке.</dd></div>
          <div><dt>Partizip II</dt><dd>Причастие прошедшего времени, используемое, например, в Perfekt.</dd></div>
          <div><dt>Hilfsverb</dt><dd>Вспомогательный глагол haben или sein, который используется в Perfekt.</dd></div>
          <div><dt>Точность</dt><dd>Доля правильных ответов среди всех ответов за выбранный период.</dd></div>
        </dl>
      </details>

      <details className="analytics-details">
        <summary>Подробная аналитика: визиты, графики и тренажёры</summary>
        <div className="analytics-details-content">
          <div className="stat-cards analytics-secondary-cards">
            <div className="card stat-card"><div className="stat-card-label">Визитов за период</div><div className="stat-card-value">{totals.visits}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Сегодня: визиты / активные ученики</div><div className="stat-card-value stat-card-value--success">{totals.visitsToday} / {totals.activeToday}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Всего Telegram-аккаунтов</div><div className="stat-card-value">{totals.registeredLearners}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Новых учеников за период</div><div className="stat-card-value stat-card-value--accent">{totals.newLearners}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Ответов в тренажёрах</div><div className="stat-card-value">{totals.answers}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Визитов в день (в среднем)</div><div className="stat-card-value">{totals.avgVisitsPerDay}</div></div>
            <div className="card stat-card"><div className="stat-card-label">Активных дней</div><div className="stat-card-value">{totals.activeDays} / {stats.days}</div></div>
          </div>

          <div className="card panel-card">
            <h4 className="panel-card-title"><CalendarDays size={16} /> По дням</h4>
            <ColumnChart items={dailyItems} unit={unit} ariaLabel="График по дням" />
          </div>

          <div className="card panel-card">
            <h4 className="panel-card-title"><CalendarDays size={16} /> По неделям (с понедельника)</h4>
            <p className="muted-note">В первой и последней неделе учтены только дни выбранного периода.</p>
            <ColumnChart items={weeklyItems} unit={unit} ariaLabel="График по неделям" />
          </div>

          <div className="analytics-grid">
            <div className="card panel-card">
              <h4 className="panel-card-title"><Clock size={16} /> По часам суток</h4>
              <ColumnChart items={hourlyItems} unit={unit} ariaLabel="График по часам" labelEvery={3} />
              <div className="muted-note">Часовой пояс: {stats.timeZone}</div>
            </div>
            <div className="card panel-card">
              <h4 className="panel-card-title"><CalendarDays size={16} /> По дням недели</h4>
              <ColumnChart items={weekdayItems} unit={unit} ariaLabel="График по дням недели" labelEvery={1} />
            </div>
          </div>

          <div className="card panel-card">
            <h4 className="panel-card-title"><Flame size={16} /> Когда заходят: день недели и час (визиты)</h4>
            <Heatmap matrix={stats.heatmap} rowLabels={WEEKDAY_SHORT} unit="визитов" />
          </div>

          <div className="analytics-grid">
            <div className="card panel-card">
              <h4 className="panel-card-title"><Target size={16} /> Тренажёры: ответы и точность</h4>
              <HBarList items={trainerItems} />
              <div className="muted-note analytics-note">Длина полосы — число ответов, справа — доля верных.</div>
            </div>
            <div className="card panel-card">
              <h4 className="panel-card-title"><Eye size={16} /> Популярные разделы (переходы)</h4>
              <HBarList items={countItems(stats.tabs, tabLabels)} />
            </div>
            <div className="card panel-card">
              <h4 className="panel-card-title"><Monitor size={16} /> Устройства</h4>
              <HBarList items={countItems(stats.devices, deviceLabels)} />
            </div>
            <div className="card panel-card">
              <h4 className="panel-card-title"><Monitor size={16} /> Браузеры</h4>
              <HBarList items={countItems(stats.browsers, {})} />
            </div>
          </div>
        </div>
      </details>
      <button type="button" className="btn-secondary" disabled={busy || clearing} onClick={() => void clearVisits()}>
        <Trash2 size={14} /> {clearing ? 'Очистка…' : 'Очистить статистику посещений'}
      </button>
    </div>
  );
};
