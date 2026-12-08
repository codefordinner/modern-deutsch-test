import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Send, SkipForward } from 'lucide-react';
import { checkPictureAnswer, formatPictureAnswer, getLatestPictureAIJob, getPictures, waitForPictureAIJob, type Picture, type PictureCheckResult } from '../api/pictures';
import { ApiError } from '../api/request';
import { reportError } from '../utils/toast';
import { useAudioVisualizer } from '../hooks/useAudioVisualizer';
import { useSpeechDictation } from '../hooks/useSpeechDictation';
import { getSpeechRecognition } from '../utils/dictation';
import { addPictureAttempt, loadPictureProgress, savePictureProgress, type PictureProgress } from '../utils/pictureProgress';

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
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [hasTimedOut, setHasTimedOut] = useState(false);
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<PictureCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [selectedSegment, setSelectedSegment] = useState<number | null>(null);
  const [isExamMode, setIsExamMode] = useState(false);
  const [inputMode, setInputMode] = useState<'text' | 'voice' | null>(null);
  const [resumeMode, setResumeMode] = useState<'text' | 'voice' | null>(null);
  const [progress, setProgress] = useState<PictureProgress | null>(() => loadPictureProgress(learnerId));
  const answerRef = useRef(answer);
  const picture = pictures.length ? pictures[index % pictures.length] : null;
  const pictureId = picture?.id;
  const { start: startAudioVisualizer, stop: stopAudioVisualizer, waveBarRefs } = useAudioVisualizer();
  const { state: speechState, errorMessage: speechError, start: startSpeech, stop: stopSpeech } = useSpeechDictation({
    getCurrentText: () => answerRef.current,
    onText: (text) => { setAnswer(text); answerRef.current = text; },
    onStopAudio: stopAudioVisualizer,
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
      if (draft?.pictureId && items[nextIndex]?.id === draft.pictureId && draft.answer) setAnswer(draft.answer);
      setDraftLoaded(true);
    }).catch((error) => { setLoadError(true); reportError(error, 'Не удалось загрузить картинки'); }).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!pictureId) return;
    let active = true;
    void getLatestPictureAIJob().then(async (latest) => {
      if (!latest || !active || latest.resourceId !== pictureId) return;
      let job = latest;
      if (job.status === 'queued' || job.status === 'running') {
        if (job.operation === 'picture-format') setFormatting(true);
        else setChecking(true);
        job = await waitForPictureAIJob(job.id);
      }
      if (!active) return;
      if (job.status === 'completed' && job.result?.type === 'check' && job.result.pictureId === pictureId) {
        setAnswer(job.result.answer);
        answerRef.current = job.result.answer;
        setResult(job.result.value);
      }
      if (job.status === 'completed' && job.result?.type === 'format') {
        if (job.result.pictureId === pictureId) {
          setAnswer(job.result.answer);
          answerRef.current = job.result.answer;
        }
      }
      if (job.status === 'failed') reportError(pictureJobError(job.error), 'Не удалось восстановить результат проверки');
    }).catch((error) => { if (active) reportError(error, 'Не удалось восстановить результат проверки'); })
      .finally(() => { if (active) { setChecking(false); setFormatting(false); } });
    return () => { active = false; };
  }, [pictureId]);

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
  useEffect(() => {
    if (!isExamMode || startedAt === null || elapsed < 90) return;
    const task = window.setTimeout(() => {
      stopSpeech();
      setStartedAt(null); setIsFinished(true); setHasTimedOut(true);
    }, 0);
    return () => window.clearTimeout(task);
  }, [elapsed, isExamMode, startedAt, stopSpeech]);
  const resetDescription = () => { setStartedAt(Date.now()); setElapsed(0); setIsFinished(false); setHasTimedOut(false); setAnswer(''); setResult(null); setSelectedSegment(null); };
  const skip = () => {
    stopSpeech();
    if (pictures.length > 1) {
      let nextIndex = index;
      while (nextIndex === index) nextIndex = Math.floor(Math.random() * pictures.length);
      setIndex(nextIndex);
    }
    setIsRevealed(false); setStartedAt(null); setElapsed(0); setIsFinished(false); setHasTimedOut(false); setAnswer(''); setResult(null); setSelectedSegment(null); setInputMode(null);
  };
  const finish = () => {
    stopSpeech(); setStartedAt(null); setIsFinished(true); setHasTimedOut(false);
    if (inputMode !== 'voice' || !answer.trim()) return;
    setFormatting(true);
    void formatPictureAnswer(picture?.id ?? '', answer)
      .then(({ jobId }) => waitForPictureAIJob(jobId))
      .then((job) => {
        if (job.status !== 'completed' || job.result?.type !== 'format') throw pictureJobError(job.error);
        return job.result.answer;
      })
      .then((formatted) => { setAnswer(formatted); answerRef.current = formatted; })
      .catch((error) => { reportError(error, 'Не удалось расставить знаки препинания. Текст можно исправить вручную.'); })
      .finally(() => setFormatting(false));
  };
  const submit = async () => {
    if (checking || !picture || !answer.trim()) return;
    setChecking(true);
    try {
      const { jobId } = await checkPictureAnswer(picture.id, answer);
      const job = await waitForPictureAIJob(jobId);
      if (job.status !== 'completed' || job.result?.type !== 'check') throw pictureJobError(job.error);
      const result = job.result.value;
      setResult(result);
      setProgress((current) => {
        const updated = addPictureAttempt(current, result);
        savePictureProgress(learnerId, updated);
        return updated;
      });
      try { localStorage.removeItem('picture_draft'); } catch { /* storage unavailable */ }
    }
    catch (error) { reportError(error, 'Не удалось проверить описание'); }
    finally { setChecking(false); }
  };
  const restart = () => { stopSpeech(); setIsRevealed(false); setStartedAt(null); setElapsed(0); setIsFinished(false); setHasTimedOut(false); setAnswer(''); setResult(null); setSelectedSegment(null); setInputMode(null); };
  const next = () => {
    if (!pictures.length || !picture) return;
    let nextIndex = index;
    if (pictures.length > 1) {
      while (nextIndex === index) nextIndex = Math.floor(Math.random() * pictures.length);
    }
    const nextMode = inputMode;
    setIndex(nextIndex);
    setIsRevealed(false); setStartedAt(null); setElapsed(0); setIsFinished(false); setHasTimedOut(false);
    setAnswer(''); setResult(null); setSelectedSegment(null); setInputMode(null);
    if (nextMode) setResumeMode(nextMode);
  };
  const start = useCallback((mode: 'text' | 'voice') => {
    setIsRevealed(true);
    setInputMode(mode);
    resetDescription();
    if (mode !== 'voice') return;
    void startSpeech().then((started) => { if (started) void startAudioVisualizer(); });
  }, [startSpeech, startAudioVisualizer]);
  useEffect(() => {
    if (!resumeMode || loading) return;
    const mode = resumeMode;
    const task = window.setTimeout(() => {
      start(mode);
      setResumeMode(null);
    }, 0);
    return () => window.clearTimeout(task);
  }, [loading, resumeMode, start]);
  const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  const answerReadOnly = inputMode === 'voice' && (speechState === 'listening' || formatting);
  const displayedTime = isExamMode ? Math.max(0, 90 - elapsed) : elapsed;
  const showTimeWarning = isExamMode && startedAt !== null && elapsed >= 60 && elapsed < 90;
  const average = (total: number) => progress?.attempts ? Math.round(total / progress.attempts) : 0;

  if (loading) return <div className="centered-message">Загрузка картинок…</div>;
  if (loadError) return <div className="centered-message">Не удалось загрузить картинки. Обновите страницу и попробуйте ещё раз.</div>;
  if (!picture) return <div className="centered-message">Картинки пока не добавлены администратором.</div>;

  return (
    <section className="picture-trainer" aria-label="Описание картинки">
      <div className="picture-trainer-heading">
        <div><h2>Описание картинки</h2><p>Представьте, что вы сдаёте устную часть экзамена.</p></div>
      </div>
      <div className="picture-progress" aria-label="Ваш прогресс в описании картинок">
        {progress ? <>
          <strong>Ваш прогресс</strong>
          <span>Проверено ответов: {progress.attempts} · Средняя оценка: {average(progress.totalScore)}/100</span>
          <span>Содержание {average(progress.categories.content)}/25 · Грамматика {average(progress.categories.grammar)}/25 · Лексика {average(progress.categories.vocabulary)}/25 · Связность {average(progress.categories.fluency)}/25</span>
        </> : <span>Проверенные ответы и средние оценки появятся здесь.</span>}
      </div>
      <label className="picture-mode-switch"><input type="checkbox" checked={isExamMode} disabled={startedAt !== null} onChange={(event) => setIsExamMode(event.target.checked)} /> Экзаменационный режим (90 секунд)</label>
       <div className={`picture-stage ${isRevealed ? 'is-visible' : ''}`}>
         {isRevealed ? <img src={picture.imageUrl} alt={picture.title || 'Картинка для описания'} decoding="async" /> : <div className="picture-hidden"><span>Картинка пока скрыта</span><span>Выберите режим ввода, чтобы начать описание.</span></div>}
          <div className={`picture-stage-timer ${startedAt !== null || isFinished ? 'is-active' : ''}`} role="timer" aria-label={isExamMode ? `Осталось ${formatTime(displayedTime)}` : `Прошло ${formatTime(displayedTime)}`}>{formatTime(displayedTime)}</div>
        </div>
      {!isRevealed && <div className="picture-input-mode-selector">
        <button className="picture-mode-button" onClick={() => start('text')}><span className="picture-mode-icon">✍️</span><span className="picture-mode-title">Текстом</span><span className="picture-mode-desc">Вводить описание с клавиатуры</span></button>
         {speechSupported && <button className="picture-mode-button" onClick={() => start('voice')}><span className="picture-mode-icon">🎤</span><span className="picture-mode-title">Голосом</span><span className="picture-mode-desc">Диктовать описание с микрофона</span></button>}
       </div>}
       {!speechSupported && !isRevealed && <p className="picture-dictation-hint" role="status">Голосовой ввод недоступен в этом браузере или Telegram WebView. Можно описать картинку текстом.</p>}
       {hasTimedOut && !result && <div className="picture-timeout-message" role="alert">Время вышло. Проверьте описание и отправьте ответ.</div>}
       {showTimeWarning && <div className="picture-time-warning" role="status">До конца осталось 30 секунд.</div>}
       {(startedAt !== null || (isFinished && !result)) && <label className="picture-answer-label" htmlFor="picture-answer">Ваше описание</label>}
            {(startedAt !== null || (isFinished && !result)) && <><textarea id="picture-answer" name="answer" className={`picture-answer ${formatting ? 'is-processing' : ''}`} value={answer} maxLength={10000} onChange={(event) => setAnswer(event.target.value)} placeholder="Введите описание картинки на немецком…" rows={7} readOnly={answerReadOnly} aria-busy={formatting} aria-label="Описание картинки на немецком" /><div className="picture-answer-meta"><span>Максимум 10 000 символов</span><span>{answer.length} / 10 000</span></div>{formatting && <div className="picture-dictation-hint" role="status" aria-live="polite">Подождите немного — расставляем пробелы, запятые и точки…</div>}{inputMode === 'voice' && !formatting && <div className="picture-dictation-hint">После диктовки будут расставлены пробелы, запятые и точки. Затем текст можно исправить вручную.</div>}{speechError && <div className="picture-speech-error" role="status">{speechError}</div>}{inputMode === 'voice' && speechState === 'listening' && <div className="picture-listening-indicator" role="status" aria-live="polite"><span className="picture-listening-dot" aria-hidden="true" /><span>Слушаю вас</span><span className="picture-speech-wave" aria-hidden="true">{Array.from({ length: 7 }, (_, bar) => <i key={bar} ref={(el) => { if (el) waveBarRefs.current[bar] = el; }} />)}</span></div>}</>}
       <div className="picture-actions">
          {!isRevealed ? null : startedAt !== null ? <button className="btn-primary" onClick={finish}><Check size={17} /> Завершить</button> : <>
             <button className="btn-primary" disabled={checking || formatting || !answer.trim()} onClick={() => void submit()}><Send size={17} /> {checking ? 'Проверка…' : 'Отправить ответ'}</button>
            <button className="btn-secondary" disabled={checking || formatting} onClick={restart}><RotateCcw size={17} /> Начать заново</button>
            <button className="btn-secondary" disabled={checking || formatting} onClick={next}><SkipForward size={17} /> Следующая картинка</button>
        </>}
         {startedAt !== null && <button className="btn-secondary" onClick={skip}><SkipForward size={17} /> Пропустить</button>}
         {startedAt !== null && inputMode === 'voice' && speechState === 'listening' && <button className="btn-secondary" onClick={stopSpeech}>Остановить диктовку</button>}
         {startedAt !== null && inputMode === 'voice' && speechState === 'idle' && <button className="btn-secondary" onClick={() => { void startSpeech().then((started) => { if (started) void startAudioVisualizer(); }); }}>Продолжить диктовку</button>}
      </div>
      {result && <div className="picture-check-result" aria-live="polite">
        <div className="picture-score">Оценка: <strong>{result.score} / {result.maxScore}</strong></div>
        <div className="picture-categories">Содержание: {result.categories.content}/25 · Грамматика: {result.categories.grammar}/25 · Лексика: {result.categories.vocabulary}/25 · Связность: {result.categories.fluency}/25 · Уровень: {result.level}</div>
        <div className="picture-report">{result.report}</div>
        <div className="picture-marked-text" aria-label="Проверенный текст">{result.segments.map((segment, segmentIndex) => <button type="button" key={`${segmentIndex}-${segment.text}`} className={`picture-segment picture-segment--${segment.severity} ${selectedSegment === segmentIndex ? 'is-selected' : ''}`} onClick={() => setSelectedSegment(selectedSegment === segmentIndex ? null : segmentIndex)} title={segment.note}>{segment.text}</button>)}</div>
        {selectedSegment !== null && (result.segments[selectedSegment]?.note || result.segments[selectedSegment]?.correction) && <div className="picture-segment-note">{result.segments[selectedSegment].note}{result.segments[selectedSegment].correction ? <span className="picture-segment-correction">Правильно: <strong>{result.segments[selectedSegment].correction}</strong></span> : null}</div>}
         {result.correctedText && result.correctedText !== answer && <div className="picture-corrected"><strong>Исправленный вариант:</strong><br />{result.correctedText}</div>}
         {result.usefulExpressions.length > 0 && <details><summary>Полезные выражения</summary><ul>{result.usefulExpressions.map((item) => <li key={item}>{item}</li>)}</ul></details>}
          <button className="btn-secondary" onClick={() => start(inputMode ?? 'text')}><RotateCcw size={17} /> Попробовать ещё раз</button>
          <button className="btn-secondary" disabled={checking} onClick={next}><SkipForward size={17} /> Следующая картинка</button>
      </div>}
      <div className="picture-counter">Случайная картинка · {pictures.length} доступно</div>
    </section>
  );
}
