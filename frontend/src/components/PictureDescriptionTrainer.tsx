import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock3, Send, Settings, SkipForward } from 'lucide-react';
import { checkPictureAnswer, formatPictureAnswer, getLatestPictureAIJob, getPictureHistory, getPictureHistoryDetail, getPictures, markPictureHistoryViewed, waitForPictureAIJob, type Picture, type PictureCheckResult, type PictureHistoryDetail, type PictureHistoryItem } from '../api/pictures';
import { ApiError } from '../api/request';
import { reportError } from '../utils/toast';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import { getSpeechRecognition } from '../utils/dictation';
import { addPictureAttempt, loadPictureProgress, savePictureProgress, type PictureProgress } from '../utils/pictureProgress';
import { Modal } from './Modal';
import { ModeSwitch } from './ModeSwitch';
import { ModeUISettingsModal } from './ModeUISettingsModal';

const pictureJobError = (code?: string) => new ApiError(code === 'AI_DAILY_CAP_REACHED'
  ? 'Дневной лимит проверок ИИ исчерпан. Попробуйте завтра.'
  : code === 'AI_JOB_INTERRUPTED'
    ? 'Задача прервана перезапуском сервера. Отправьте ответ ещё раз.'
    : 'Проверка завершилась с ошибкой.', code === 'AI_DAILY_CAP_REACHED' ? 429 : 502);

export function PictureDescriptionTrainer({ learnerId }: { learnerId: string | null }) {
  const speechSupported = Boolean(getSpeechRecognition());
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [index, setIndex] = useState(0);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [hasTimedOut, setHasTimedOut] = useState(false);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<PictureCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [jobStatus, setJobStatus] = useState<'queued' | 'running' | 'completed' | 'failed' | null>(null);
  const [jobError, setJobError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<PictureHistoryItem[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const historyCursorRef = useRef<string | null>(null);
  const [historyUnread, setHistoryUnread] = useState(0);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'unread'>('all');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDetail, setHistoryDetail] = useState<PictureHistoryDetail | null>(null);
  const [historySegment, setHistorySegment] = useState<number | null>(null);
  const [formatting, setFormatting] = useState(false);
  const [selectedSegment, setSelectedSegment] = useState<number | null>(null);
  const [isExamMode, setIsExamMode] = useState(false);
  const [inputMode, setInputMode] = useState<'text' | 'voice' | null>(null);
  const [progress, setProgress] = useState<PictureProgress | null>(() => loadPictureProgress(learnerId));
  const answerRef = useRef(answer);
  const jobController = useRef<AbortController | null>(null);
  const picture = pictures.length ? pictures[index % pictures.length] : null;
  const pictureId = picture?.id;
  const { state: speechState, errorMessage: speechError, start: startSpeech, stop: stopSpeech } = useSpeechDictation({
    getCurrentText: () => answerRef.current,
    onText: (text) => { setAnswer(text); answerRef.current = text; },
    onStopAudio: () => undefined,
  });

  useEffect(() => {
    getPictures().then((items) => {
      setPictures(items);
      setLoadError(false);
      let draft: { pictureId?: string; answer?: string } | null = null;
      try { draft = JSON.parse(localStorage.getItem('picture_draft') || 'null') as { pictureId?: string; answer?: string } | null; } catch { /* storage unavailable */ }
      const draftIndex = draft?.pictureId ? items.findIndex((item) => item.id === draft?.pictureId) : -1;
      const nextIndex = draftIndex >= 0 ? draftIndex : items.length > 1 ? Math.floor(Math.random() * items.length) : 0;
      setIndex(nextIndex);
       if (draft?.pictureId && items[nextIndex]?.id === draft.pictureId && draft.answer) {
         setAnswer(draft.answer);
         setDraftRestored(true);
       }
      setDraftLoaded(true);
    }).catch((error) => { setLoadError(true); reportError(error, 'Не удалось загрузить картинки'); }).finally(() => setLoading(false));
  }, []);

  const refreshUnread = useCallback(async () => {
    try { setHistoryUnread((await getPictureHistory()).unreadCount); } catch { /* history badge is best-effort */ }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => { void refreshUnread(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshUnread(); }, 90_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshUnread(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initial);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      jobController.current?.abort();
    };
  }, [refreshUnread]);

  const loadHistory = useCallback(async (append = false, unread = historyFilter === 'unread') => {
    setHistoryLoading(true);
    try {
      const page = await getPictureHistory(append ? historyCursorRef.current : null, unread);
      setHistoryItems((current) => append ? [...current, ...page.items] : page.items);
      setHistoryCursor(page.nextCursor);
      historyCursorRef.current = page.nextCursor;
      setHistoryUnread(page.unreadCount);
    } catch (error) { reportError(error, 'Не удалось загрузить историю проверок'); }
    finally { setHistoryLoading(false); }
  }, [historyFilter]);

  const openHistoryDetail = async (item: PictureHistoryItem) => {
    try {
      const detail = await getPictureHistoryDetail(item.id);
      setHistoryDetail(detail);
      setHistorySegment(null);
      if (!detail.viewedAt) {
        const viewed = await markPictureHistoryViewed(item.id);
        setHistoryUnread(viewed.unreadCount);
        setHistoryItems((items) => items.map((entry) => entry.id === item.id ? { ...entry, viewedAt: new Date().toISOString() } : entry));
      }
    } catch (error) { reportError(error, 'Не удалось открыть результат проверки'); }
  };

  useEffect(() => {
    if (!pictureId) return;
    let active = true;
    const controller = new AbortController();
    void getLatestPictureAIJob().then(async (latest) => {
      if (!latest || !active || latest.resourceId !== pictureId) return;
      let job = latest;
      if (job.status === 'queued' || job.status === 'running') {
        setJobStatus(job.status);
        if (job.operation === 'picture-format') setFormatting(true);
        else setChecking(true);
        jobController.current?.abort();
        jobController.current = controller;
        job = await waitForPictureAIJob(job.id, {
          signal: controller.signal,
          onStatus: (status) => { if (active) setJobStatus(status); },
        });
      }
      if (!active) return;
      if (job.status === 'completed' && job.result?.type === 'check' && job.result.pictureId === pictureId) {
        setIsRevealed(true);
        setAnswer(job.result.answer);
        answerRef.current = job.result.answer;
        setResult(job.result.value);
        setJobStatus(null);
        if (job.result.historyId) {
          const viewed = await markPictureHistoryViewed(job.result.historyId).catch(() => null);
          if (!active) return;
          if (viewed) setHistoryUnread(viewed.unreadCount);
          else void refreshUnread();
        }
      }
      if (job.status === 'completed' && job.result?.type === 'format') {
        if (job.result.pictureId === pictureId) {
          setIsRevealed(true);
          setAnswer(job.result.answer);
          answerRef.current = job.result.answer;
        }
      }
      if (job.status === 'failed') {
        setIsRevealed(true);
        setJobStatus('failed');
        setJobError(pictureJobError(job.error).message);
        if (job.operation === 'picture-format') reportError(pictureJobError(job.error), 'Не удалось восстановить обработку диктовки');
      }
    }).catch((error) => { if (active && error?.name !== 'AbortError') { setJobError(error instanceof Error ? error.message : 'Не удалось получить результат. Можно продолжить позже — он появится в истории.'); } })
      .finally(() => { if (active) { setChecking(false); setFormatting(false); } });
    return () => {
      active = false;
      controller.abort();
      if (jobController.current === controller) jobController.current = null;
    };
  }, [pictureId, refreshUnread]);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  useEffect(() => {
    answerRef.current = answer;
  }, [answer]);
  useEffect(() => {
    if (!draftLoaded || !pictureId) return;
    try { if (answer) localStorage.setItem('picture_draft', JSON.stringify({ pictureId, answer })); else localStorage.removeItem('picture_draft'); } catch { /* storage unavailable */ }
  }, [answer, draftLoaded, pictureId]);
  const resetDescription = (keepAnswer = false) => { setStartedAt(Date.now()); setElapsed(0); setIsFinished(false); setHasTimedOut(false); if (!keepAnswer) setAnswer(''); setResult(null); setSelectedSegment(null); };
  const skip = () => {
    stopSpeech();
    if (pictures.length > 1) {
      let nextIndex = index;
      while (nextIndex === index) nextIndex = Math.floor(Math.random() * pictures.length);
      setIndex(nextIndex);
    }
    setIsRevealed(false); setStartedAt(null); setElapsed(0); setIsFinished(false); setHasTimedOut(false); setAnswer(''); setResult(null); setSelectedSegment(null); setInputMode(null);
    setJobStatus(null); setJobError(''); setChecking(false);
  };
  const selectAnotherPicture = () => {
    if (pictures.length < 2) return;
    let nextIndex = index;
    while (nextIndex === index) nextIndex = Math.floor(Math.random() * pictures.length);
    setIndex(nextIndex);
    setAnswer('');
    setDraftRestored(false);
    setJobStatus(null); setJobError('');
  };
  const finish = useCallback((timedOut = false) => {
    stopSpeech();
    setStartedAt(null);
    setIsFinished(true);
    setHasTimedOut(timedOut);
    const currentAnswer = answerRef.current;
    if (inputMode !== 'voice' || !currentAnswer.trim()) return;
    setFormatting(true);
    void formatPictureAnswer(picture?.id ?? '', currentAnswer)
      .then(({ jobId }) => waitForPictureAIJob(jobId))
      .then((job) => {
        if (job.status !== 'completed' || job.result?.type !== 'format') throw pictureJobError(job.error);
        return job.result.answer;
      })
      .then((formatted) => { setAnswer(formatted); answerRef.current = formatted; })
      .catch((error) => { reportError(error, 'Не удалось расставить знаки препинания. Текст можно исправить вручную.'); })
      .finally(() => setFormatting(false));
  }, [inputMode, picture?.id, stopSpeech]);
  useEffect(() => {
    if (!isExamMode || startedAt === null || elapsed < 90) return;
    const task = window.setTimeout(() => finish(true), 0);
    return () => window.clearTimeout(task);
  }, [elapsed, finish, isExamMode, startedAt]);
  const submit = async () => {
    if (checking || !picture || !answer.trim()) return;
    setChecking(true);
    setJobError('');
    setJobStatus('queued');
    try {
      const { jobId } = await checkPictureAnswer(picture.id, answer);
      jobController.current?.abort();
      jobController.current = new AbortController();
      const job = await waitForPictureAIJob(jobId, { signal: jobController.current.signal, onStatus: setJobStatus });
      if (job.status !== 'completed' || job.result?.type !== 'check') throw pictureJobError(job.error);
      const result = job.result.value;
      setResult(result);
      setJobStatus(null);
      const updatedProgress = addPictureAttempt(progress, result);
      setProgress(updatedProgress);
      savePictureProgress(learnerId, updatedProgress);
      try { localStorage.removeItem('picture_draft'); } catch { /* storage unavailable */ }
      if (job.result.historyId) {
        const viewed = await markPictureHistoryViewed(job.result.historyId).catch(() => null);
        if (viewed) setHistoryUnread(viewed.unreadCount);
        else void refreshUnread();
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        setJobStatus('failed');
        setJobError(error instanceof Error ? error.message : 'Проверка не завершилась. Текст ответа сохранён — попробуйте отправить его ещё раз.');
        reportError(error, 'Не удалось проверить описание');
      }
    } finally { setChecking(false); }
  };
  const next = () => {
    if (!pictures.length || !picture) return;
    let nextIndex = index;
    if (pictures.length > 1) {
      while (nextIndex === index) nextIndex = Math.floor(Math.random() * pictures.length);
    }
    setIndex(nextIndex);
    setIsRevealed(false); setStartedAt(null); setElapsed(0); setIsFinished(false); setHasTimedOut(false);
    setAnswer(''); setResult(null); setSelectedSegment(null); setInputMode(null);
    setJobStatus(null); setJobError('');
  };
  const start = useCallback((mode: 'text' | 'voice') => {
    setIsRevealed(true);
    setInputMode(mode);
    resetDescription(draftRestored);
    setDraftRestored(false);
    if (mode !== 'voice') return;
    void startSpeech();
  }, [draftRestored, startSpeech]);
  const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  const answerReadOnly = inputMode === 'voice' && (speechState === 'listening' || formatting);
  const displayedTime = isExamMode ? Math.max(0, 90 - elapsed) : elapsed;
  const showTimeWarning = isExamMode && startedAt !== null && elapsed >= 60 && elapsed < 90;
  const average = (total: number) => progress?.attempts ? Math.round(total / progress.attempts) : 0;
  const isDescriptionStep = isRevealed || isFinished || checking || formatting || jobStatus !== null || jobError !== '';
  const trainerStep = result ? 3 : isDescriptionStep ? 2 : 1;

  if (loading) return <div className="centered-message">Загрузка картинок…</div>;
  if (loadError) return <div className="centered-message">Не удалось загрузить картинки. Обновите страницу и попробуйте ещё раз.</div>;
  if (!picture) return (
    <section className="picture-trainer">
      <div className="picture-trainer-heading">
        <div>
          <h2>Описание картинки</h2>
          <p>Картинки пока не добавлены администратором.</p>
        </div>
        <div className="picture-trainer-actions">
          <button type="button" className="picture-history-button" onClick={() => setSettingsOpen(true)}><Settings size={18} aria-hidden="true" /> Настройки</button>
          <button type="button" className={`picture-history-button ${historyUnread ? 'has-unread' : ''}`} onClick={() => { setHistoryOpen(true); void loadHistory(false, historyFilter === 'unread'); }}><Clock3 size={18} aria-hidden="true" /> История{historyUnread > 0 && <span className="picture-history-badge">Новое · {historyUnread}</span>}</button>
        </div>
      </div>
      {historyOpen && renderPictureHistory()}
      {settingsOpen && <ModeUISettingsModal onClose={() => setSettingsOpen(false)} />}
    </section>
  );

  function renderPictureHistory() {
    return <Modal title={historyDetail ? 'Результат проверки' : 'История проверок'} onClose={() => { setHistoryOpen(false); setHistoryDetail(null); }} size="xl">
      {historyDetail ? <div className="modal-body picture-history-detail">
        <button className="btn-secondary picture-history-back" onClick={() => setHistoryDetail(null)}>← К истории</button>
        <div className="picture-history-detail-head">
          {historyDetail.imageUrl ? <img src={historyDetail.imageUrl} alt="" /> : <div className="picture-history-image-placeholder">Изображение больше недоступно</div>}
          <div><strong>{historyDetail.pictureTitle}</strong><time>{new Date(historyDetail.createdAt).toLocaleString('ru-RU')}</time><span>Оценка: <b>{historyDetail.score} / 100</b></span></div>
        </div>
        <section><h4>Ваш ответ</h4><p className="picture-history-answer">{historyDetail.answer}</p></section>
        <div className="picture-score">Оценка: <strong>{historyDetail.result.score} / {historyDetail.result.maxScore}</strong></div>
        <div className="picture-categories">Содержание: {historyDetail.result.categories.content}/25 · Грамматика: {historyDetail.result.categories.grammar}/25 · Лексика: {historyDetail.result.categories.vocabulary}/25 · Связность: {historyDetail.result.categories.fluency}/25 · Уровень: {historyDetail.result.level}</div>
        <div className="picture-report">{historyDetail.result.report}</div>
        <div className="picture-marked-text" aria-label="Проверенный текст">{historyDetail.result.segments.map((segment, i) => <button type="button" key={`${i}-${segment.text}`} className={`picture-segment picture-segment--${segment.severity} ${historySegment === i ? 'is-selected' : ''}`} onClick={() => setHistorySegment(historySegment === i ? null : i)} title={segment.note}>{segment.text}</button>)}</div>
        {historySegment !== null && (historyDetail.result.segments[historySegment]?.note || historyDetail.result.segments[historySegment]?.correction) && <div className="picture-segment-note">{historyDetail.result.segments[historySegment].note}{historyDetail.result.segments[historySegment].correction && <span className="picture-segment-correction">Правильно: <strong>{historyDetail.result.segments[historySegment].correction}</strong></span>}</div>}
        {historyDetail.result.correctedText && historyDetail.result.correctedText !== historyDetail.answer && <div className="picture-corrected"><strong>Исправленный вариант:</strong><br />{historyDetail.result.correctedText}</div>}
        {historyDetail.result.usefulExpressions.length > 0 && <details><summary>Полезные выражения</summary><ul>{historyDetail.result.usefulExpressions.map((item) => <li key={item}>{item}</li>)}</ul></details>}
      </div> : <div className="modal-body picture-history">
        <p className="picture-history-away-hint">Задача продолжит работу на сервере, даже если вы закроете это окно или уйдёте. Результат появится здесь после завершения.</p>
        <div className="picture-history-filters" role="group" aria-label="Фильтр истории">
          <button type="button" aria-pressed={historyFilter === 'all'} className={historyFilter === 'all' ? 'is-active' : ''} onClick={() => { setHistoryFilter('all'); void loadHistory(false, false); }}>Все</button>
          <button type="button" aria-pressed={historyFilter === 'unread'} className={historyFilter === 'unread' ? 'is-active' : ''} onClick={() => { setHistoryFilter('unread'); void loadHistory(false, true); }}>Новые{historyUnread > 0 ? ` · ${historyUnread}` : ''}</button>
        </div>
        {historyLoading && !historyItems.length ? <p role="status">Загружаем историю…</p> : historyItems.length === 0 ? <div className="picture-history-empty"><Clock3 size={34} aria-hidden="true" /><strong>Здесь появятся ваши проверенные описания</strong><span>Завершите упражнение, чтобы сохранить результат.</span><button className="btn-primary" onClick={() => setHistoryOpen(false)}>К упражнению</button></div> : <>
          <div className="picture-history-list">{historyItems.map((item) => <button className="picture-history-item" key={item.id} onClick={() => void openHistoryDetail(item)}>
            <span className="picture-history-item-top"><strong>{item.pictureTitle}</strong>{item.viewedAt === null && <span className="picture-history-new">Новое</span>}</span>
            <span>{new Date(item.createdAt).toLocaleString('ru-RU')} · Оценка {item.score}/100</span>
            <span className="picture-history-excerpt">{item.answer}</span>
          </button>)}</div>
          {historyCursor && <button className="btn-secondary picture-history-more" disabled={historyLoading} onClick={() => void loadHistory(true)}>{historyLoading ? 'Загружаем…' : 'Загрузить ещё'}</button>}
        </>}
      </div>}
    </Modal>;
  }

  return (
    <section className="picture-trainer" aria-label="Описание картинки">
      <div className="picture-trainer-heading">
        <div><h2>Описание картинки</h2><p>Представьте, что вы сдаёте устную часть экзамена.</p></div>
        <div className="picture-trainer-actions">
          <button type="button" className="picture-history-button" onClick={() => setSettingsOpen(true)}><Settings size={18} aria-hidden="true" /> Настройки</button>
          <button type="button" className={`picture-history-button ${historyUnread ? 'has-unread' : ''}`} onClick={() => { setHistoryOpen(true); void loadHistory(false, historyFilter === 'unread'); }} aria-label={historyUnread ? `Открыть историю проверок, новых результатов: ${historyUnread}` : 'Открыть историю проверок'}><Clock3 size={18} aria-hidden="true" /> История{historyUnread > 0 && <span className="picture-history-badge">Новое · {historyUnread}</span>}</button>
        </div>
      </div>
      <div className="picture-step-indicator" aria-label={`Шаг ${trainerStep} из 3`}><strong>Шаг {trainerStep} из 3</strong><span>{trainerStep === 1 ? 'Выберите режим' : trainerStep === 2 ? 'Опишите картинку' : 'Результат'}</span></div>
      {trainerStep === 1 && <div className="picture-progress" aria-label="Ваш прогресс в описании картинок">
        {progress ? <>
          <strong>Ваш прогресс</strong>
          <span>Проверено ответов: {progress.attempts} · Средняя оценка: {average(progress.totalScore)}/100</span>
          <span>Содержание {average(progress.categories.content)}/25 · Грамматика {average(progress.categories.grammar)}/25 · Лексика {average(progress.categories.vocabulary)}/25 · Связность {average(progress.categories.fluency)}/25</span>
        </> : <span>Проверенные ответы и средние оценки появятся здесь.</span>}
      </div>}
      {trainerStep === 1 && <div className="picture-exam-mode">
        <span className="settings-group-title">Режим</span>
        <ModeSwitch<'practice' | 'exam'>
          ariaLabel="Режим описания картинки"
          value={isExamMode ? 'exam' : 'practice'}
          onChange={(mode) => setIsExamMode(mode === 'exam')}
          options={[
            { value: 'practice', label: 'Тренировка', short: 'Тренировка' },
            { value: 'exam', label: 'Экзамен · 90 секунд', short: 'Экзамен · 90 сек.' },
          ]}
        />
      </div>}
       <div className={`picture-stage ${isRevealed ? 'is-visible' : ''} ${trainerStep === 1 ? 'picture-stage--selection' : ''}`}>
          {isRevealed || trainerStep === 1 ? <img src={picture.imageUrl} alt={picture.title || 'Картинка для описания'} decoding="async" /> : <div className="picture-hidden"><span>Картинка пока скрыта</span><span>Выберите режим ввода, чтобы начать описание.</span></div>}
          {trainerStep === 2 && <div className={`picture-stage-timer ${startedAt !== null || isFinished ? 'is-active' : ''}`} role="timer" aria-label={isExamMode ? `Осталось ${formatTime(displayedTime)}` : `Прошло ${formatTime(displayedTime)}`}>{formatTime(displayedTime)}</div>}
        </div>
       {trainerStep === 1 && <>
         <div className="picture-selection-actions">
           <button className="btn-secondary" type="button" disabled={pictures.length < 2} onClick={selectAnotherPicture}><SkipForward size={17} /> Другая картинка</button>
         </div>
         <div className="picture-input-mode-selector">
         <button className="picture-mode-button" onClick={() => start('text')}><span className="picture-mode-icon">✍️</span><span className="picture-mode-title">Текстом</span><span className="picture-mode-desc">Вводить описание с клавиатуры</span></button>
          {speechSupported && <button className="picture-mode-button" onClick={() => start('voice')}><span className="picture-mode-icon">🎤</span><span className="picture-mode-title">Голосом</span><span className="picture-mode-desc">Диктовать описание с микрофона</span></button>}
         </div>
       </>}
       {!speechSupported && trainerStep === 1 && <p className="picture-dictation-hint" role="status">Голосовой ввод недоступен в этом браузере или Telegram WebView. Можно описать картинку текстом.</p>}
        {trainerStep === 2 && <>
          {hasTimedOut && !result && <div className="picture-timeout-message" role="alert">Время вышло. Проверьте описание и отправьте ответ.</div>}
          {showTimeWarning && <div className="picture-time-warning" role="status">До конца осталось 30 секунд.</div>}
          {(checking || jobStatus === 'failed' || jobError) && <div className={`picture-job-status ${jobStatus === 'failed' ? 'is-error' : ''}`} role={jobStatus === 'failed' ? 'alert' : 'status'} aria-live="polite">
            <span className="picture-job-status-icon" aria-hidden="true">{jobStatus === 'failed' ? '!' : '◷'}</span>
            <div><strong>{jobStatus === 'queued' ? 'Запрос в очереди' : jobStatus === 'running' ? 'ИИ проверяет описание' : jobStatus === 'failed' ? 'Проверка не завершилась' : 'Описание отправлено на проверку'}</strong>
              <p>{jobError || 'Обычно это занимает около минуты, при высокой нагрузке может потребоваться несколько минут. Можно перейти к другим делам — результат сохранится в истории.'}</p>
              {jobStatus === 'failed' && <p>Ваш текст сохранён в поле. Исправьте его при необходимости и отправьте ещё раз.</p>}
              {checking && <p>Можно закрыть тренажёр: задача продолжит работу на сервере, а результат появится в истории.</p>}
            </div>
          </div>}
          {(startedAt !== null || isFinished) && <>
            <label className="picture-answer-label" htmlFor="picture-answer">Ваше описание</label>
            <textarea id="picture-answer" name="answer" className={`picture-answer ${formatting ? 'is-processing' : ''}`} value={answer} maxLength={10000} onChange={(event) => setAnswer(event.target.value)} placeholder="Введите описание картинки на немецком…" rows={7} readOnly={answerReadOnly} aria-busy={formatting} aria-label="Описание картинки на немецком" />
            <div className="picture-answer-meta"><span>Максимум 10 000 символов</span><span>{answer.length} / 10 000</span></div>
            {formatting && <div className="picture-dictation-hint" role="status" aria-live="polite">Подождите немного — расставляем пробелы, запятые и точки…</div>}
            {inputMode === 'voice' && !formatting && <div className="picture-dictation-hint">После диктовки будут расставлены пробелы, запятые и точки. Затем текст можно исправить вручную.</div>}
            {speechError && <div className="picture-speech-error" role="status">{speechError}</div>}
            {inputMode === 'voice' && speechState === 'listening' && <div className="picture-listening-indicator" role="status" aria-live="polite"><span className="picture-listening-dot" aria-hidden="true" /><span>Слушаю вас</span></div>}
          </>}
          <div className="picture-actions">
            {startedAt !== null
              ? <button className="btn-primary" onClick={() => finish()}><Check size={17} /> Завершить</button>
              : <button className="btn-primary" disabled={checking || formatting || !answer.trim()} onClick={() => void submit()}><Send size={17} /> {checking ? (jobStatus === 'queued' ? 'В очереди…' : 'Проверяется…') : 'Отправить ответ'}</button>}
            {!checking && <button className="btn-secondary" disabled={formatting} onClick={skip}><SkipForward size={17} /> Пропустить</button>}
            {startedAt !== null && inputMode === 'voice' && speechState === 'listening' && <button className="btn-secondary" onClick={stopSpeech}>Остановить диктовку</button>}
            {startedAt !== null && inputMode === 'voice' && speechState === 'idle' && <button className="btn-secondary" onClick={() => { void startSpeech(); }}>Продолжить диктовку</button>}
          </div>
        </>}
       {trainerStep === 3 && result && <div className="picture-check-result" aria-live="polite">
        <div className="picture-score">Оценка: <strong>{result.score} / {result.maxScore}</strong></div>
        <div className="picture-categories">Содержание: {result.categories.content}/25 · Грамматика: {result.categories.grammar}/25 · Лексика: {result.categories.vocabulary}/25 · Связность: {result.categories.fluency}/25 · Уровень: {result.level}</div>
        <div className="picture-report">{result.report}</div>
        <div className="picture-marked-text" aria-label="Проверенный текст">{result.segments.map((segment, segmentIndex) => <button type="button" key={`${segmentIndex}-${segment.text}`} className={`picture-segment picture-segment--${segment.severity} ${selectedSegment === segmentIndex ? 'is-selected' : ''}`} onClick={() => setSelectedSegment(selectedSegment === segmentIndex ? null : segmentIndex)} title={segment.note}>{segment.text}</button>)}</div>
        {selectedSegment !== null && (result.segments[selectedSegment]?.note || result.segments[selectedSegment]?.correction) && <div className="picture-segment-note">{result.segments[selectedSegment].note}{result.segments[selectedSegment].correction ? <span className="picture-segment-correction">Правильно: <strong>{result.segments[selectedSegment].correction}</strong></span> : null}</div>}
         {result.correctedText && result.correctedText !== answer && <div className="picture-corrected"><strong>Исправленный вариант:</strong><br />{result.correctedText}</div>}
         {result.usefulExpressions.length > 0 && <details><summary>Полезные выражения</summary><ul>{result.usefulExpressions.map((item) => <li key={item}>{item}</li>)}</ul></details>}
           <button className="btn-secondary" disabled={checking} onClick={next}><SkipForward size={17} /> Следующая картинка</button>
       </div>}
      <div className="picture-counter">Случайная картинка · {pictures.length} доступно</div>
      {historyOpen && renderPictureHistory()}
      {settingsOpen && <ModeUISettingsModal onClose={() => setSettingsOpen(false)} />}
    </section>
  );
}
