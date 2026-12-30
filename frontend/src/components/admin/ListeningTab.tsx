import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  createListeningPassage, deleteListeningPassage, generateListeningQuestions, generateListeningText,
  getAdminListeningPassages, getListeningAIJob, updateListeningPassage,
} from '../../api/listening';
import type { ListeningDraft, ListeningPassage, ListeningQuestion } from '../../api/listening';
import { getErrorMessage, UserFacingError } from '../../api/request';
import { showToast } from '../../utils/toast';
import { questionCountLabel } from '../../utils/listening';
import { useConfirm } from '../../hooks/useConfirm';
import { Modal } from '../Modal';

const blankQuestion = (): ListeningQuestion => ({ prompt: '', options: ['', '', '', ''], answer: 0 });
const blankDraft = (): ListeningDraft => ({
  title: '', text: '', level: 'A2', isActive: false, questions: [blankQuestion()],
});

export function ListeningTab() {
  const confirm = useConfirm();
  const [items, setItems] = useState<ListeningPassage[]>([]);
  const [draft, setDraft] = useState<ListeningDraft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [aiCount, setAiCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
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

  const open = (item?: ListeningPassage) => {
    setEditing(item?.id ?? null);
    setDraft(item ? {
      title: item.title, text: item.text ?? '', level: item.level, isActive: item.isActive,
      questions: item.questions ?? [blankQuestion()],
    } : blankDraft());
    setTopic('');
    setError('');
    setAiStatus('');
  };
  const updateQuestion = (index: number, patch: Partial<ListeningQuestion>) =>
    setDraft((current) => current && ({
      ...current, questions: current.questions.map((question, at) => at === index ? { ...question, ...patch } : question),
    }));

  const waitForAI = async (jobId: string): Promise<unknown> => {
    for (let attempt = 0; attempt < 150; attempt++) {
      const job = await getListeningAIJob(jobId);
      if (job.status === 'completed') return job.result;
      if (job.status === 'failed') {
        const messages: Record<string, string> = {
          MISSING_API_KEY: 'Не задан ключ Gemini. Добавьте его в настройках ИИ.',
          MISSING_MODEL: 'Не выбрана модель Gemini для аудирования. Проверьте настройки ИИ.',
          INVALID_AI_RESPONSE: 'Gemini вернул неподходящий ответ. Попробуйте ещё раз или измените промпт.',
          AI_TIMEOUT: 'Gemini не ответил вовремя. Попробуйте позже; подробности — в журнале ИИ.',
          AI_JOB_INTERRUPTED: 'Генерация прервалась из-за перезапуска сервера. Повторите попытку.',
        };
        throw new UserFacingError(messages[job.error ?? ''] ?? 'Не удалось создать черновик. Подробности — в журнале ИИ.');
      }
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
    }
    throw new UserFacingError('Генерация занимает слишком много времени. Проверьте задачу в журнале ИИ.');
  };
  const fillText = async () => {
    if (!draft || !topic.trim()) { setError('Укажите тему для генерации'); setAiStatus(''); return; }
    if (draft.text.trim() && !await confirm('Заменить текущий текст новым черновиком ИИ? Сохранённые вопросы останутся без изменений.', {
      title: 'Заменить текст', confirmLabel: 'Заменить',
    })) return;
    setAiBusy(true); setError(''); setAiStatus('Gemini готовит текст…');
    try {
      const { jobId } = await generateListeningText(topic.trim(), draft.level);
      const result = await waitForAI(jobId) as { title: string; text: string };
      setDraft((current) => current && ({ ...current, title: result.title, text: result.text }));
      setAiStatus('Текст заполнен. Проверьте его перед сохранением.');
      showToast('Проверьте текст перед сохранением', 'success');
    } catch (failure) { setAiStatus(''); setError(getErrorMessage(failure, 'Не удалось создать текст через ИИ. Проверьте настройки модели и журнал ИИ.')); }
    finally { setAiBusy(false); }
  };
  const fillQuestions = async () => {
    if (!draft?.text.trim()) { setError('Сначала добавьте текст'); setAiStatus(''); return; }
    const existing = draft.questions.filter((q) => q.id || q.prompt.trim() || q.options.some((option) => option.trim()));
    const available = 30 - existing.length;
    if (available < 1 || !Number.isInteger(aiCount) || aiCount < 1 || aiCount > available) {
      setError(`Можно добавить от 1 до ${available} вопросов`);
      setAiStatus('');
      return;
    }
    setAiBusy(true); setError(''); setAiStatus('Gemini готовит вопросы…');
    try {
      const { jobId } = await generateListeningQuestions(draft.text, aiCount);
      const result = await waitForAI(jobId) as ListeningQuestion[];
      setDraft((current) => current && ({ ...current, questions: [...current.questions.filter((q) =>
        q.id || q.prompt.trim() || q.options.some((option) => option.trim())), ...result] }));
      setAiStatus('Вопросы добавлены. Проверьте ответы перед сохранением.');
      showToast('Проверьте вопросы и правильные ответы перед сохранением', 'success');
    } catch (failure) { setAiStatus(''); setError(getErrorMessage(failure, 'Не удалось создать вопросы через ИИ. Проверьте настройки модели и журнал ИИ.')); }
    finally { setAiBusy(false); }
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
  return <section className="card listening-admin">
    <div className="listening-admin-heading">
      <h3>Тексты для аудирования</h3>
      <button type="button" className="btn-primary" onClick={() => open()}><Plus size={16} aria-hidden="true" /> Добавить текст</button>
    </div>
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
          <label htmlFor="listening-ai-topic">Тема для ИИ</label>
          <div className="listening-editor-row">
            <input id="listening-ai-topic" name="topic" className="text-input" maxLength={300} value={topic}
              onChange={(event) => setTopic(event.target.value)} />
            <button type="button" className="btn-secondary" disabled={aiBusy} onClick={() => void fillText()}>
              <Sparkles size={16} aria-hidden="true" /> Заполнить текст ИИ
            </button>
          </div>
          <label htmlFor="listening-admin-title">Название</label>
          <input id="listening-admin-title" name="title" className="text-input" value={draft.title}
            maxLength={200} required onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          <label htmlFor="listening-admin-text">Текст на немецком</label>
          <textarea id="listening-admin-text" name="text" className="text-input" rows={10} maxLength={10000}
            required lang="de" value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
          <div className="listening-editor-row">
            <div><label htmlFor="listening-ai-count">Сколько вопросов создать ИИ</label>
              <input id="listening-ai-count" name="aiCount" type="number" min={1} max={30} className="text-input"
                value={aiCount} onChange={(event) => setAiCount(Number(event.target.value))} /></div>
            <button type="button" className="btn-secondary" disabled={aiBusy}
              onClick={() => void fillQuestions()}><Sparkles size={16} aria-hidden="true" /> Заполнить вопросы ИИ</button>
          </div>
          <h4>Вопросы ({draft.questions.length} из 30)</h4>
          {draft.questions.map((question, index) => <fieldset className="listening-editor-question" key={question.id ?? `new-${index}`}>
            <legend>Вопрос {index + 1}</legend>
            <label htmlFor={`listening-question-${index}`}>Формулировка</label>
            <input id={`listening-question-${index}`} name={`question-${index}`} className="text-input"
              maxLength={500} required value={question.prompt}
              onChange={(event) => updateQuestion(index, { prompt: event.target.value })} />
            {question.options.map((option, optionIndex) => <div key={optionIndex}>
              <label htmlFor={`listening-option-${index}-${optionIndex}`}>Вариант {optionIndex + 1}{question.answer === optionIndex ? ' — правильный' : ''}</label>
              <div className="listening-editor-row">
                <input id={`listening-option-${index}-${optionIndex}`} name={`option-${index}-${optionIndex}`}
                  className="text-input" maxLength={300} required value={option}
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
          {!error && aiStatus && <p role="status" className="listening-editor-feedback">{aiStatus}</p>}
          <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>Отмена</button>
          <button type="submit" className="btn-primary" disabled={busy || aiBusy}>Сохранить</button>
        </div>
      </form>
    </Modal>}
  </section>;
}
