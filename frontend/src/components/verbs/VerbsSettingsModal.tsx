import React, { useMemo } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import { Modal } from '../Modal';
import { SRSSettingsSection } from '../srs/SRSSettingsSection';
import { wordCategoryIds } from '../../utils/wordCategories';
import type { Category, Word, SRSRecord } from '../../types';

interface VerbsSettingsModalProps {
  verbs: Word[];
  categories: Category[];
  selectedCategories: string[];
  poolKeys: readonly string[];
  srsState: Record<string, SRSRecord>;
  useSRS: boolean;
  onClose: () => void;
  onCategoriesChange: (cats: string[]) => void;
  onToggleUseSRS: (value: boolean) => void;
  onResetSRS: () => void;
}

export const VerbsSettingsModal: React.FC<VerbsSettingsModalProps> = ({
  verbs,
  categories,
  selectedCategories,
  poolKeys,
  srsState,
  useSRS,
  onClose,
  onCategoriesChange,
  onToggleUseSRS,
  onResetSRS,
}) => {
  const verbCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const verb of verbs) {
      for (const id of wordCategoryIds(verb)) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }, [verbs]);

  const isAllSelected = selectedCategories.includes('all');
  const scope = isAllSelected ? 'все категории' : `выбрано категорий: ${selectedCategories.length}`;

  const toggleCategory = (id: string) => {
    if (isAllSelected) {
      onCategoriesChange(categories.map((category) => category.id).filter((categoryId) => categoryId !== id));
      return;
    }
    if (selectedCategories.includes(id)) {
      onCategoriesChange(selectedCategories.filter((categoryId) => categoryId !== id));
      return;
    }
    const next = [...selectedCategories, id];
    onCategoriesChange(next.length === categories.length ? ['all'] : next);
  };

  return (
    <Modal title="Настройки тренировки глаголов" size="md" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <div role="group" aria-labelledby="verbs-settings-categories">
          <div className="section-head">
            <span id="verbs-settings-categories" className="settings-group-title">
              Категории глаголов ({categories.length})
            </span>
            <div className="section-head-actions">
              <button type="button" className="btn-secondary btn-xs" onClick={() => onCategoriesChange(['all'])}>
                <CheckSquare size={12} /> Все
              </button>
              <button type="button" className="btn-secondary btn-xs" onClick={() => onCategoriesChange([])}>
                <Square size={12} /> Очистить
              </button>
            </div>
          </div>
          <div className="category-picker">
            {categories.map((category) => {
              const checked = isAllSelected || selectedCategories.includes(category.id);
              return (
                <label key={category.id} className={`category-option ${checked ? 'is-checked' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggleCategory(category.id)} />
                  <span className="category-option-label">
                    {category.icon} {category.name} ({verbCounts[category.id] ?? 0})
                  </span>
                </label>
              );
            })}
          </div>
          <div className="muted-note category-primary-note">
            В скобках — количество глаголов в категории. Глагол из нескольких выбранных категорий задаётся один раз.
          </div>
        </div>

        <SRSSettingsSection
          description="Каждая доступная форма и режим глагола отслеживаются отдельной карточкой. Правильный ответ поднимает карточку не более чем на один ящик в день, ошибка возвращает её в первый."
          keys={poolKeys}
          srsState={srsState}
          useSRS={useSRS}
          scope={scope}
          emptyMessage="Пока нет карточек: выберите категории с глаголами или заполните формы в панели управления."
          resetConfirmText="Сбросить весь прогресс SRS для глаголов?"
          onToggleUseSRS={onToggleUseSRS}
          onResetSRS={onResetSRS}
        />
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
};
