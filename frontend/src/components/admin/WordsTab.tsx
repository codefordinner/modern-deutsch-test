import React, { useState } from 'react';
import { Plus, Edit2, Trash2, Search, Sparkles, CheckCircle, Download } from 'lucide-react';
import { PART_OF_SPEECH_OPTIONS } from '../../utils/partOfSpeech';
import { categoryDisplayLabel, orderCategoriesHierarchically, wordCategories } from '../../utils/wordCategories';
import type { Word, Category, PartOfSpeech } from '../../types';
import { useConfirm } from '../../hooks/useConfirm';
import { WordModal } from './WordModal';

interface WordsTabProps {
  words: Word[];
  isLoading: boolean;
  hasData: boolean;
  categories: Category[];
  search: string;
  selectedCategory: string;
  onSearchChange: (v: string) => void;
  onCategoryChange: (v: string) => void;
  onSaveWord: (id: string | undefined, word: Partial<Word>) => Promise<void>;
  onExportWords: () => void;
  onDeleteWord: (id: string) => void;
  /** Bulk actions resolve to `true` when they succeeded (the selection is then cleared). */
  onBulkCategory: (ids: string[], categoryId: string) => Promise<boolean>;
  onBulkPartOfSpeech: (ids: string[], partOfSpeech: PartOfSpeech | null) => Promise<boolean>;
  onBulkDelete: (ids: string[]) => Promise<boolean>;
  onAIAction: (action: 'categories' | 'cases', ids: string[]) => Promise<boolean>;
  onCheckWords: (ids: string[]) => Promise<boolean>;
}

const WORDS_PER_PAGE = 50;
const AI_ESTIMATED_BATCH_SIZE = 40;

export const WordsTab: React.FC<WordsTabProps> = ({
  words,
  isLoading,
  hasData,
  categories,
  search,
  selectedCategory,
  onSearchChange,
  onCategoryChange,
  onSaveWord,
  onExportWords,
  onDeleteWord,
  onBulkCategory,
  onBulkPartOfSpeech,
  onBulkDelete,
  onAIAction,
  onCheckWords,
}) => {
  const orderedCategories = orderCategoriesHierarchically(categories);
  const confirm = useConfirm();
  const [editor, setEditor] = useState<{ word: Word | null } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [targetCategory, setTargetCategory] = useState('');
  const [targetPos, setTargetPos] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);

  // Only words that are currently listed count (a filter change must not act on hidden rows).
  const selectedIds = words.filter((w) => selected.has(w.id)).map((w) => w.id);
  const allFilteredSelected = words.length > 0 && selectedIds.length === words.length;
  const pageCount = Math.ceil(words.length / WORDS_PER_PAGE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const pageWords = words.slice(currentPage * WORDS_PER_PAGE, (currentPage + 1) * WORDS_PER_PAGE);
  const allPageSelected = pageWords.length > 0 && pageWords.every((word) => selected.has(word.id));
  const estimatedAiRequests = Math.ceil(selectedIds.length / AI_ESTIMATED_BATCH_SIZE);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const togglePage = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allPageSelected) pageWords.forEach((word) => next.delete(word.id));
    else pageWords.forEach((word) => next.add(word.id));
    return next;
  });

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    try {
      if (await action()) setSelected(new Set());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="section-toolbar">
        <div className="toolbar-filters">
          <div className="search-field search-field--lg">
            <Search size={16} className="search-field-icon" aria-hidden="true" />
            <input
              type="text"
              className="text-input"
              placeholder="Поиск по DE или RU..."
              aria-label="Поиск по словам"
              value={search}
              onChange={(e) => { setPage(0); onSearchChange(e.target.value); }}
            />
          </div>
          <select
            className="text-input select-compact select-compact--lg"
            aria-label="Категория"
            value={selectedCategory}
            onChange={(e) => { setPage(0); onCategoryChange(e.target.value); }}
          >
            <option value="all">Все категории</option>
              {orderedCategories.map((c) => (
              <option key={c.id} value={c.id}>{categoryDisplayLabel(c, categories)}</option>
            ))}
          </select>
        </div>
        <div className="word-toolbar-actions">
          <button type="button" className="btn-secondary" onClick={onExportWords}>
            <Download size={16} /> Экспорт JSON
          </button>
          <button type="button" className="btn-primary" onClick={() => setEditor({ word: null })}>
            <Plus size={16} /> Добавить слово
          </button>
        </div>
      </div>

      {pageCount > 1 && (
        <WordsPagination
          page={currentPage}
          pageCount={pageCount}
          wordsCount={words.length}
          onPageChange={setPage}
        />
      )}
      {allPageSelected && !allFilteredSelected && (
        <div className="select-all-banner" role="status" aria-live="polite">
          <span>
            Выбраны {selectedIds.length} слов на странице. Выбрать все {words.length} слов по фильтру?
          </span>
          <button
            type="button"
            className="btn-secondary btn-xs"
            onClick={() => setSelected(new Set(words.map((word) => word.id)))}
          >
            Выбрать все {words.length}
          </button>
        </div>
      )}

      {selectedIds.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Массовые действия">
          <strong className="bulk-count">Выбрано: {selectedIds.length}</strong>

          <div className="bulk-group">
            <select className="text-input select-compact" aria-label="Новая категория" title="Слова окажутся только в этой категории" value={targetCategory} onChange={(e) => setTargetCategory(e.target.value)}>
              <option value="">Перенести в категорию…</option>
              {orderedCategories.map((c) => (<option key={c.id} value={c.id}>{categoryDisplayLabel(c, categories)}</option>))}
            </select>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !targetCategory}
              title="Остальные категории этих слов будут убраны"
              onClick={() => run(() => onBulkCategory(selectedIds, targetCategory))}
            >
              Перенести
            </button>
          </div>

          <div className="bulk-group">
            <select className="text-input select-compact" aria-label="Новая часть речи" value={targetPos} onChange={(e) => setTargetPos(e.target.value)}>
              <option value="">Часть речи…</option>
              {PART_OF_SPEECH_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
              <option value="__auto">Сбросить (не указана)</option>
            </select>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !targetPos}
              onClick={() => run(() => onBulkPartOfSpeech(selectedIds, targetPos === '__auto' ? null : (targetPos as PartOfSpeech)))}
            >
              Применить
            </button>
          </div>

          <details className="bulk-ai-actions">
            <summary><Sparkles size={14} /> ИИ</summary>
            <div className="bulk-ai-menu" role="group" aria-label="Действия с помощью ИИ">
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => onAIAction('categories', selectedIds))}>
                <Sparkles size={14} /> Категории через ИИ <span>≈ {estimatedAiRequests} запр.</span>
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => onCheckWords(selectedIds))}>
                <CheckCircle size={14} /> Проверить слова полностью <span>≈ {estimatedAiRequests} запр.</span>
              </button>
              <small>
                Оценка по 40 словам на запрос. Размер пакета настраивается в профиле ИИ; повторные запросы могут увеличить число.
              </small>
            </div>
          </details>
          <button
            type="button"
            className="btn-secondary btn-danger-text bulk-delete-action"
            disabled={busy}
            onClick={() => void confirm(`Удалить выбранные слова (${selectedIds.length})? Это нельзя отменить.`, { title: 'Удалить слова', confirmLabel: 'Удалить', danger: true }).then((ok) => { if (ok) void run(() => onBulkDelete(selectedIds)); })}
          >
            <Trash2 size={14} /> Удалить
          </button>
          <button type="button" className="btn-secondary" onClick={() => setSelected(new Set())}>Снять выбор</button>
        </div>
      )}

      <div className="table-frame" role="region" aria-label="Таблица слов" tabIndex={0}>
        <table className="data-table">
          <caption className="sr-only">Слова словаря</caption>
          <thead>
            <tr>
              <th className="th-check" scope="col">
                <input type="checkbox" aria-label="Выбрать слова на этой странице" checked={allPageSelected} onChange={togglePage} disabled={pageWords.length === 0} />
              </th>
              <th scope="col">Немецкий</th>
              <th scope="col">Русский</th>
              <th scope="col">Категории</th>
              <th scope="col">Дополнительно</th>
              <th className="th-actions" scope="col">Действия</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={6} className="empty-cell" role="status">Загрузка словаря…</td></tr>
            ) : words.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-cell">
                  {!hasData
                    ? 'Не удалось загрузить словарь'
                    : search.trim() || selectedCategory !== 'all'
                      ? 'По заданным условиям слова не найдены'
                      : 'В словаре пока нет слов'}
                </td>
              </tr>
            ) : (
              pageWords.map((w) => (
                <tr key={w.id}>
                  <td className="th-check">
                    <input type="checkbox" aria-label={`Выбрать: ${w.de}`} checked={selected.has(w.id)} onChange={() => toggle(w.id)} />
                  </td>
                  <td className="cell-strong">{w.de}</td>
                  <td>
                    {w.ru}
                    {w.hint && <div className="cell-hint">{w.hint}</div>}
                  </td>
                  <td>
                    <div className="category-chips">
                       {wordCategories(w).map((c) => (
                         <span key={c.id} className="category-chip">{categoryDisplayLabel(c, categories)}</span>
                      ))}
                    </div>
                  </td>
                  <td className="cell-secondary">
                    {w.plural && <div>Pl: {w.plural}</div>}
                     {w.praeteritum && <div>{w.praeteritum} / {w.partizip2}{w.hilfsverb ? ` (${w.hilfsverb})` : ''}</div>}
                      {w.caseModels?.map((model) => <div key={model.id}>{model.construction} ({model.complements.map((item) => `${item.preposition ? `${item.preposition} + ` : ''}${item.grammaticalCase}`).join(', ')})</div>)}
                      {w.requiredCase && !w.caseModels?.length && <div>Старый падеж: {({ nominativ: 'Nominativ', akkusativ: 'Akkusativ', dativ: 'Dativ', genitiv: 'Genitiv' } as const)[w.requiredCase]}</div>}
                  </td>
                  <td className="td-actions">
                    <div className="row-actions">
                      <button className="icon-btn icon-btn--sm" onClick={() => setEditor({ word: w })} aria-label={`Редактировать: ${w.de}`}><Edit2 size={14} /></button>
                      <button className="icon-btn icon-btn--sm icon-btn--danger" onClick={() => onDeleteWord(w.id)} aria-label={`Удалить: ${w.de}`}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {pageCount > 1 && (
        <WordsPagination
          page={currentPage}
          pageCount={pageCount}
          wordsCount={words.length}
          onPageChange={setPage}
        />
      )}
      {editor && (
        <WordModal
          word={editor.word}
          categories={categories}
          onClose={() => setEditor(null)}
          onSave={async (word) => {
            await onSaveWord(editor.word?.id, word);
            setEditor(null);
          }}
        />
      )}
    </div>
  );
};

const WordsPagination: React.FC<{
  page: number;
  pageCount: number;
  wordsCount: number;
  onPageChange: (page: number) => void;
}> = ({ page, pageCount, wordsCount, onPageChange }) => (
  <nav className="table-pagination" aria-label="Страницы словаря">
    <span>
      Показаны {page * WORDS_PER_PAGE + 1}–{Math.min((page + 1) * WORDS_PER_PAGE, wordsCount)} из {wordsCount}
    </span>
    <button type="button" className="btn-secondary btn-xs" onClick={() => onPageChange(page - 1)} disabled={page === 0}>
      Назад
    </button>
    <span>Страница {page + 1} из {pageCount}</span>
    <button type="button" className="btn-secondary btn-xs" onClick={() => onPageChange(page + 1)} disabled={page + 1 >= pageCount}>
      Дальше
    </button>
  </nav>
);
