import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  createListeningPassage, deleteListeningPassage, getAdminListeningPassages,
  getListeningGenerations, retryListeningGeneration, startListeningGeneration, updateListeningPassage,
} from '../../api/listening';
import type { ListeningDraft, ListeningGeneration, ListeningPassage, ListeningQuestion } from '../../api/listening';
import { getErrorMessage } from '../../api/request';
import { showToast } from '../../utils/toast';
import { actionableListeningGenerations, questionCountLabel } from '../../utils/listening';
import { useConfirm } from '../../hooks/useConfirm';
import { Modal } from '../Modal';

const blankQuestion = (): ListeningQuestion => ({ prompt: '', options: ['', '', '', ''], answer: 0 });
const blankDraft = (): ListeningDraft => ({
  title: '', text: '', level: 'A2', isActive: false, questions: [blankQuestion()],
});
const generationStatus: Record<ListeningGeneration['status'], string> = {
  queued: 'Ожидает',
  text_generating: 'ИИ создаёт текст',
  text_ready: 'Текст готов · вопросы в очереди',
  questions_generating: 'ИИ создаёт вопросы',
  questions_ready: 'Вопросы готовы · ожидает сохранения',
  saving: 'Сохраняется черновик',
  completed: 'Черновик готов',
  failed: 'Ошибка генерации',
};
const generationErrors: Record<string, string> = {
  MISSING_API_KEY: 'Не задан ключ Gemini в настройках ИИ.',
  MISSING_MODEL: 'Не выбрана модель Gemini для аудирования.',
  INVALID_AI_RESPONSE: 'ИИ вернул неподходящий текст или вопросы. Проверьте промпт и повторите задачу.',
  AI_TIMEOUT: 'Gemini не ответил вовремя.',
  AI_ERROR: 'Не удалось создать аудирование. Подробности — в журнале ИИ.',
};

export function ListeningTab() {
  const confirm = useConfirm();
  const [items, setItems] = useState<ListeningPassage[]>([]);
  const [draft, setDraft] = useState<ListeningDraft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState('A2');
  const [count, setCount] = useState(5);
  const [generations, setGenerations] = useState<ListeningGeneration[]>([]);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try { setItems(await getAdminListeningPassages()); }
    catch (failure) { setError(getErrorMessage(failure, 'Не удалось загрузить тексты')); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    const task = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(task);
  }, []);
  useEffect(() => {
    let active = true;
    let pending = false;
    let previous = '';
    const poll = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const jobs = await getListeningGenerations();
        if (!active) return;
        setGenerations(jobs);
        const completed = jobs.filter((job) => job.status === 'completed')
          .map((job) => job.id).join(',');
        if (completed !== previous) {
          previous = completed;
          if (completed) await refresh();
        }
      } catch (failure) {
        if (active) setError(getErrorMessage(failure, 'Не удалось загрузить задачи аудирования'));
      } finally { pending = false; }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    document.addEventListener('visibilitychange', poll);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, []);

  const open = (item?: ListeningPassage) => {
    setEditing(item?.id ?? null);
    setDraft(item ? {
      title: item.title, text: item.text ?? '', level: item.level, isActive: item.isActive,
      questions: item.questions ?? [blankQuestion()],
    } : blankDraft());
    setError('');
  };
  const updateQuestion = (index: number, patch: Partial<ListeningQuestion>) =>
    setDraft((current) => current && ({
      ...current, questions: current.questions.map((question, at) => at === index ? { ...question, ...patch } : question),
    }));

  const generate = async (event: FormEvent) => {
    event.preventDefault();
    if (!topic.trim() || !Number.isInteger(count) || count < 1 || count > 30) {
      setError('Укажите тему и число вопросов от 1 до 30');
      return;
    }
    setGenerating(true); setError('');
    try {
      await startListeningGeneration(topic.trim(), level, count);
      setTopic('');
      showToast('Задача запущена. Можно закрыть вкладку — результат сохранится.', 'success');
      void getListeningGenerations().then(setGenerations).catch(() => undefined);
    } catch (failure) { setError(getErrorMessage(failure, 'Не удалось запустить генерацию')); }
    finally { setGenerating(false); }
  };
  const retry = async (job: ListeningGeneration) => {
    setError('');
    try {
      await retryListeningGeneration(job.id);
      void getListeningGenerations().then(setGenerations).catch(() => undefined);
    } catch (failure) { setError(getErrorMessage(failure, 'Не удалось повторить задачу')); }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setError('');
    try {
      if (editing) await updateListeningPassage(editing, draft);
      else await createListeningPassage(draft);
      setDraft(null);
      await refresh();
      showToast('Текст сохранён', 'success');
    } catch (failure) { setError(getErrorMessage(failure, 'Не удалось сохранить текст')); }
    finally { setBusy(false); }
  };
  const remove = async (item: ListeningPassage) => {
    if (!await confirm(`Удалить «${item.title}» и все вопросы?`, {
      title: 'Удалить текст', confirmLabel: 'Удалить', danger: true,
    })) return;
    try { await deleteListeningPassage(item.id); await refresh(); }
    catch (failure) { setError(getErrorMessage(failure, 'Не удалось удалить текст')); }
  };
  const visibleGenerations = actionableListeningGenerations(generations, items);
  return <section className="card listening-admin">
    <div className="listening-admin-heading">
      <h3>Тексты для аудирования</h3>
      <button type="button" className="btn-primary" onClick={() => open()}><Plus size={16} aria-hidden="true" /> Добавить текст</button>
    </div>
    <form className="listening-generation-form" onSubmit={(event) => void generate(event)}>
      <h4>Создать аудирование с ИИ</h4>
      <p>Укажите тему, уровень и число вопросов. ИИ сохранит текст и вопросы на немецком как черновик, даже если закрыть вкладку.</p>
      <label htmlFor="listening-ai-topic">Тема</label>
      <input id="listening-ai-topic" name="topic" className="text-input" maxLength={300} required
        value={topic} onChange={(event) => setTopic(event.target.value)} />
      <div className="listening-editor-row">
        <div><label htmlFor="listening-ai-level">Уровень</label>
          <select id="listening-ai-level" name="level" className="text-input" value={level}
            onChange={(event) => setLevel(event.target.value)}>
            {['A1', 'A2', 'B1', 'B2', 'C1'].map((value) => <option key={value}>{value}</option>)}
          </select></div>
        <div><label htmlFor="listening-ai-count">Количество вопросов</label>
          <input id="listening-ai-count" name="count" type="number" min={1} max={30} required
            className="text-input" value={count} onChange={(event) => setCount(Number(event.target.value))} /></div>
      </div>
      <button type="submit" className="btn-primary" disabled={generating}>
        {generating ? 'Отправляем…' : 'Создать с ИИ'}
      </button>
    </form>
    {!loading && visibleGenerations.length > 0 && <div className="listening-generation-list" aria-live="polite">
      <h4>Задачи генерации</h4>
      {visibleGenerations.map((job) => <div key={job.id} className="listening-admin-item">
        <div><strong>{job.topic}</strong><p>{job.level} · {questionCountLabel(job.count)} · {generationStatus[job.status]}</p>
          {job.status === 'failed' && <p role="alert">{generationErrors[job.error ?? ''] ?? generationErrors.AI_ERROR}</p>}
        </div>
        <div className="listening-admin-actions">
          {job.status === 'completed' && job.passageId && items.some((item) => item.id === job.passageId) &&
            <button type="button" className="btn-secondary" onClick={() =>
              open(items.find((item) => item.id === job.passageId))}>Проверить черновик</button>}
          {job.status === 'failed' && <button type="button" className="btn-secondary" onClick={() => void retry(job)}>Повторить</button>}
        </div>
      </div>)}
    </div>}
    {loading && <p>Загрузка…</p>}
    {!loading && !items.length && <p>Текстов пока нет.</p>}
    {error && !draft && <p role="alert" className="status-msg status-msg--error">{error}</p>}
    <div className="listening-admin-list">
      {items.map((item) => <div key={item.id} className="listening-admin-item">
        <div><strong lang="de">{item.title}</strong><p>{item.level} · {questionCountLabel(item.questionCount)} · {item.isActive ? 'Опубликован' : 'Черновик'}</p></div>
        <div className="listening-admin-actions">
          <button type="button" className="btn-secondary" onClick={() => open(item)}>Редактировать</button>
          <button type="button" className="btn-secondary" aria-label={`Удалить ${item.title}`} onClick={() => void remove(item)}><Trash2 size={17} aria-hidden="true" /></button>
        </div>
      </div>)}
    </div>
    {draft && <Modal title={editing ? 'Редактировать аудирование' : 'Новое аудирование'}
      size="xl" closeOnBackdrop={false} onClose={() => setDraft(null)}>
      <form onSubmit={(event) => void save(event)} className="modal-form listening-editor">
        <div className="modal-body">
          <label htmlFor="listening-admin-level">Уровень</label>
          <select id="listening-admin-level" name="level" className="text-input" value={draft.level}
            onChange={(event) => setDraft({ ...draft, level: event.target.value })}>
            {['A1', 'A2', 'B1', 'B2', 'C1'].map((level) => <option key={level}>{level}</option>)}
          </select>
          <label htmlFor="listening-admin-title">Название</label>
          <input id="listening-admin-title" name="title" className="text-input" value={draft.title}
            maxLength={200} required onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          <label htmlFor="listening-admin-text">Текст на немецком</label>
          <textarea id="listening-admin-text" name="text" className="text-input" rows={10} maxLength={10000}
            required lang="de" value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
          <h4>Вопросы ({draft.questions.length} из 30)</h4>
          {draft.questions.map((question, index) => <fieldset className="listening-editor-question" key={question.id ?? `new-${index}`}>
            <legend>Вопрос {index + 1}</legend>
            <label htmlFor={`listening-question-${index}`}>Формулировка</label>
              <input id={`listening-question-${index}`} name={`question-${index}`} className="text-input" lang="de"
              maxLength={500} required value={question.prompt}
              onChange={(event) => updateQuestion(index, { prompt: event.target.value })} />
            {question.options.map((option, optionIndex) => <div key={optionIndex}>
              <label htmlFor={`listening-option-${index}-${optionIndex}`}>Вариант {optionIndex + 1}{question.answer === optionIndex ? ' — правильный' : ''}</label>
              <div className="listening-editor-row">
                <input id={`listening-option-${index}-${optionIndex}`} name={`option-${index}-${optionIndex}`}
                   className="text-input" lang="de" maxLength={300} required value={option}
                  onChange={(event) => updateQuestion(index, {
                    options: question.options.map((item, at) => at === optionIndex ? event.target.value : item),
                  })} />
                <label className="listening-correct-option" htmlFor={`listening-correct-${index}-${optionIndex}`}>
                  <input id={`listening-correct-${index}-${optionIndex}`} type="radio" name={`correct-${index}`} checked={question.answer === optionIndex}
                    onChange={() => updateQuestion(index, { answer: optionIndex })} /> Правильный
                </label>
              </div>
            </div>)}
            <button type="button" className="btn-secondary" disabled={draft.questions.length === 1}
              onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, at) => at !== index) })}>Удалить вопрос</button>
          </fieldset>)}
          <button type="button" className="btn-secondary" disabled={draft.questions.length >= 30}
            onClick={() => setDraft({ ...draft, questions: [...draft.questions, blankQuestion()] })}><Plus size={16} aria-hidden="true" /> Добавить вопрос</button>
          <label className="listening-publish" htmlFor="listening-active"><input id="listening-active" type="checkbox" name="isActive" checked={draft.isActive}
            onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} /> Опубликовать для учеников</label>
        </div>
        <div className="modal-footer">
          {error && <p role="alert" className="status-msg status-msg--error listening-editor-feedback">{error}</p>}
           <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>Отмена</button>
           <button type="submit" className="btn-primary" disabled={busy}>Сохранить</button>
        </div>
      </form>
    </Modal>}
  </section>;
}
