import React, { useState } from 'react';
import { Modal } from '../Modal';
import type { Category } from '../../types';

interface CategoryModalProps {
  category: Category | null;
  categories: Category[];
  initialParentId?: string | null;
  onClose: () => void;
  onSave: (catData: Partial<Category>) => Promise<void>;
}

export const CategoryModal: React.FC<CategoryModalProps> = ({ category, categories, initialParentId = null, onClose, onSave }) => {
  const [name, setName] = useState(() => category?.name ?? '');
  const [icon, setIcon] = useState(() => category?.icon || '📌');
  const [color, setColor] = useState(() => category?.color || '#6366f1');
  const [parentId, setParentId] = useState(() => category?.parentId ?? initialParentId ?? '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (saving || !trimmedName) return;
    setSaving(true);
    try {
      await onSave({ name: trimmedName, icon, color, parentId: parentId || null });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={category ? 'Редактировать категорию' : 'Новая категория'} size="sm" onClose={onClose} closeOnBackdrop={false}>
      <form onSubmit={handleSubmit} className="modal-form">
        <div className="modal-body modal-body--form">
          <div>
            <label className="field-label" htmlFor="category-name">Название категории *</label>
            <input id="category-name" type="text" className="text-input w-full" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="field-label" htmlFor="category-parent">Родительская категория</label>
            <select
              id="category-parent"
              className="text-input w-full"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              disabled={Boolean(category && categories.some((item) => item.parentId === category.id))}
            >
              <option value="">Без родителя — основная категория</option>
              {categories.filter((item) => !item.parentId && item.id !== category?.id).map((item) => (
                <option key={item.id} value={item.id}>{item.icon || '📌'} {item.name}</option>
              ))}
            </select>
            <div className="muted-note">Подкатегории доступны только на один уровень.</div>
          </div>
          <div className="form-grid-2">
            <div>
              <label className="field-label" htmlFor="category-icon">Иконка (Emoji)</label>
              <input id="category-icon" type="text" className="text-input w-full" value={icon} onChange={(e) => setIcon(e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="category-color">Цвет</label>
              <input id="category-color" type="color" className="text-input w-full color-input" value={color} onChange={(e) => setColor(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Отмена</button>
          <button type="submit" className="btn-primary" disabled={saving || !name.trim()}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        </div>
      </form>
    </Modal>
  );
};
