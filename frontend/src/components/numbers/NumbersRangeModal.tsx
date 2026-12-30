import React from 'react';
import { Modal } from '../Modal';
import type { NumberRangeSettings } from '../../types';
import { ModeUISettings } from '../ModeUISettings';
import { NUMBER_CATEGORIES } from '@sprachfunke/shared';

interface NumbersRangeModalProps {
  settings: NumberRangeSettings;
  onClose: () => void;
  onChange: (s: NumberRangeSettings) => void;
}

export const NumbersRangeModal: React.FC<NumbersRangeModalProps> = ({ settings, onClose, onChange }) => {
  return (
    <Modal title="Настройки чисел" size="sm" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <fieldset className="number-categories">
          <legend>Категории чисел</legend>
          {NUMBER_CATEGORIES.map(({ id, min, max }) => (
            <label key={id} className="number-category">
              <input
                type="checkbox"
                name="number-category"
                value={id}
                checked={settings.selected.includes(id)}
                disabled={settings.selected.length === 1 && settings.selected.includes(id)}
                onChange={(event) => onChange({
                  selected: event.target.checked
                    ? NUMBER_CATEGORIES.map((category) => category.id).filter((category) => category === id || settings.selected.includes(category))
                    : settings.selected.filter((category) => category !== id),
                })}
              />
              <span>{min.toLocaleString('ru-RU')}–{max.toLocaleString('ru-RU')}</span>
            </label>
          ))}
        </fieldset>
        <ModeUISettings />
      </div>

      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
};
