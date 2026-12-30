import { useEffect, useRef, useState } from 'react';
import { Check, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { checkListeningAnswers, getListeningAudio, getListeningPassage, getListeningPassages } from '../api/listening';
import type { ListeningPassage } from '../api/listening';
import { getErrorMessage } from '../api/request';
import { buildListeningQuiz, formatListeningTime, listeningCompletion, questionCountLabel, remainingListeningQuestions } from '../utils/listening';
import type { QuizQuestion } from '../utils/listening';
import { readListeningProgress, resetListeningProgress, updateListeningProgress } from '../utils/listeningProgress';
import { SRS_SYNCED_EVENT } from '../utils/srsSync';
import { getUISettings } from '../utils/uiSettings';
import { useConfirm } from '../hooks/useConfirm';
import { ModeSwitch } from './ModeSwitch';

type DisplayMode = 'audio' | 'text';

export function ListeningTrainer({ onAnswer }: { onAnswer: (correct: boolean) => void }) {
  const [passages, setPassages] = useState<ListeningPassage[]>([]);
  const [passageId, setPassageId] = useState('');
  const [mode, setMode] = useState<DisplayMode>('audio');
  const [showText, setShowText] = useState(false);
  const [count, setCount] = useState(5);
  const [passage, setPassage] = useState<ListeningPassage | null>(null);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, { correct: boolean; answer: number }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingAnswers, setCheckingAnswers] = useState(false);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [progress, setProgress] = useState(readListeningProgress);
  const confirm = useConfirm();
  const audio = useRef<HTMLAudioElement | null>(null);
  const checking = useRef(false);
  const url = useRef<string | null>(null);
  const generation = useRef(0);
  const segmentsRef = useRef<string[]>([]);
  const passageIdRef = useRef('');
  const loadSegmentRef = useRef<(index: number, play: boolean) => Promise<void>>(async () => undefined);
  const segmentRef = useRef(0);

  const stop = () => {
    generation.current++;
    audio.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    if (audio.current) audio.current.removeAttribute('src');
    setPlaying(false);
    setLoadingAudio(false);
    setCurrentTime(0);
    setDuration(0);
    setSegmentIndex(0);
    segmentRef.current = 0;
    segmentsRef.current = [];
    passageIdRef.current = '';
  };
  useEffect(() => {
    let active = true;
    const requestGeneration = generation;
    const media = audio.current;
    const objectUrl = url;
    void getListeningPassages().then((items) => {
      if (active) { setPassages(items); setPassageId(items[0]?.id ?? ''); }
    }).catch((failure) => { if (active) setError(getErrorMessage(failure, 'Не удалось загрузить тексты')); });
    return () => { active = false; requestGeneration.current++; media?.pause(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); };
  }, []);
  useEffect(() => {
    const refresh = () => setProgress(readListeningProgress());
    window.addEventListener(SRS_SYNCED_EVENT, refresh);
    return () => window.removeEventListener(SRS_SYNCED_EVENT, refresh);
  }, []);

  const loadSegment = async (index: number, play: boolean) => {
    const player = audio.current;
    if (!player || index < 0 || index >= segmentsRef.current.length) return;
    const current = ++generation.current;
    player.pause();
    setPlaying(false);
    setLoadingAudio(true);
    setCurrentTime(0);
    setDuration(0);
    setSegmentIndex(index);
    segmentRef.current = index;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    player.removeAttribute('src');
    try {
      const blob = await getListeningAudio(passageIdRef.current, index);
      if (generation.current !== current) return;
      url.current = URL.createObjectURL(blob);
      player.src = url.current;
      player.volume = getUISettings().audioVolume;
      if (play) await player.play();
    } catch (failure) {
      if (generation.current === current) setError(getErrorMessage(failure, 'Не удалось воспроизвести текст'));
    } finally { if (generation.current === current) setLoadingAudio(false); }
  };
  useEffect(() => { loadSegmentRef.current = loadSegment; });

  const start = async () => {
    if (!passageId || !Number.isInteger(count) || count < 1) {
      setError('Выберите число вопросов от 1 до числа доступных');
      return;
    }
    setBusy(true);
    setError('');
    stop();
    try {
      const item = await getListeningPassage(passageId);
      if (!item.segments?.length || !item.questions?.length) throw new Error('Empty passage');
      const available = remainingListeningQuestions(item.questions, progress[item.id]);
      setPassage(item);
      setShowText(mode === 'text');
      passageIdRef.current = item.id;
      segmentsRef.current = item.segments;
      setQuiz(buildListeningQuiz(available, count));
      setAnswers({});
      setResults(null);
      // Prepare the first WAV on "start", so the later Play tap can start
      // synchronously even in Safari's stricter user-gesture audio policy.
      await loadSegmentRef.current(0, false);
    } catch (failure) { setError(getErrorMessage(failure, 'Не удалось начать аудирование')); }
    finally { setBusy(false); }
  };
  const closeSession = () => {
    stop();
    setPassage(null);
    setQuiz([]);
    setAnswers({});
    setResults(null);
    setError('');
  };
  const resetPassage = async (id: string) => {
    if (!await confirm('Удалить отметку о прослушивании и ответы на все вопросы этого текста? Счёт за уже проверенные ответы останется в общей статистике.', {
      title: 'Сбросить состояние текста?', confirmLabel: 'Сбросить', danger: true,
    })) return;
    if (passage?.id === id) closeSession();
    resetListeningProgress(id);
    setProgress(readListeningProgress());
  };

  const play = async () => {
    const player = audio.current;
    if (!player) return;
    if (player.ended) {
      if (segmentRef.current === segmentsRef.current.length - 1) {
        await loadSegmentRef.current(0, true);
        return;
      }
      player.currentTime = 0;
    }
    if (url.current) {
      try { await player.play(); } catch { setError('Не удалось воспроизвести текст'); }
    } else await loadSegmentRef.current(segmentRef.current, true);
  };
  const check = async () => {
    if (checking.current || results) return;
    if (!passage || quiz.some((question) => answers[question.id] === undefined)) {
      setError('Ответьте на все вопросы');
      return;
    }
    checking.current = true;
    setCheckingAnswers(true);
    setBusy(true);
    setError('');
    try {
      const response = await checkListeningAnswers(passage.id, quiz.map((question) => ({
        id: question.id, answer: question.originalIndices[answers[question.id]],
      })));
      setResults(Object.fromEntries(response.results.map((result) => [result.id, result])));
      setShowText(true);
      updateListeningProgress(passage.id, { answeredIds: response.results.map((result) => result.id) });
      setProgress(readListeningProgress());
      response.results.forEach((result) => onAnswer(result.correct));
    } catch (failure) { setError(getErrorMessage(failure, 'Не удалось проверить ответы')); }
    finally { checking.current = false; setCheckingAnswers(false); setBusy(false); }
  };

  const selected = passages.find((item) => item.id === passageId);
  const selectedProgress = progress[passageId];
  const selectedCompleted = selected ? listeningCompletion(selectedProgress, selected.questionIds ?? []).status === 'completed'
    : false;
  const remainingCount = selected ? (selectedCompleted ? selected.questionCount
    : selected.questionIds?.filter((id) => !selectedProgress?.answeredIds.includes(id)).length ?? selected.questionCount) : 30;
  const selectedCount = Math.min(count, remainingCount);
  const statusLabels = {
    new: 'Не начато', listened: 'Прослушано', partial: 'Частично', completed: 'Пройдено',
  } as const;
  return <section className="listening-layout">
    <audio ref={(node) => {
      if (!node || audio.current === node) return;
      audio.current = node;
      node.onplay = () => setPlaying(true);
      node.onpause = () => setPlaying(false);
      node.ontimeupdate = () => setCurrentTime(node.currentTime);
      node.onloadedmetadata = () => setDuration(Number.isFinite(node.duration) ? node.duration : 0);
      node.ondurationchange = () => setDuration(Number.isFinite(node.duration) ? node.duration : 0);
      node.onended = () => {
        if (segmentRef.current + 1 < segmentsRef.current.length) void loadSegmentRef.current(segmentRef.current + 1, true);
        else {
          setPlaying(false);
          if (passageIdRef.current) {
            updateListeningProgress(passageIdRef.current, { listened: true });
            setProgress(readListeningProgress());
          }
        }
      };
      node.onerror = () => setError('Не удалось воспроизвести фрагмент');
    }} preload="none" aria-label="Озвучка текста" />
    {!passage && <div className="card listening-card">
      <h3>Аудирование</h3>
      <label htmlFor="listening-passage">Текст</label>
      <select id="listening-passage" name="passage" className="text-input" value={passageId} disabled={busy} onChange={(event) => setPassageId(event.target.value)}>
        {passages.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.level} · {questionCountLabel(item.questionCount)}</option>)}
      </select>
      <ul className="listening-progress-list" role="list">
        {passages.map((item) => {
          const entry = progress[item.id];
          const { answered: done, status } = listeningCompletion(entry, item.questionIds ?? []);
          return <li key={item.id} className={item.id === passageId ? 'listening-progress-item listening-progress-item--selected' : 'listening-progress-item'}>
            <button type="button" className="listening-progress-choice" disabled={busy} onClick={() => setPassageId(item.id)}>
              <span><span lang="de">{item.title}</span> · {item.level}</span>
              <span className={`listening-status listening-status--${status}`}>{statusLabels[status]}</span>
            </button>
            {done > 0 && <progress className={status === 'completed' ? 'listening-progress-complete' : ''} aria-label={`Вопросы текста «${item.title}»`} value={done} max={item.questionCount} />}
            <span className="listening-progress-count">{done} из {questionCountLabel(item.questionCount)}</span>
          </li>;
        })}
      </ul>
      {selected && (selectedProgress?.listened || selectedProgress?.answeredIds.length) ? <button type="button"
        className="btn-secondary btn-danger-text listening-reset" disabled={busy}
        onClick={() => void resetPassage(selected.id)}>Сбросить состояние текста</button> : null}
      <ModeSwitch ariaLabel="Режим аудирования" value={mode} onChange={setMode} options={[
        { value: 'audio', label: 'Только аудио' }, { value: 'text', label: 'Аудио с текстом' },
      ]} />
      <label htmlFor="listening-count">Сколько вопросов: {selectedCount}</label>
      <input id="listening-count" name="questionCount" type="number" className="text-input" min={1}
        max={remainingCount} value={selectedCount}
        onChange={(event) => setCount(Number(event.target.value))} />
      <button type="button" className="btn-primary" disabled={busy || !selected || selectedCount < 1} onClick={() => void start()}>
        {busy && !passage ? 'Загрузка…' : selectedCompleted ? 'Повторить вопросы' : (selectedProgress?.answeredIds.length ? 'Продолжить' : 'Начать')}
      </button>
      {!passages.length && !error && <p>Пока нет опубликованных текстов для аудирования.</p>}
    </div>}
    {error && <p role="alert" className="status-msg status-msg--error">{error}</p>}
    {passage && <div className="card listening-card">
      <div className="listening-session-actions">
        <button type="button" className="btn-secondary listening-back" disabled={checkingAnswers} onClick={closeSession}>← К списку текстов</button>
        {(progress[passage.id]?.listened || progress[passage.id]?.answeredIds.length) ? <button type="button"
          className="btn-secondary btn-danger-text listening-reset" disabled={checkingAnswers}
          onClick={() => void resetPassage(passage.id)}>Сбросить состояние текста</button> : null}
      </div>
      <h3 lang="de">{passage.title}</h3>
      <p className="listening-progress-hint">
        Проверено {listeningCompletion(progress[passage.id], passage.questionIds ?? passage.questions?.map((question) => question.id ?? '') ?? []).answered} из {questionCountLabel(passage.questions?.length ?? 0)}
      </p>
      <div className="listening-player" role="group" aria-label="Управление озвучкой">
        <div className="listening-controls">
          <button type="button" className="btn-primary" disabled={loadingAudio} onClick={() => playing ? audio.current?.pause() : void play()}>
            {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            {playing ? 'Пауза' : loadingAudio ? 'Загрузка…' : currentTime > 0 ? 'Продолжить' : 'Слушать'}
          </button>
          <button type="button" className="btn-secondary" disabled={loadingAudio || segmentIndex === 0} onClick={() => void loadSegmentRef.current(segmentIndex - 1, playing)} aria-label="Предыдущий фрагмент"><SkipBack size={18} aria-hidden="true" /></button>
          <button type="button" className="btn-secondary" disabled={loadingAudio || segmentIndex === (passage.segments?.length ?? 1) - 1} onClick={() => void loadSegmentRef.current(segmentIndex + 1, playing)} aria-label="Следующий фрагмент"><SkipForward size={18} aria-hidden="true" /></button>
          <button type="button" className="btn-secondary" disabled={loadingAudio} onClick={() => void loadSegmentRef.current(0, true)} aria-label="Слушать сначала"><RotateCcw size={18} aria-hidden="true" /></button>
        </div>
        <label htmlFor="listening-seek">Фрагмент {segmentIndex + 1} из {passage.segments?.length ?? 1} · {formatListeningTime(currentTime)} / {formatListeningTime(duration)}</label>
        <input id="listening-seek" type="range" min={0} max={duration || 1} step={0.1}
          value={Math.min(currentTime, duration || 1)} disabled={loadingAudio || !duration}
          onChange={(event) => {
            if (!audio.current) return;
            audio.current.currentTime = Number(event.target.value);
            setCurrentTime(audio.current.currentTime);
          }} />
      </div>
      <button type="button" className="btn-secondary listening-text-toggle" aria-expanded={showText}
        aria-controls="listening-transcript" onClick={() => setShowText((visible) => !visible)}>
        {showText ? 'Скрыть текст' : 'Показать текст'}
      </button>
      <div id="listening-transcript" className="listening-transcript" hidden={!showText}>
        <h4>Текст аудирования</h4><p lang="de">{passage.text}</p>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void check(); }}>
        {quiz.map((question, index) => <fieldset key={question.id} className="listening-question">
          <legend>{index + 1}. <span lang="de">{question.prompt}</span></legend>
          <div className="listening-options">
            {question.options.map((option, optionIndex) => {
              const isSelected = answers[question.id] === optionIndex;
              const isCorrect = results?.[question.id]?.answer === question.originalIndices[optionIndex];
              const outcome = results && isCorrect ? ' listening-option--correct'
                : results && isSelected ? ' listening-option--incorrect'
                  : isSelected ? ' listening-option--selected' : '';
              return <label key={optionIndex} htmlFor={`answer-${question.id}-${optionIndex}`}
                className={`listening-option${outcome}`}>
                <input id={`answer-${question.id}-${optionIndex}`} className="listening-option-input" type="radio"
                  name={`question-${question.id}`} value={optionIndex} required
                  checked={isSelected} disabled={Boolean(results)}
                  onChange={() => setAnswers((previous) => ({ ...previous, [question.id]: optionIndex }))} />
                <span className="listening-option-letter" aria-hidden="true">{String.fromCharCode(65 + optionIndex)}</span>
                <span className="listening-option-text" lang="de">{option}</span>
                {results && (isCorrect || isSelected) && <span className="listening-option-result">
                  {isCorrect ? <Check size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
                  {isCorrect ? isSelected ? 'Верно' : 'Правильный ответ' : 'Ваш ответ'}
                </span>}
              </label>;
            })}
          </div>
        </fieldset>)}
        {results ? <p className="listening-result-summary" role="status">Правильно: {Object.values(results).filter((result) => result.correct).length} из {quiz.length}</p>
          : <button type="submit" className="btn-primary" disabled={busy}>Проверить ответы</button>}
      </form>
    </div>}
  </section>;
}
