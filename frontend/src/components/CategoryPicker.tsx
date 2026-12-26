import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { Category } from '../types';
import { categoryScopeIds, orderCategoriesHierarchically, toggleCategorySelection } from '../utils/wordCategories';

interface CategoryPickerProps {
  categories: Category[];
  selected: string[];
  onChange: (selected: string[]) => void;
  counts?: Record<string, number>;
  /** Parent selections include child categories; intended for trainer filters, not word tagging. */
  includeChildren?: boolean;
  allSelected?: boolean;
  className?: string;
}

export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  categories,
  selected,
  onChange,
  counts,
  includeChildren = false,
  allSelected = false,
  className = '',
}) => {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const orderedCategories = useMemo(() => orderCategoriesHierarchically(categories), [categories]);
  const roots = useMemo(() => orderedCategories.filter((category) => !category.parentId || !categories.some((item) => item.id === category.parentId)), [orderedCategories, categories]);
  const childrenByParent = useMemo(() => {
    const result = new Map<string, Category[]>();
    for (const category of orderedCategories) {
      if (category.parentId) result.set(category.parentId, [...(result.get(category.parentId) ?? []), category]);
    }
    return result;
  }, [orderedCategories]);
  const scope = includeChildren ? categoryScopeIds(categories, selected) : new Set(selected);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleRoots = roots.filter((root) =>
    !normalizedQuery ||
    root.name.toLocaleLowerCase().includes(normalizedQuery) ||
    (childrenByParent.get(root.id) ?? []).some((child) => child.name.toLocaleLowerCase().includes(normalizedQuery)),
  );

  const toggle = (id: string) => {
    onChange(includeChildren ? toggleCategorySelection(categories, allSelected ? ['all'] : selected, id) : (
      selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]
    ));
  };
  const isChecked = (id: string) => allSelected || scope.has(id);

  return (
    <div className={`category-tree-picker ${className}`}>
      {categories.length > 8 && (
        <label className="category-tree-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Найти категорию</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Найти категорию…" />
        </label>
      )}
      {visibleRoots.length === 0 && <div className="muted-note">Категории не найдены</div>}
      {visibleRoots.map((root) => {
        const children = childrenByParent.get(root.id) ?? [];
        const isOpen = normalizedQuery.length > 0 || expanded.has(root.id);
        const checked = isChecked(root.id);
        const partiallyChecked = !checked && children.some((child) => isChecked(child.id));
        return (
          <div className="category-tree-group" key={root.id}>
            <div className={`category-tree-row category-tree-row--parent ${checked ? 'is-checked' : ''}`}>
              {children.length > 0 && (
                <button
                  type="button"
                  className="category-tree-expand"
                  aria-label={`${isOpen ? 'Свернуть' : 'Развернуть'} подкатегории: ${root.name}`}
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((previous) => {
                    const next = new Set(previous);
                    if (next.has(root.id)) next.delete(root.id);
                    else next.add(root.id);
                    return next;
                  })}
                >
                  {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>
              )}
              <label className="category-tree-option">
                <input
                  type="checkbox"
                  checked={checked}
                  ref={(element) => { if (element) element.indeterminate = partiallyChecked; }}
                  onChange={() => toggle(root.id)}
                />
                <span>{root.icon || '📌'} {root.name}</span>
                {counts?.[root.id] !== undefined && <span className="category-tree-count">{counts[root.id]}</span>}
                {includeChildren && children.length > 0 && <span className="category-tree-hint">вся группа</span>}
              </label>
            </div>
            {children.length > 0 && isOpen && (
              <div className="category-tree-children">
                {children.filter((child) => !normalizedQuery || child.name.toLocaleLowerCase().includes(normalizedQuery) || root.name.toLocaleLowerCase().includes(normalizedQuery)).map((child) => (
                  <label key={child.id} className={`category-tree-option category-tree-option--child ${isChecked(child.id) ? 'is-checked' : ''}`}>
                    <input type="checkbox" checked={isChecked(child.id)} onChange={() => toggle(child.id)} />
                    <span>{child.icon || '📌'} {child.name}</span>
                    {counts?.[child.id] !== undefined && <span className="category-tree-count">{counts[child.id]}</span>}
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
