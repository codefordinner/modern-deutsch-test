import React, { useDeferredValue, useMemo, useState } from 'react';
import { Search, Volume2 } from 'lucide-react';
import { Modal } from '../Modal';
import { ArticleText } from '../ArticleText';
import type { Word, Category } from '../../types';
import { speakGerman } from '../../utils/audio';
import { categoryDisplayLabel, orderCategoriesHierarchically, wordInCategory } from '../../utils/wordCategories';

interface WordsDictionaryModalProps {
  words: Word[];
  categories: Category[];
  onClose: () => void;
}

export const WordsDictionaryModal: React.FC<WordsDictionaryModalProps> = ({ words, categories, onClose }) => {
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('all');
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(0);
  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const orderedCategories = useMemo(() => orderCategoriesHierarchically(categories), [categories]);

  const filtered = useMemo(() => words.filter((w) => {
    const matchCat = filterCat === 'all' || wordInCategory(w, filterCat, categories);
    const matchSearch =
      !normalizedSearch ||
      w.de.toLowerCase().includes(normalizedSearch) ||
      w.ru.toLowerCase().includes(normalizedSearch) ||
      (w.hint || '').toLowerCase().includes(normalizedSearch);
    return matchCat && matchSearch;
  }), [words, filterCat, normalizedSearch, categories]);
  const pageSize = 50;
  const pageCount = Math.ceil(filtered.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const pageWords = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  return (
    <Modal title={`Словарь (${words.length} слов)`} size="lg" onClose={onClose}>
      <div className="modal-toolbar">
        <div className="search-field">
          <Search size={16} className="search-field-icon" aria-hidden="true" />
          <input
            type="text"
            className="text-input"
            placeholder="Поиск по словарю..."
            aria-label="Поиск по словарю"
            value={search}
            onChange={(e) => { setPage(0); setSearch(e.target.value); }}
          />
        </div>
        <select
          className="text-input select-compact"
          aria-label="Категория"
          value={filterCat}
          onChange={(e) => { setPage(0); setFilterCat(e.target.value); }}
        >
          <option value="all">Все категории</option>
          {orderedCategories.map((c) => (
            <option key={c.id} value={c.id}>{categoryDisplayLabel(c, categories)}</option>
          ))}
        </select>
      </div>

      {pageCount > 1 && (
        <nav className="table-pagination" aria-label="Страницы словаря">
          <span>Показаны {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filtered.length)} из {filtered.length}</span>
          <button type="button" className="btn-secondary btn-xs" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0}>Назад</button>
          <span>Страница {currentPage + 1} из {pageCount}</span>
          <button type="button" className="btn-secondary btn-xs" onClick={() => setPage(currentPage + 1)} disabled={currentPage + 1 >= pageCount}>Дальше</button>
        </nav>
      )}
      <div className="modal-body modal-body--flush">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr><th>Немецкий</th><th>Перевод</th><th>Формы</th><th>Аудио</th></tr>
            </thead>
            <tbody>
              {pageWords.length === 0 ? <tr><td colSpan={4} className="empty-cell">Слова не найдены</td></tr> : pageWords.map((w) => (
                <tr key={w.id}>
                  <td className="cell-strong"><ArticleText text={w.de} /></td>
                  <td>
                    {w.ru}
                    {w.hint && <div className="cell-hint">{w.hint}</div>}
                  </td>
                  <td className="cell-secondary">
                    {w.plural && <div>Pl: <ArticleText text={w.plural} /></div>}
                    {w.praeteritum && <div>{w.praeteritum} / {w.partizip2}</div>}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="icon-btn icon-btn--xs"
                      onClick={() => speakGerman(w.de)}
                      aria-label={`Озвучить: ${w.de}`}
                    >
                      <Volume2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};
