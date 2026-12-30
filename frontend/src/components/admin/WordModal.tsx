import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Volume2 } from 'lucide-react';
import { Modal } from '../Modal';
import { getErrorMessage } from '../../api/request';
import { PART_OF_SPEECH_OPTIONS } from '../../utils/partOfSpeech';
import { wordCategoryIds } from '../../utils/wordCategories';
import type { PartOfSpeech, Word, Category } from '../../types';
import type { SharedVerbCaseModel, SharedVerbComplement } from '@sprachfunke/shared';
import { CategoryPicker } from '../CategoryPicker';
import { speakGerman } from '../../utils/audio';

interface WordModalProps {
  word: Word | null;
  categories: Category[];
  onClose: () => void;
  onSave: (wordData: Partial<Word>) => Promise<void>;
}

/** '' in the <select> means "let the server infer it from the rest of the entry". */
const AUTO = '';

export const WordModal: React.FC<WordModalProps> = ({ word, categories, onClose, onSave }) => {
  const [de, setDe] = useState(() => word?.de ?? '');
  const [ru, setRu] = useState(() => word?.ru ?? '');
  const [hint, setHint] = useState(() => word?.hint || '');
  const [exampleDe, setExampleDe] = useState(() => word?.exampleDe || '');
  const [exampleRu, setExampleRu] = useState(() => word?.exampleRu || '');
  const [partOfSpeech, setPartOfSpeech] = useState<PartOfSpeech | typeof AUTO>(() => word?.partOfSpeech ?? AUTO);
  const [plural, setPlural] = useState(() => word?.plural || '');
  const [feminine, setFeminine] = useState(() => word?.feminine || '');
  const [praeteritum, setPraeteritum] = useState(() => word?.praeteritum || '');
  const [partizip2, setPartizip2] = useState(() => word?.partizip2 || '');
  const [partizip2Distractors, setPartizip2Distractors] = useState(() => (word?.partizip2Distractors ?? []).join('\n'));
  const [hilfsverb, setHilfsverb] = useState<'haben' | 'sein' | ''>(() => word?.hilfsverb ?? '');
  const requiredCase = word?.requiredCase ?? '';
  const [caseModels, setCaseModels] = useState<SharedVerbCaseModel[]>(() => word?.caseModels ?? []);
  const [praesensIch, setPraesensIch] = useState(() => word?.praesensIch || '');
  const [praesensDu, setPraesensDu] = useState(() => word?.praesensDu || '');
  const [praesensErSieEs, setPraesensErSieEs] = useState(() => word?.praesensErSieEs || '');
  const [praesensWir, setPraesensWir] = useState(() => word?.praesensWir || '');
  const [praesensIhr, setPraesensIhr] = useState(() => word?.praesensIhr || '');
  const [praesensSie, setPraesensSie] = useState(() => word?.praesensSie || '');
  const [showConjugation, setShowConjugation] = useState(() => Boolean(word?.praesensIch || word?.praesensDu || word?.praesensErSieEs));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The word's categories in the order they were ticked; the first one is the primary one. */
  const [categoryIds, setCategoryIds] = useState<string[]>(() => {
    if (word) return wordCategoryIds(word);
    if (!categories.length) return [];
    let savedCategoryId: string | null = null;
    try { savedCategoryId = localStorage.getItem('admin_last_word_category_id'); } catch { /* storage unavailable */ }
    const savedExists = savedCategoryId !== null && categories.some((category) => category.id === savedCategoryId);
    return [savedExists ? savedCategoryId as string : categories[0].id];
  });
  const categorySelectionInitialized = useRef(Boolean(word || categories.length));
  const LAST_CATEGORY_KEY = 'admin_last_word_category_id';

  useEffect(() => {
    if (categorySelectionInitialized.current || word || categories.length === 0) return;
    let savedCategoryId: string | null = null;
    try { savedCategoryId = localStorage.getItem(LAST_CATEGORY_KEY); } catch { /* storage unavailable */ }
    const savedExists = savedCategoryId !== null && categories.some((category) => category.id === savedCategoryId);
    setCategoryIds([savedExists ? savedCategoryId as string : categories[0].id]);
    categorySelectionInitialized.current = true;
  }, [categories, word]);

  const primaryCategory = categories.find((c) => c.id === categoryIds[0]);
  const noCategory = categoryIds.length === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !de.trim() || !ru.trim() || noCategory) return;
    try {
      localStorage.setItem(LAST_CATEGORY_KEY, categoryIds[0]);
    } catch {
      // Non-blocking
    }
    const isVerb = partOfSpeech === 'verb' || (
      !partOfSpeech && Boolean(hilfsverb || praeteritum || partizip2 || partizip2Distractors.trim() || praesensIch || praesensDu || praesensErSieEs || praesensWir || praesensIhr || praesensSie)
    );
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
      de,
      ru,
      hint: hint || null,
      exampleDe: exampleDe || null,
      exampleRu: exampleRu || null,
      partOfSpeech: partOfSpeech || null,
      plural: plural || null,
      feminine: feminine || null,
      praeteritum: praeteritum || null,
       partizip2: partizip2 || null,
       partizip2Distractors: partizip2Distractors.split('\n').map((form) => form.trim()).filter(Boolean),
      ...(isVerb ? { hilfsverb: hilfsverb || null } : {}),
      requiredCase: requiredCase || null,
      caseModels,
      praesensIch: praesensIch || null,
      praesensDu: praesensDu || null,
      praesensErSieEs: praesensErSieEs || null,
      praesensWir: praesensWir || null,
      praesensIhr: praesensIhr || null,
      praesensSie: praesensSie || null,
      categoryId: categoryIds[0],
      categoryIds,
      });
    } catch (error) {
      setSaveError(getErrorMessage(error, 'Не удалось сохранить слово. Проверьте соединение и попробуйте ещё раз.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={word ? 'Редактировать слово' : 'Новое слово'} size="lg" onClose={onClose} closeOnBackdrop={false}>
      <form onSubmit={handleSubmit} className="modal-form">
        <div className="modal-body modal-body--form">
          {saveError && <div className="form-error word-save-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{saveError}</span>
          </div>}
          <div className="form-grid-2">
            <div>
              <label className="field-label" htmlFor="word-de">Немецкий (с артиклем) *</label>
              <input id="word-de" type="text" className="text-input w-full" placeholder="der Tisch / sein" value={de} onChange={(e) => setDe(e.target.value)} required />
            </div>
            <div>
              <label className="field-label" htmlFor="word-ru">Русский перевод *</label>
              <input id="word-ru" type="text" className="text-input w-full" placeholder="стол / быть" value={ru} onChange={(e) => setRu(e.target.value)} required />
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="word-hint">Подсказка (чтобы отличать похожие переводы)</label>
            <input id="word-hint" type="text" className="text-input w-full" placeholder="напр. «коса (причёска)» или «замок (здание)»" value={hint} onChange={(e) => setHint(e.target.value)} />
          </div>
          <div className="form-grid-2">
            <div>
              <label className="field-label" htmlFor="word-example-de">Пример на немецком</label>
              <textarea id="word-example-de" className="text-input w-full" rows={2} lang="de" placeholder="Der Tisch steht am Fenster." value={exampleDe} onChange={(e) => setExampleDe(e.target.value)} />
              {exampleDe.trim() && <button type="button" className="btn-secondary btn-xs" onClick={() => void speakGerman(exampleDe, 'sentence')}><Volume2 size={14} aria-hidden="true" /> Озвучить пример</button>}
            </div>
            <div>
              <label className="field-label" htmlFor="word-example-ru">Перевод примера</label>
              <textarea id="word-example-ru" className="text-input w-full" rows={2} placeholder="Стол стоит у окна." value={exampleRu} onChange={(e) => setExampleRu(e.target.value)} />
            </div>
          </div>

          <div role="group" aria-labelledby="word-categories-label">
            <span id="word-categories-label" className="field-label">Категории * (можно несколько)</span>
            <CategoryPicker categories={categories} selected={categoryIds} onChange={setCategoryIds} />
            <div className="category-primary-note">
              {primaryCategory
                ? `Основная категория — первая отмеченная: ${primaryCategory.icon || '📌'} ${primaryCategory.name}. `
                : ''}
              Слово остаётся одной карточкой, сколько бы категорий ни было.
            </div>
            {noCategory && (
              <div className="form-error" role="alert">
                <AlertCircle size={16} /> Выберите хотя бы одну категорию.
              </div>
            )}
          </div>

          <div>
            <label className="field-label" htmlFor="word-pos">
              Часть речи{' '}
              <span className="field-label--xs">(определяет, попадёт ли слово в тренажёр глаголов)</span>
            </label>
            <select id="word-pos" className="text-input w-full" value={partOfSpeech} onChange={(e) => setPartOfSpeech(e.target.value as PartOfSpeech | typeof AUTO)}>
              <option value={AUTO}>Определить автоматически</option>
              {PART_OF_SPEECH_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="field-label" htmlFor="word-plural">Множественное число (Plural)</label>
              <input id="word-plural" type="text" className="text-input w-full" placeholder="die Tische" value={plural} onChange={(e) => setPlural(e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="word-feminine">Женский род (профессии)</label>
              <input id="word-feminine" type="text" className="text-input w-full" placeholder="die Ärztin" value={feminine} onChange={(e) => setFeminine(e.target.value)} />
            </div>
          </div>

          <div className="form-section">
            <div className="form-section-title">Основные формы глагола (для глаголов)</div>
            <div>
              <span className="field-label field-label--sm">Модели управления (заполняются по проверенным источникам)</span>
              {caseModels.map((model, modelIndex) => (
                <div className="form-section" key={model.id}>
                  <label className="field-label" htmlFor={`case-construction-${model.id}`}>Конструкция</label>
                  <input id={`case-construction-${model.id}`} className="text-input w-full" value={model.construction} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, construction: e.target.value } : item))} />
                  <label className="field-label" htmlFor={`case-example-de-${model.id}`}>Пример на немецком</label>
                  <input id={`case-example-de-${model.id}`} className="text-input w-full" lang="de" value={model.exampleDe} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, exampleDe: e.target.value } : item))} />
                  {model.exampleDe.trim() && <button type="button" className="btn-secondary btn-xs" onClick={() => void speakGerman(model.exampleDe, 'sentence')}><Volume2 size={14} aria-hidden="true" /> Озвучить пример</button>}
                  <label className="field-label" htmlFor={`case-example-ru-${model.id}`}>Перевод примера</label>
                  <input id={`case-example-ru-${model.id}`} className="text-input w-full" value={model.exampleRu} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, exampleRu: e.target.value } : item))} />
                  {model.complements.map((complement, complementIndex) => (
                    <div className="form-grid-2" key={complement.id}>
                      <label className="field-label" htmlFor={`case-target-${complement.id}`}>Дополнение в примере
                        <input id={`case-target-${complement.id}`} className="text-input w-full" value={complement.target} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, complements: item.complements.map((part, i) => i === complementIndex ? { ...part, target: e.target.value } : part) } : item))} />
                      </label>
                      <label className="field-label" htmlFor={`case-prep-${complement.id}`}>Предлог (необязательно)
                        <input id={`case-prep-${complement.id}`} className="text-input w-full" value={complement.preposition ?? ''} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, complements: item.complements.map((part, i) => i === complementIndex ? { ...part, preposition: e.target.value || null } : part) } : item))} />
                      </label>
                      <label className="field-label" htmlFor={`case-value-${complement.id}`}>Падеж
                        <select id={`case-value-${complement.id}`} className="text-input w-full" value={complement.grammaticalCase} onChange={(e) => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, complements: item.complements.map((part, i) => i === complementIndex ? { ...part, grammaticalCase: e.target.value as SharedVerbComplement['grammaticalCase'] } : part) } : item))}>
                          <option value="nominativ">Nominativ</option><option value="akkusativ">Akkusativ</option><option value="dativ">Dativ</option><option value="genitiv">Genitiv</option>
                        </select>
                      </label>
                      <button type="button" className="btn-secondary" aria-label="Удалить дополнение" onClick={() => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, complements: item.complements.filter((_, i) => i !== complementIndex) } : item))}>Удалить дополнение</button>
                    </div>
                  ))}
                  <button type="button" className="btn-secondary" onClick={() => setCaseModels((items) => items.map((item, index) => index === modelIndex ? { ...item, complements: [...item.complements, { id: crypto.randomUUID(), target: '', grammaticalCase: 'akkusativ' }] } : item))}>Добавить дополнение</button>
                  <button type="button" className="btn-secondary" aria-label={`Удалить модель ${modelIndex + 1}`} onClick={() => setCaseModels((items) => items.filter((_, index) => index !== modelIndex))}>Удалить модель</button>
                </div>
              ))}
              <button type="button" className="btn-secondary" onClick={() => setCaseModels((items) => [...items, { id: crypto.randomUUID(), construction: '', exampleDe: '', exampleRu: '', complements: [{ id: crypto.randomUUID(), target: '', grammaticalCase: 'akkusativ' }] }])}>Добавить модель управления</button>
              {requiredCase && <p className="field-label--xs">Старый падеж {requiredCase} сохранён отдельно; он не преобразован в модель без проверенного примера.</p>}
            </div>
            <div className="form-grid-3 form-row">
              <div>
                <label className="field-label field-label--sm" htmlFor="word-praeteritum">Präteritum</label>
                <input id="word-praeteritum" type="text" className="text-input w-full" placeholder="war / ging" value={praeteritum} onChange={(e) => setPraeteritum(e.target.value)} />
              </div>
              <div>
                <label className="field-label field-label--sm" htmlFor="word-partizip2">Partizip II</label>
                <input id="word-partizip2" type="text" className="text-input w-full" placeholder="gewesen / gegangen" value={partizip2} onChange={(e) => setPartizip2(e.target.value)} />
              </div>
              <div>
                <label className="field-label field-label--sm" htmlFor="word-hilfsverb">Вспомогательный</label>
                <select id="word-hilfsverb" className="text-input w-full" value={hilfsverb} onChange={(e) => setHilfsverb(e.target.value as 'haben' | 'sein' | '')}>
                  <option value="">Не указан</option>
                  <option value="haben">haben</option>
                  <option value="sein">sein</option>
                </select>
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="word-partizip2-distractors">Проверенные неверные формы Partizip II (по одной на строку)</label>
              <textarea id="word-partizip2-distractors" className="text-input w-full" lang="de" rows={3} value={partizip2Distractors} onChange={(e) => setPartizip2Distractors(e.target.value)} />
              <p className="field-label--xs">Добавляйте только заведомо неверные формы этого глагола. Без них тест с выбором ответа не показывается (кроме проверенных вариантов для gehen).</p>
            </div>

            <button
              type="button"
              className="btn-secondary conjugation-toggle"
              onClick={() => setShowConjugation((prev) => !prev)}
            >
              {showConjugation ? '▲ Скрыть спряжение в Präsens' : '▼ Настроить спряжение в Präsens (ich, du, er, wir, ihr, sie)'}
            </button>

            {showConjugation && (
              <div className="conjugation-panel">
                <div className="conjugation-hint">
                  Формы настоящего времени (Präsens) — например, для <em>sein</em> (bin, bist, ist...):
                </div>
                <div className="form-grid-3">
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-ich">ich</label>
                    <input id="word-praesens-ich" type="text" className="text-input w-full" placeholder="bin" value={praesensIch} onChange={(e) => setPraesensIch(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-du">du</label>
                    <input id="word-praesens-du" type="text" className="text-input w-full" placeholder="bist" value={praesensDu} onChange={(e) => setPraesensDu(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-er">er / sie / es</label>
                    <input id="word-praesens-er" type="text" className="text-input w-full" placeholder="ist" value={praesensErSieEs} onChange={(e) => setPraesensErSieEs(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-wir">wir</label>
                    <input id="word-praesens-wir" type="text" className="text-input w-full" placeholder="sind" value={praesensWir} onChange={(e) => setPraesensWir(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-ihr">ihr</label>
                    <input id="word-praesens-ihr" type="text" className="text-input w-full" placeholder="seid" value={praesensIhr} onChange={(e) => setPraesensIhr(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label--xs" htmlFor="word-praesens-sie">sie / Sie</label>
                    <input id="word-praesens-sie" type="text" className="text-input w-full" placeholder="sind" value={praesensSie} onChange={(e) => setPraesensSie(e.target.value)} />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Отмена</button>
          <button type="submit" className="btn-primary" disabled={saving || noCategory}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        </div>
      </form>
    </Modal>
  );
};
