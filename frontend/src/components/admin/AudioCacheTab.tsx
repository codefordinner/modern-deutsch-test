import React, { useEffect, useState } from 'react';
import { AudioLines, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { clearAudioCache, fillMissingAudioCache, getAudioCacheStats, getAudioRegenerationJob, previewAudioSettings, regenerateWordAudio } from '../../api/audio';
import { fetchAudioSettings, resetAudioSettings, saveAudioSettings } from '../../api/settings';
import type { AudioCacheStats, AudioRegenerationJob } from '../../api/audio';
import type { AudioKind, AudioSettings } from '../../api/settings';
import { reportError, showToast } from '../../utils/toast';
import { useConfirm } from '../../hooks/useConfirm';

const DEFAULTS: AudioSettings = { voice: 'de_DE-thorsten-medium', lengthScale: 1, noiseScale: 0.667, noiseWScale: 0.8, sentenceSilence: 0 };
const KINDS: { kind: AudioKind; label: string }[] = [
  { kind: 'word', label: 'Слова' },
  { kind: 'sentence', label: 'Примеры слов' },
  { kind: 'passage', label: 'Аудирование' },
];

export const AudioCacheTab: React.FC = () => {
  const confirm = useConfirm();
  const [stats, setStats] = useState<AudioCacheStats | null>(null);
  const [kind, setKind] = useState<AudioKind>('word');
  const [drafts, setDrafts] = useState<Partial<Record<AudioKind, AudioSettings>>>({});
  const [saved, setSaved] = useState<Partial<Record<AudioKind, AudioSettings>>>({});
  const settings = drafts[kind] ?? DEFAULTS;
  const [sample, setSample] = useState('Guten Tag!');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [regeneration, setRegeneration] = useState<AudioRegenerationJob | null>(null);
  const [regenerationPollError, setRegenerationPollError] = useState(false);

  const refresh = () => getAudioCacheStats().then(setStats).catch((e) => reportError(e, 'Не удалось загрузить состояние кэша'));
  useEffect(() => {
    void refresh();
    void Promise.all(KINDS.map(async ({ kind: target }) => {
      const result = await fetchAudioSettings(target);
      return [target, result.settings] as const;
    })).then((entries) => {
      const profiles = Object.fromEntries(entries) as Record<AudioKind, AudioSettings>;
      setDrafts(profiles);
      setSaved(profiles);
    }).catch((e) => reportError(e, 'Не удалось загрузить настройки озвучки'));
  }, []);

  useEffect(() => {
    let active = true;
    void getAudioRegenerationJob(kind)
      .then((job) => { if (active) { setRegenerationPollError(false); setRegeneration(job); } })
      .catch(() => { if (active) setRegenerationPollError(true); });
    return () => { active = false; };
  }, [kind]);

  useEffect(() => {
    if (regeneration?.status !== 'running') return;
    let active = true;
    const timer = window.setInterval(() => {
      void getAudioRegenerationJob(kind)
        .then((job) => { if (active) { setRegenerationPollError(false); setRegeneration(job); if (job?.status !== 'running') void refresh(); } })
        .catch(() => { if (active) setRegenerationPollError(true); });
    }, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [kind, regeneration?.status]);

  const changed = Boolean(drafts[kind]) && JSON.stringify(settings) !== JSON.stringify(saved[kind]);
  const update = (field: keyof AudioSettings, value: string | number) => setDrafts((current) => ({ ...current, [kind]: { ...(current[kind] ?? DEFAULTS), [field]: field === 'voice' ? value : Number(value) } as AudioSettings }));
  const preview = async () => {
    if (!sample.trim()) return;
    setPlaying(true);
    try {
      const blob = await previewAudioSettings(sample, settings);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => { URL.revokeObjectURL(url); setPlaying(false); };
      audio.onerror = () => { URL.revokeObjectURL(url); setPlaying(false); };
      await audio.play();
    } catch (e) { setPlaying(false); reportError(e, 'Не удалось прослушать тестовую озвучку'); }
  };
  const save = async () => {
    setBusy(true);
    try { const result = await saveAudioSettings(kind, settings); setDrafts((current) => ({ ...current, [kind]: result.settings })); setSaved((current) => ({ ...current, [kind]: result.settings })); showToast('Настройки озвучки сохранены', 'success'); void refresh(); }
    catch (e) { reportError(e, 'Не удалось сохранить настройки озвучки'); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try { const result = await resetAudioSettings(kind); setDrafts((current) => ({ ...current, [kind]: result.settings })); setSaved((current) => ({ ...current, [kind]: result.settings })); showToast('Настройки по умолчанию восстановлены', 'success'); void refresh(); }
    catch (e) { reportError(e, 'Не удалось сбросить настройки озвучки'); } finally { setBusy(false); }
  };
  const runCache = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true); try { await action(); showToast(message, 'success'); void refresh(); } catch (e) { reportError(e, 'Операция с кэшем не выполнена'); } finally { setBusy(false); }
  };
  const startRegeneration = async () => {
    setBusy(true);
    try { setRegeneration(await regenerateWordAudio(kind)); showToast('Генерация озвучки запущена', 'success'); }
    catch (e) { reportError(e, 'Не удалось запустить генерацию озвучки'); }
    finally { setBusy(false); }
  };
  const fillCache = async () => {
    setBusy(true);
    try { setRegeneration(await fillMissingAudioCache(kind)); showToast('Дополнение кэша озвучки запущено', 'success'); }
    catch (e) { reportError(e, 'Не удалось дополнить кэш озвучки'); }
    finally { setBusy(false); }
  };
  const formatDuration = (ms: number): string => {
    if (ms < 1000) return `${ms} мс`;
    const seconds = Math.round(ms / 100) / 10;
    if (seconds < 60) return `${seconds} с`;
    return `${Math.floor(seconds / 60)} мин ${Math.round(seconds % 60)} с`;
  };
  const progress = regeneration && regeneration.total > 0 ? Math.min(100, Math.round((regeneration.generated / regeneration.total) * 100)) : 0;
  // Finished with a note (some words failed) is still "completed", just with a warning.
  const finishedText = regeneration?.status === 'completed'
    ? (regeneration.error ? 'Генерация завершена с предупреждениями' : 'Генерация завершена')
    : 'Генерация завершилась с ошибкой';

  return <div className="card">
    <h3 className="card-title"><AudioLines size={20} /> Озвучка и кэш</h3>
    <p className="card-note">Для слов, примеров и аудирования можно задать разные параметры Piper. Изменение настроек не запускает генерацию автоматически: новые WAV создаются при первом прослушивании.</p>
    <p>В кэше: <strong>{stats?.total ?? '—'}</strong> записей (слова: {stats?.words ?? '—'}, предложения: {stats?.sentences ?? '—'}, аудирование: {stats?.passages ?? '—'})</p>
    <label className="setting-toggle-title" htmlFor="audio-kind">Цель озвучки</label>
    <select id="audio-kind" className="text-input" value={kind} onChange={(e) => { setRegeneration(null); setKind(e.target.value as AudioKind); }}>
      {KINDS.map((item) => <option key={item.kind} value={item.kind}>{item.label}</option>)}
    </select>
    <p className="muted-note">Записей для выбранной цели: {stats ? ({ word: stats.words, sentence: stats.sentences, passage: stats.passages })[kind] : '—'}. Настройки и действия с кэшем ниже относятся только к ней.</p>
    {regeneration && <div className="audio-regeneration-status" aria-live="polite">
      <div className="settings-group-title">Фоновая генерация: {regeneration.kind ? KINDS.find((item) => item.kind === regeneration.kind)?.label : 'все типы'}</div>
      {regeneration.total > 0 && <div className="daily-goal-track" role="progressbar" aria-label="Прогресс генерации озвучки" aria-valuemin={0} aria-valuemax={regeneration.total} aria-valuenow={regeneration.generated}>
        <div className="daily-goal-fill" style={{ width: `${progress}%` }} />
      </div>}
      <div className="audio-regeneration-meta">
        <span>{regeneration.status === 'running' ? (regeneration.total > 0 ? `Готово: ${regeneration.generated} из ${regeneration.total}` : 'Подготовка списка озвучки…') : finishedText}</span>
        <strong>{progress}%</strong>
      </div>
      <div className="muted-note">{regeneration.total > 0 && `Осталось: ${regeneration.remaining}. `}Общее время: {formatDuration(regeneration.durationMs)}{regeneration.averageMs !== null && ` · в среднем ${formatDuration(regeneration.averageMs)} на запись`}</div>
      {regenerationPollError && <div className="muted-note" role="status">Не удалось обновить состояние генерации. Повторяем запрос…</div>}
      {regeneration.error && <div className="status-msg status-msg--error" role="alert">{regeneration.error}</div>}
    </div>}
    <div className="settings-divider">
      <label className="setting-toggle-title" htmlFor="audio-voice-select">Модель голоса Piper</label>
      <select id="audio-voice-select" className="text-input" value={settings.voice} onChange={(e) => update('voice', e.target.value)}>
        <option value="de_DE-thorsten-medium">Thorsten — обычное качество</option>
        <option value="de_DE-thorsten-high">Thorsten — высокое качество</option>
      </select>
      <label className="setting-toggle-title" htmlFor="audio-length">Скорость (length_scale): {settings.lengthScale.toFixed(2)}</label>
      <input id="audio-length" type="range" min="0.1" max="3" step="0.05" value={settings.lengthScale} onChange={(e) => update('lengthScale', e.target.value)} />
      <label className="setting-toggle-title" htmlFor="audio-noise">Вариативность интонации (noise_scale): {settings.noiseScale.toFixed(3)}</label>
      <input id="audio-noise" type="range" min="0" max="2" step="0.01" value={settings.noiseScale} onChange={(e) => update('noiseScale', e.target.value)} />
      <label className="setting-toggle-title" htmlFor="audio-noise-w">Вариативность длительности (noise_w_scale): {settings.noiseWScale.toFixed(3)}</label>
      <input id="audio-noise-w" type="range" min="0" max="2" step="0.01" value={settings.noiseWScale} onChange={(e) => update('noiseWScale', e.target.value)} />
      <label className="setting-toggle-title" htmlFor="audio-silence">Пауза между предложениями: {settings.sentenceSilence.toFixed(1)} с</label>
      <input id="audio-silence" type="range" min="0" max="10" step="0.1" value={settings.sentenceSilence} onChange={(e) => update('sentenceSilence', e.target.value)} />
      <span className="setting-toggle-desc">Параметр speaker появится только если будет подключена multi-speaker модель. Текущие Thorsten-модели одноголосые.</span>
      <div className="backup-actions"><button type="button" className="btn-secondary" disabled={busy || !changed} onClick={() => void save()}>Сохранить настройки</button><button type="button" className="btn-secondary" disabled={busy || !drafts[kind]} onClick={() => void reset()}>По умолчанию</button></div>
    </div>
    <div className="settings-divider">
      <label className="setting-toggle-title" htmlFor="audio-preview-text">Проверить настройки</label>
      <div className="backup-actions"><input id="audio-preview-text" className="text-input w-full" value={sample} maxLength={10_000} onChange={(e) => setSample(e.target.value)} placeholder="Введите немецкое слово или фразу" /><button type="button" className="btn-primary" disabled={playing || !sample.trim()} onClick={() => void preview()}><Play size={14} /> {playing ? 'Воспроизведение…' : 'Прослушать'}</button></div>
    </div>
    <div className="import-actions"><button type="button" className="btn-secondary" disabled={busy || regeneration?.status === 'running'} onClick={() => void confirm(`Удалить кэш озвучки для цели «${KINDS.find((item) => item.kind === kind)?.label}»?`, { title: 'Очистить кэш озвучки', confirmLabel: 'Очистить', danger: true }).then((ok) => { if (ok) void runCache(async () => { await clearAudioCache(kind); setRegeneration(null); }, 'Кэш озвучки очищен'); })}><Trash2 size={16} /> Очистить кэш</button><button type="button" className="btn-secondary" disabled={busy || regeneration?.status === 'running'} onClick={() => void fillCache()}><Plus size={16} /> Дополнить кэш</button><button type="button" className="btn-primary" disabled={busy || regeneration?.status === 'running'} onClick={() => void startRegeneration()}><RefreshCw size={16} /> {regeneration?.status === 'running' ? 'Генерация выполняется…' : 'Заново сгенерировать кэш'}</button></div>
  </div>;
};
