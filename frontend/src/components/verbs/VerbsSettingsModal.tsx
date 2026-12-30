import React, { useMemo } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import { Modal } from '../Modal';
import { SRSSettingsSection } from '../srs/SRSSettingsSection';
import { wordCategoryIds } from '../../utils/wordCategories';
import type { Category, Word, SRSRecord } from '../../types';
import { CategoryPicker } from '../CategoryPicker';
import { CategorySyncToggle } from '../CategorySyncToggle';
import { ModeUISettings } from '../ModeUISettings';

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
    for (const category of categories) {
      if (category.parentId) counts[category.parentId] = (counts[category.parentId] ?? 0) + (counts[category.id] ?? 0);
    }
    return counts;
  }, [verbs, categories]);

  const isAllSelected = selectedCategories.includes('all');
  const scope = isAllSelected ? 'все категории' : `выбрано категорий: ${selectedCategories.length}`;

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
          <CategoryPicker
            categories={categories}
            selected={selectedCategories}
            onChange={(next) => onCategoriesChange(next.length === categories.length ? ['all'] : next)}
            includeChildren
            allSelected={isAllSelected}
            counts={verbCounts}
          />
          <CategorySyncToggle source="verbs" />
          <div className="muted-note category-primary-note">
            В скобках — количество глаголов в категории. Глагол из нескольких выбранных категорий задаётся один раз.
          </div>
        </div>

        <SRSSettingsSection
          description="Каждая доступная форма и режим глагола отслеживаются отдельной карточкой. Правильный ответ поднимает карточку не более чем на один ящик в день, ошибка опускает её на один ящик, но не ниже первого."
          keys={poolKeys}
          srsState={srsState}
          useSRS={useSRS}
          scope={scope}
          emptyMessage="Пока нет карточек: выберите категории с глаголами или заполните формы в панели управления."
          resetConfirmText="Сбросить весь прогресс SRS для глаголов?"
          onToggleUseSRS={onToggleUseSRS}
          onResetSRS={onResetSRS}
        />
        <ModeUISettings />
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
};
