import React, { useDeferredValue, useMemo, useState } from 'react';
import { Search, Volume2 } from 'lucide-react';
import { Modal } from '../Modal';
import type { Word } from '../../types';
import { joinGermanSpeechParts, speakGerman } from '../../utils/audio';

interface VerbsTableModalProps {
  verbs: Word[];
  onClose: () => void;
}

export const VerbsTableModal: React.FC<VerbsTableModalProps> = ({ verbs, onClose }) => {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => verbs.filter((v) => {
    return (
      !deferredSearch ||
      v.de.toLowerCase().includes(deferredSearch.toLowerCase()) ||
      v.ru.toLowerCase().includes(deferredSearch.toLowerCase()) ||
      v.praeteritum?.toLowerCase().includes(deferredSearch.toLowerCase()) ||
      v.partizip2?.toLowerCase().includes(deferredSearch.toLowerCase())
    );
  }), [verbs, deferredSearch]);
  const pageSize = 50;
  const pageCount = Math.ceil(filtered.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const pageVerbs = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  return (
    <Modal title={`Таблица 3-х форм глаголов (${verbs.length})`} size="xl" onClose={onClose}>
      <div className="modal-toolbar">
        <div className="search-field search-field--lg">
          <Search size={16} className="search-field-icon" aria-hidden="true" />
          <input
            type="text"
            className="text-input"
            placeholder="Поиск глагола..."
            aria-label="Поиск глагола"
            value={search}
            onChange={(e) => { setPage(0); setSearch(e.target.value); }}
          />
        </div>
      </div>

      {pageCount > 1 && (
        <nav className="table-pagination" aria-label="Страницы таблицы глаголов">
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
              <tr>
                <th>Infinitiv</th>
                <th>Präteritum</th>
                <th>Partizip II</th>
                <th>Hilfsverb</th>
                <th>Перевод</th>
                <th>Аудио</th>
              </tr>
            </thead>
            <tbody>
              {pageVerbs.map((v) => (
                <tr key={v.id}>
                  <td className="cell-bold">{v.de}</td>
                  <td className="cell-accent">{v.praeteritum || '—'}</td>
                  <td className="cell-success">{v.partizip2 || '—'}</td>
                  <td className="cell-italic">{v.hilfsverb || '—'}</td>
                  <td>{v.ru}</td>
                  <td>
                    <button
                      type="button"
                      className="icon-btn icon-btn--xs"
                      onClick={() => speakGerman(joinGermanSpeechParts([v.de, v.praeteritum, v.partizip2]))}
                      aria-label={`Озвучить: ${v.de}`}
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
