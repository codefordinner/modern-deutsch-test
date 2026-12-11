import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Sliders, RefreshCw, Volume2 } from 'lucide-react';
import { FeedbackBox } from './FeedbackBox';
import { SRSIdleCard } from './srs/SRSIdleCard';
import { SRSSettingsSection } from './srs/SRSSettingsSection';
import { Modal } from './Modal';
import { ToolbarButton } from './ToolbarButton';
import { getErrorMessage } from '../api/request';
import { useCategories, useWords } from '../hooks/useDictionary';
import { usePersistentState } from '../hooks/usePersistentState';
import { useSRSProgress } from '../hooks/useSRSProgress';
import { useUISettings } from '../hooks/useUISettings';
import { useEnterToContinue } from '../hooks/useEnterToContinue';
import { ARTICLES, articleSrsKey, isArticleNoun, splitArticle } from '../utils/articles';
import type { Article } from '../utils/articles';
import { speakGerman } from '../utils/audio';
import { formatCategories, wordCategoryIds, wordInAnyCategory } from '../utils/wordCategories';
import type { Word } from '../types';
import { markSyncSettingsChanged } from '../utils/srsSync';

const DEFAULT_CATEGORIES = ['all'];

/**
 * Stored selection of categories: `['all']`, a list of ids, or `[]` (explicitly cleared).
 * Older versions saved a single id / 'all' as a plain string — still understood.
 */
function sanitizeCategories(raw: unknown): string[] {
  if (typeof raw === 'string') return raw ? [raw] : ['all'];
  if (Array.isArray(raw)) return raw.filter((c): c is string => typeof c === 'string');
  return ['all'];
}

/**
 * "der / die / das": the noun is shown without its article, the learner taps one of
 * three buttons (or presses 1 / 2 / 3). One Leitner card per noun — a noun that is in
 * several of the selected categories is still asked once.
 */
export const ArticlesTrainer: React.FC<{ onAnswer: (isCorrect: boolean) => void }> = ({ onAnswer }) => {
  const { words, hasData, error, isLoading, refetch } = useWords();
  const { categories } = useCategories();
  const { useSRS, setUseSRS, srsMap, recordAnswer, resetSRS, pickCard } = useSRSProgress('articles');
  const [uiSettings] = useUISettings();

  const [savedCats, setSavedCats] = usePersistentState<string[]>('articles_category', DEFAULT_CATEGORIES, sanitizeCategories);
  const setSavedCategories = useCallback((value: string[]) => { setSavedCats(value); markSyncSettingsChanged(); }, [setSavedCats]);
  // A saved category may have been deleted since: ignore the vanished ones, and if nothing is left
  // fall back to "all". An explicitly cleared list stays empty.
  const selectedCats = useMemo(() => {
    if (savedCats.length === 0 || savedCats.includes('all') || categories.length === 0) return savedCats;
    const valid = savedCats.filter((id) => categories.some((c) => c.id === id));
    return valid.length > 0 ? valid : ['all'];
  }, [savedCats, categories]);
  const isAllCategories = selectedCats.includes('all');

  const [current, setCurrent] = useState<Word | null>(null);
  const [picked, setPicked] = useState<Article | null>(null);
  const [isSrsOpen, setIsSrsOpen] = useState(false);
  const [selectedPool, setSelectedPool] = useState<Word[] | null>(null);

  const nouns = useMemo(() => words.filter(isArticleNoun), [words]);
  const pool = useMemo(
    () => (selectedCats.length === 0 ? [] : nouns.filter((w) => wordInAnyCategory(w, selectedCats))),
    [nouns, selectedCats]
  );
  const poolKeys = useMemo(() => pool.map((w) => articleSrsKey(w.id)), [pool]);
  const nounCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const noun of nouns) for (const id of wordCategoryIds(noun)) counts[id] = (counts[id] ?? 0) + 1;
    return counts;
  }, [nouns]);
  const scope = isAllCategories ? 'все категории' : `выбрано категорий: ${selectedCats.length}`;

  const nextWord = useCallback(() => {
    setCurrent(pickCard(pool, (w) => articleSrsKey(w.id)) ?? null);
    setSelectedPool(pool);
    setPicked(null);
  }, [pool, pickCard]);

  // `nextWord` changes exactly when the pool or the SRS switches change, so a fresh card is dealt then.
  useEffect(() => {
    queueMicrotask(nextWord);
  }, [nextWord]);

  const parts = current ? splitArticle(current.de) : null;

  const answer = useCallback(
    (article: Article) => {
      if (!current || !parts || picked) return;
      const isCorrect = article === parts.article;
      setPicked(article);
      recordAnswer(articleSrsKey(current.id), isCorrect);
      onAnswer(isCorrect);
    },
    [current, parts, picked, recordAnswer, onAnswer]
  );
  useEnterToContinue(picked !== null, nextWord);

  // Keys 1 / 2 / 3 answer; "Дальше" holds focus, so Enter / Space move on without a handler here.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isSrsOpen || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      const index = ['1', '2', '3'].indexOf(event.key);
      if (index >= 0) answer(ARTICLES[index]);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answer, isSrsOpen]);

  const loadError = !hasData && error !== undefined ? getErrorMessage(error, 'Не удалось загрузить слова') : null;
  const boxNumber = (current ? srsMap[articleSrsKey(current.id)]?.box : undefined) ?? 1;

  const renderBody = () => {
    if (loadError) {
      return (
        <div className="card state-card">
          <div className="state-icon">⚠️</div>
          <h3 className="state-title">Не удалось загрузить слова</h3>
          <p className="state-text state-text--narrow">{loadError}</p>
          <button className="btn-secondary" onClick={() => void refetch()}><RefreshCw size={14} /> Повторить</button>
        </div>
      );
    }
    if (isLoading) return <div className="card state-card state-card--compact">Загрузка слов...</div>;
    if (nouns.length === 0) {
      return (
        <div className="card state-card">
          <div className="state-icon">🔤</div>
          <h3 className="state-title">Нет существительных с артиклем</h3>
          <p className="state-text">
            Добавьте в словарь существительные, записанные с артиклем (<strong>der Tisch</strong>, <strong>die Stadt</strong>), — они появятся здесь автоматически.
          </p>
        </div>
      );
    }
    if (selectedCats.length === 0) {
      return (
        <div className="card state-card">
          <div className="state-icon">📂</div>
          <h3 className="state-title">Категории не выбраны</h3>
          <p className="state-text state-text--narrow">Выберите нужные категории или включите все сразу.</p>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setSavedCategories(['all'])}>Выбрать все категории</button>
            <button className="btn-secondary" onClick={() => setIsSrsOpen(true)}>Выбрать категории</button>
          </div>
        </div>
      );
    }
    if (pool.length === 0) {
      return (
        <div className="card state-card">
          <div className="state-icon">📂</div>
          <h3 className="state-title">В выбранных категориях нет подходящих слов</h3>
          <div className="state-actions">
            <button className="btn-primary" onClick={() => setSavedCategories(['all'])}>Все категории</button>
            <button className="btn-secondary" onClick={() => setIsSrsOpen(true)}>Выбрать категории</button>
          </div>
        </div>
      );
    }
    if (!current || !parts) return <SRSIdleCard exhausted={selectedPool === pool} />;

    return (
      <div className="question-card">
        <div className="question-header">
          <span className="question-prompt-label">Какой артикль?</span>
          {useSRS ? (
            <span className={`leitner-badge box-${boxNumber}`} title="Чем выше ящик, тем реже карточка">Ящик {boxNumber}</span>
          ) : (
            <span className="leitner-badge leitner-badge--random">Без SRS</span>
          )}
        </div>

        <div className="question-title-row">
          <h2 className="question-text" lang="de">{parts.noun}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => speakGerman(picked ? current.de : parts.noun)}
            title="Озвучить"
            aria-label="Озвучить"
          >
            <Volume2 size={18} />
          </button>
        </div>

        <div className="question-subtext">
          {current.ru}
          {uiSettings.showCategoryHint && formatCategories(current, '📁') ? ` · ${formatCategories(current, '📁')}` : ''}
        </div>
        {current.hint && <div className="question-subtext question-subtext--hint">💡 {current.hint}</div>}

        <div className="article-grid" role="group" aria-label="Выберите артикль">
          {ARTICLES.map((article, i) => {
            const state = !picked ? '' : article === parts.article ? 'is-correct' : article === picked ? 'is-wrong' : 'is-dim';
            return (
              <button
                key={article}
                type="button"
                className={`article-btn article-btn--${article} ${state}`}
                disabled={picked !== null}
                onClick={() => answer(article)}
              >
                {article}
                <span className="article-btn-key" aria-hidden="true">{i + 1}</span>
              </button>
            );
          })}
        </div>
        <p className="article-keyboard-hint">Клавиши 1 · 2 · 3</p>

        {picked && (
          <div className="mc-result">
            <FeedbackBox
              feedback={{
                isCorrect: picked === parts.article,
                 message: `${parts.article} ${parts.noun} — ${current.ru}${current.plural ? ` (${current.plural})` : ''}`,
              }}
            />
            <button type="button" className="btn-primary" onClick={nextWord} autoFocus={uiSettings.autoFocus}>
              Дальше (Enter)
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="trainer-toolbar">
        <div className="toolbar-actions">
          <ToolbarButton icon={<Sliders size={15} />} label="Настройки" onClick={() => setIsSrsOpen(true)} />
        </div>
      </div>

      {renderBody()}

      {isSrsOpen && (
        <Modal title="Настройки тренировки артиклей" size="md" onClose={() => setIsSrsOpen(false)}>
          <div className="modal-body modal-body--stack">
            <div role="group" aria-labelledby="articles-categories-title">
              <div className="section-head">
                <span id="articles-categories-title" className="settings-group-title">Категории ({categories.length})</span>
                <div className="section-head-actions">
                  <button type="button" className="btn-secondary btn-xs" onClick={() => setSavedCategories(['all'])}>Все</button>
                  <button type="button" className="btn-secondary btn-xs" onClick={() => setSavedCategories([])}>Очистить</button>
                </div>
              </div>
              <div className="category-picker">
                {categories.map((category) => {
                  const checked = isAllCategories || selectedCats.includes(category.id);
                  return (
                    <label key={category.id} className={`category-option ${checked ? 'is-checked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = isAllCategories
                            ? categories.map((item) => item.id).filter((id) => id !== category.id)
                            : selectedCats.includes(category.id)
                              ? selectedCats.filter((id) => id !== category.id)
                              : [...selectedCats, category.id];
                          setSavedCategories(next.length === categories.length ? ['all'] : next);
                        }}
                      />
                      <span className="category-option-label">{category.icon} {category.name} ({nounCounts[category.id] ?? 0})</span>
                    </label>
                  );
                })}
              </div>
              <div className="muted-note category-primary-note">В скобках — существительные с артиклем. Слово из нескольких выбранных категорий задаётся один раз.</div>
            </div>
            <SRSSettingsSection
              description="У каждого существительного одна карточка: «какой у него артикль?». Ошибка возвращает карточку в первый ящик, правильный ответ поднимает её не более чем на один ящик в день."
              keys={poolKeys}
              srsState={srsMap}
              useSRS={useSRS}
              scope={scope}
              emptyMessage="Пока нет подходящих существительных с артиклем."
              resetConfirmText="Сбросить прогресс SRS по артиклям?"
              onToggleUseSRS={setUseSRS}
              onResetSRS={resetSRS}
            />
          </div>
          <div className="modal-footer"><button type="button" className="btn-primary" onClick={() => setIsSrsOpen(false)}>Готово</button></div>
        </Modal>
      )}
    </div>
  );
};
