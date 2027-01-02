import React, { useState } from 'react';
import { Plus, Edit2, Trash2 } from 'lucide-react';
import type { Category } from '../../types';
import { CategoryModal } from './CategoryModal';

interface CategoriesTabProps {
  categories: Category[];
  onSaveCategory: (id: string | undefined, category: Partial<Category>) => Promise<boolean>;
  onDeleteCategory: (id: string) => void;
}

export const CategoriesTab: React.FC<CategoriesTabProps> = ({
  categories,
  onSaveCategory,
  onDeleteCategory,
}) => {
  const [editor, setEditor] = useState<{ category: Category | null; parentId?: string } | null>(null);
  const onAddCategory = (parentId?: string) => setEditor({ category: null, parentId });
  const onEditCategory = (category: Category) => setEditor({ category });

  return (
    <div>
      <div className="section-toolbar">
        <h3 className="section-heading">Категории словаря ({categories.length})</h3>
        <button className="btn-primary" onClick={() => onAddCategory()}><Plus size={16} /> Добавить категорию</button>
      </div>

      <div className="category-cards">
        {categories.filter((cat) => !cat.parentId).map((cat) => (
          <div key={cat.id} className="card category-card">
            <div className="category-card-main">
              <span className="category-card-icon">{cat.icon || '📌'}</span>
              <div>
                <div className="category-card-name">{cat.name}</div>
                <div className="category-card-count">{cat._count?.words ?? 0} слов</div>
              </div>
            </div>
            <div className="row-actions">
              <button className="icon-btn icon-btn--sm" onClick={() => onAddCategory(cat.id)} aria-label={`Добавить подкатегорию в ${cat.name}`} title="Добавить подкатегорию"><Plus size={14} /></button>
              <button className="icon-btn icon-btn--sm" onClick={() => onEditCategory(cat)} aria-label={`Редактировать: ${cat.name}`}><Edit2 size={14} /></button>
              {!cat.isBuiltin && (
                <button
                  className="icon-btn icon-btn--sm icon-btn--danger"
                  onClick={() => onDeleteCategory(cat.id)}
                  aria-label={`Удалить: ${cat.name}`}
                  title={categories.some((child) => child.parentId === cat.id) ? 'Сначала переместите или удалите подкатегории' : 'Удалить категорию'}
                  disabled={categories.some((child) => child.parentId === cat.id)}
                ><Trash2 size={14} /></button>
              )}
            </div>
            {categories.some((child) => child.parentId === cat.id) && (
              <details className="category-card-subcategories">
                <summary>{categories.filter((child) => child.parentId === cat.id).length} подкатегорий</summary>
                <div className="category-card-subcategory-list">
                  {categories.filter((child) => child.parentId === cat.id).map((child) => (
                    <div key={child.id} className="category-card-child">
                      <div className="category-card-main">
                        <span className="category-card-icon">{child.icon || cat.icon || '📌'}</span>
                        <div>
                          <div className="category-card-name">{child.name}</div>
                          <div className="category-card-count">{child._count?.words ?? 0} слов · подкатегория</div>
                        </div>
                      </div>
                      <div className="row-actions">
                        <button className="icon-btn icon-btn--sm" onClick={() => onEditCategory(child)} aria-label={`Редактировать: ${child.name}`}><Edit2 size={14} /></button>
                        {!child.isBuiltin && <button className="icon-btn icon-btn--sm icon-btn--danger" onClick={() => onDeleteCategory(child.id)} aria-label={`Удалить: ${child.name}`}><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
      {editor && (
        <CategoryModal
          category={editor.category}
          initialParentId={editor.parentId}
          categories={categories}
          onClose={() => setEditor(null)}
          onSave={async (category) => {
            if (await onSaveCategory(editor.category?.id, category)) setEditor(null);
          }}
        />
      )}
    </div>
  );
};
